import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import {
  newId,
  panCheckStatusOf,
  validatePan,
  type PanCheckStatus,
  type PanMatchFlags,
} from '@vop/shared';
import type { AuthUser } from '../auth/auth-user';
import { AuditService } from '../audit/audit.service';
import { BlindIndexService } from '../crypto/blind-index.service';
import { FieldEncryptionService } from '../crypto/field-encryption.service';
import { PrismaService } from '../prisma/prisma.service';
import { IdfyError, IdfyPanClient, type PanCheckInput } from './idfy-pan.client';
import {
  PanVerificationService,
  type GstinEntry,
  type PanDetails,
} from './pan-verification.service';
import { VerificationCacheService } from './verification-cache.service';

/** A check with no answer after this long is closed as failed, so the user can try again. */
export const PAN_CHECK_TIMEOUT_MS = 2 * 60_000;
const REUSE_MS = 24 * 60 * 60_000;
const TIMED_OUT = 'The PAN verification service did not answer in time. Try again.';

/** What the form receives for a PAN check, finished or not. */
export interface PanCheckView extends Partial<PanMatchFlags> {
  id: string;
  status: PanCheckStatus;
  verified: boolean;
  message?: string;
  name?: string;
  fields?: PanDetails;
  gstins?: GstinEntry[];
  requestedAt: string;
  completedAt?: string;
}

interface Row {
  id: string;
  inputBlindIndex: string;
  inputEnc: string;
  providerRequestId: string | null;
  status: string;
  panValid: boolean | null;
  nameMatch: boolean | null;
  dobMatch: boolean | null;
  message: string | null;
  resultEnc: string | null;
  requestedAt: Date;
  completedAt: Date | null;
}

interface StoredResult {
  fields: PanDetails;
  gstins?: GstinEntry[];
}

const isMasked = (v: string) => v.includes('•');

/**
 * PAN verification by PAN + holder name + date of birth / incorporation. Each request is one row
 * in pan_verification: inputs, response, times and outcome. The check runs at IDfy in the
 * background; the browser asks for the result until the status is final.
 */
@Injectable()
export class PanCheckService {
  private readonly logger = new Logger(PanCheckService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly idfy: IdfyPanClient,
    private readonly registry: PanVerificationService,
    private readonly crypto: FieldEncryptionService,
    private readonly blind: BlindIndexService,
    private readonly cache: VerificationCacheService,
    private readonly audit: AuditService,
  ) {}

  /** Start a check, or return the one already running (or already verified) for the same inputs. */
  async start(actor: AuthUser, raw: PanCheckInput): Promise<PanCheckView> {
    if (!actor.entityId) throw new ForbiddenException('You do not have access to any company.');
    const format = validatePan(raw.pan);
    if (!format.valid || !format.pan) {
      throw new BadRequestException(format.errors[0] ?? 'Enter a valid PAN.');
    }
    const input: PanCheckInput = {
      pan: format.pan,
      name: raw.name.trim().replace(/\s+/g, ' '),
      dob: raw.dob,
    };
    if (!this.idfy.configured) {
      throw new BadRequestException(
        'PAN verification is not configured. Ask the administrator to add the IDfy credentials.',
      );
    }

    const panBlindIndex = this.blind.index(input.pan);
    const inputBlindIndex = this.inputIndex(input);

    const running = await this.findRunning(actor.id, panBlindIndex);
    if (running) return this.joinRunning(running, inputBlindIndex);

    // The same details were verified today: no need to pay for the same answer again.
    const done: Row | null = await this.prisma.panVerification.findFirst({
      where: {
        requestedById: actor.id,
        inputBlindIndex,
        status: 'verified',
        completedAt: { gt: new Date(Date.now() - REUSE_MS) },
      },
      orderBy: { completedAt: 'desc' },
    });
    if (done) {
      const view = await this.view(done);
      await this.cacheForCase(actor.id, input, view);
      return view;
    }

    const id = newId();
    const taskId = randomUUID();
    let row: Row;
    try {
      // Saved before IDfy is called: the unique index refuses a second, simultaneous request.
      row = await this.prisma.panVerification.create({
        data: {
          id,
          entityId: actor.entityId,
          requestedById: actor.id,
          panBlindIndex,
          inputBlindIndex,
          inputEnc: await this.crypto.encryptToString(JSON.stringify(input)),
          taskId,
        },
      });
    } catch (err) {
      if ((err as { code?: string }).code !== 'P2002') throw err;
      const other = await this.findRunning(actor.id, panBlindIndex);
      if (other) return this.joinRunning(other, inputBlindIndex);
      throw new ConflictException('This PAN is already being verified. Try again in a moment.');
    }
    await this.audit.append({
      action: 'pan.verify.request',
      entityType: 'PanVerification',
      entityId: id,
      actorId: actor.id,
      detail: { provider: 'idfy', status: 'in_progress' },
    });

    let providerRequestId: string;
    try {
      providerRequestId = await this.idfy.submit(taskId, input);
    } catch (err) {
      if (!(err instanceof IdfyError)) {
        this.logger.error(`PAN check could not start: ${(err as Error).message}`);
      }
      return this.finish(actor, row, {
        status: 'failed',
        message:
          err instanceof IdfyError
            ? err.message
            : 'PAN verification could not be started. Try again.',
      });
    }
    await this.prisma.panVerification.update({ where: { id }, data: { providerRequestId } });
    return this.view({ ...row, providerRequestId });
  }

  /** The current state of the user's own check; asks IDfy while it is still running. */
  async get(actor: AuthUser, id: string): Promise<PanCheckView> {
    const row: Row | null = await this.prisma.panVerification.findFirst({
      where: { id, requestedById: actor.id },
    });
    if (!row) throw new NotFoundException('PAN verification not found.');
    if (row.status !== 'in_progress') return this.view(row);

    if (row.providerRequestId) {
      try {
        const task = await this.idfy.fetchResult(row.providerRequestId);
        if (task.state === 'failed') {
          return await this.finish(actor, row, {
            status: 'failed',
            message: task.message,
            raw: task.raw,
          });
        }
        if (task.state === 'completed') {
          const input = JSON.parse(
            await this.crypto.decryptFromString(row.inputEnc),
          ) as PanCheckInput;
          const { panStatus, aadhaarStatus, ...flags } = task.outcome;
          const status = panCheckStatusOf(flags);
          // GSTINs registered on the PAN, for the GST dropdown. Never fails the PAN result.
          const gstins =
            status === 'verified' ? await this.registry.gstinsForPan(input.pan) : undefined;
          return await this.finish(actor, row, {
            status,
            flags,
            raw: task.raw,
            message: messageFor(status, flags, panStatus),
            input,
            result: {
              fields: { name: input.name, dob: input.dob, panStatus, aadhaarStatus },
              gstins,
            },
          });
        }
      } catch (err) {
        // A failed poll is not a failed check: keep asking until the time runs out.
        this.logger.warn(`PAN result poll failed: ${(err as Error).message}`);
      }
    }
    if (timedOut(row)) return this.finish(actor, row, { status: 'failed', message: TIMED_OUT });
    return this.view(row);
  }

  /**
   * Refuse to submit a case whose PAN, holder name and date were not verified together. On a
   * sent-back case the PAN comes back masked, or unchanged, and is not checked again.
   */
  async assertForSubmit(
    caseId: string,
    input: { pan?: string; panHolderName?: string; panDob?: string },
    foreign: boolean,
  ): Promise<void> {
    if (foreign) return;
    const c = await this.prisma.case.findUnique({
      where: { id: caseId },
      select: { stage: true, general: { select: { panBlindIndex: true } } },
    });
    if (!c) return; // the case service answers "not found"
    const { pan, panHolderName, panDob } = input;
    if (c.stage !== 'draft') {
      if (!pan || isMasked(pan)) return;
      if (c.general?.panBlindIndex === this.blind.index(pan)) return;
    }
    const verified =
      !!pan &&
      !!panHolderName?.trim() &&
      !!panDob &&
      (await this.prisma.panVerification.findFirst({
        where: {
          inputBlindIndex: this.inputIndex({ pan, name: panHolderName, dob: panDob }),
          status: 'verified',
        },
        select: { id: true },
      }));
    if (!verified) {
      throw new BadRequestException(
        "Verify the vendor's PAN with the holder's name and date before submitting the case.",
      );
    }
  }

  /** PAN, name and date as one searchable value; changing any of them is a different check. */
  private inputIndex(i: PanCheckInput): string {
    // The blind index itself ignores case and spacing.
    return this.blind.index(`${i.pan}|${i.name}|${i.dob}`);
  }

  /** The user's unfinished check of this PAN. One that ran out of time is closed first. */
  private async findRunning(userId: string, panBlindIndex: string): Promise<Row | null> {
    const row: Row | null = await this.prisma.panVerification.findFirst({
      where: { requestedById: userId, panBlindIndex, status: 'in_progress' },
    });
    if (!row || !timedOut(row)) return row;
    await this.prisma.panVerification.updateMany({
      where: { id: row.id, status: 'in_progress' },
      data: { status: 'failed', message: TIMED_OUT, completedAt: new Date() },
    });
    return null;
  }

  private joinRunning(row: Row, inputBlindIndex: string): Promise<PanCheckView> {
    if (row.inputBlindIndex !== inputBlindIndex) {
      throw new ConflictException(
        'This PAN is already being verified with other details. Wait for that result first.',
      );
    }
    return this.view(row);
  }

  /** Record the outcome once. A second poll finishing at the same moment changes nothing. */
  private async finish(
    actor: AuthUser,
    row: Row,
    o: {
      status: PanCheckStatus;
      message?: string;
      flags?: PanMatchFlags;
      raw?: unknown;
      input?: PanCheckInput;
      result?: StoredResult;
    },
  ): Promise<PanCheckView> {
    const data = {
      status: o.status,
      message: o.message ?? null,
      panValid: o.flags?.panValid ?? null,
      nameMatch: o.flags?.nameMatch ?? null,
      dobMatch: o.flags?.dobMatch ?? null,
      responseEnc:
        o.raw === undefined ? null : await this.crypto.encryptToString(JSON.stringify(o.raw)),
      resultEnc: o.result ? await this.crypto.encryptToString(JSON.stringify(o.result)) : null,
      completedAt: new Date(),
    };
    const { count } = await this.prisma.panVerification.updateMany({
      where: { id: row.id, status: 'in_progress' },
      data,
    });
    if (count === 0) {
      const current: Row | null = await this.prisma.panVerification.findFirst({
        where: { id: row.id },
      });
      return this.view(current ?? row);
    }
    const view = await this.view({ ...row, ...data });
    if (o.input) await this.cacheForCase(actor.id, o.input, view);
    await this.audit.append({
      action: 'pan.verify.result',
      entityType: 'PanVerification',
      entityId: row.id,
      actorId: actor.id,
      detail: {
        provider: 'idfy',
        status: o.status,
        panValid: data.panValid,
        nameMatch: data.nameMatch,
        dobMatch: data.dobMatch,
      },
    });
    return view;
  }

  /** The case service copies a verified result from this same-day cache onto the case. */
  private async cacheForCase(userId: string, input: PanCheckInput, view: PanCheckView) {
    if (!view.verified) return;
    await this.cache.set(`user:${userId}`, 'pan', input.pan, {
      verified: true,
      status: view.fields?.panStatus,
      name: view.name,
      fields: view.fields,
      gstins: view.gstins,
      panValid: view.panValid,
      nameMatch: view.nameMatch,
      dobMatch: view.dobMatch,
      completedAt: view.completedAt,
    });
  }

  private async view(row: Row): Promise<PanCheckView> {
    const verified = row.status === 'verified';
    const result =
      verified && row.resultEnc
        ? (JSON.parse(await this.crypto.decryptFromString(row.resultEnc)) as StoredResult)
        : undefined;
    return {
      id: row.id,
      status: row.status as PanCheckStatus,
      verified,
      message: row.message ?? undefined,
      panValid: row.panValid ?? undefined,
      nameMatch: row.nameMatch ?? undefined,
      dobMatch: row.dobMatch ?? undefined,
      name: result?.fields.name,
      fields: result?.fields,
      gstins: result?.gstins,
      requestedAt: row.requestedAt.toISOString(),
      completedAt: row.completedAt?.toISOString(),
    };
  }
}

const timedOut = (row: Row) => Date.now() - row.requestedAt.getTime() > PAN_CHECK_TIMEOUT_MS;

function messageFor(
  status: PanCheckStatus,
  f: PanMatchFlags,
  panStatus?: string,
): string | undefined {
  if (status === 'verified') return undefined;
  if (!f.panValid) {
    return `This PAN is not valid in the income-tax records${panStatus ? ` (${panStatus})` : ''}.`;
  }
  if (!f.nameMatch && !f.dobMatch) {
    return 'The PAN is valid, but neither the name nor the date matches it.';
  }
  return f.nameMatch
    ? 'The PAN is valid and the name matches, but the date does not.'
    : 'The PAN is valid and the date matches, but the name does not.';
}
