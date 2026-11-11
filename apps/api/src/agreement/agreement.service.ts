import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import {
  AGREEMENT_SIGNER_LABELS,
  PERMISSIONS,
  RoleKey,
  SIGNED_AGREEMENT_DOC_TYPE,
  agreementApplies,
  categoryIsForeign,
  newId,
  type AgreementSigner,
  type AgreementSignerRole,
  type AgreementStatus,
} from '@vop/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../auth/auth-user';
import { caseOwnerIds, isCaseOwner } from '../cases/case-ownership';
import { DocumentsService, type UploadedFile } from '../documents/documents.service';
import { NotificationsService } from '../lifecycle/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { ESIGN_PROVIDER, type ESignProvider } from '../providers/contracts';

/** A reminder can be sent again after this long. */
const REMIND_COOLDOWN_MS = 60_000;

type AgreementRow = {
  id: string;
  caseId: string;
  mode: string;
  status: string;
  providerRef: string | null;
  signers: Prisma.JsonValue;
  attempts: number;
  sentAt: Date | null;
  expiresAt: Date | null;
  lastRemindedAt: Date | null;
  signedAt: Date | null;
};

interface CaseForAgreement {
  id: string;
  ref: string;
  stage: string;
  categoryKey: string;
  createdById: string;
  onBehalfOfId: string | null;
  assigneeId: string | null;
  general: {
    legalName: string;
    signatoryName: string | null;
    signatoryEmail: string | null;
    signAgreement: string | null;
    agreementMode: string | null;
  } | null;
  legalStage: { status: string; actionedById: string | null } | null;
}

const CASE_SELECT = {
  id: true,
  ref: true,
  stage: true,
  categoryKey: true,
  createdById: true,
  onBehalfOfId: true,
  assigneeId: true,
  general: {
    select: {
      legalName: true,
      signatoryName: true,
      signatoryEmail: true,
      signAgreement: true,
      agreementMode: true,
    },
  },
  legalStage: { select: { status: true, actionedById: true } },
} as const;

/**
 * Executes the vendor agreement after Legal approves it.
 * - Manual signature: the proposer uploads the signed agreement and submits it.
 * - Digital signature: sent for e-sign to the vendor's authorised signatory, the business owner
 *   (proposer) and the Legal approver. Progress is read from the provider whenever the case is
 *   viewed (no background worker); when all three have signed, the signed PDF is stored on the case.
 *   An expired or declined request can be re-triggered (a new link); a pending one can be reminded.
 * SAP confirmation waits until the agreement is signed.
 */
@Injectable()
export class AgreementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly documents: DocumentsService,
    private readonly notifications: NotificationsService,
    @Inject(ESIGN_PROVIDER) private readonly esign: ESignProvider,
  ) {}

  // ---------- access ----------

  private async loadCase(actor: AuthUser, id: string): Promise<CaseForAgreement> {
    const c = await this.prisma.case.findUnique({ where: { id }, select: CASE_SELECT });
    if (!c || (c.stage === 'draft' && !isCaseOwner(c, actor.id))) {
      throw new NotFoundException('Case not found.');
    }
    const seeAll = actor.permissions.has(PERMISSIONS.VendorReadAll);
    if (!seeAll && !isCaseOwner(c, actor.id) && c.assigneeId !== actor.id) {
      throw new ForbiddenException('Not authorized to view this case.');
    }
    return c;
  }

  private applies(c: CaseForAgreement): boolean {
    return agreementApplies({
      foreign: categoryIsForeign(c.categoryKey),
      signAgreement: c.general?.signAgreement,
      agreementMode: c.general?.agreementMode,
    });
  }

  private isAdmin(actor: AuthUser) {
    return actor.permissions.has(PERMISSIONS.WorkflowManage);
  }

  /** Who may chase the e-sign (remind, re-send): the proposer, Legal, or an administrator. */
  private mayChase(actor: AuthUser, c: CaseForAgreement) {
    return isCaseOwner(c, actor.id) || actor.roles.includes(RoleKey.Legal) || this.isAdmin(actor);
  }

  private row(caseId: string): Promise<AgreementRow | null> {
    return this.prisma.caseAgreement.findUnique({ where: { caseId } });
  }

  private signersOf(row: AgreementRow): AgreementSigner[] {
    return Array.isArray(row.signers) ? (row.signers as unknown as AgreementSigner[]) : [];
  }

  // ---------- start (after Legal approves) ----------

  /**
   * Called once Legal approves: opens the manual upload task, or sends the e-sign request. A case
   * whose agreement is already signed is left alone. Never throws: a failed send is recorded and
   * can be re-triggered from the case.
   */
  async startAfterLegal(actor: AuthUser, caseId: string): Promise<void> {
    const c = await this.prisma.case.findUnique({ where: { id: caseId }, select: CASE_SELECT });
    if (!c || !this.applies(c)) return;
    const existing = await this.row(caseId);
    if (existing?.status === 'signed') return;
    const mode = c.general!.agreementMode as 'manual' | 'digital';

    if (mode === 'manual') {
      await this.prisma.caseAgreement.upsert({
        where: { caseId },
        create: { id: newId(), caseId, mode, status: 'awaiting_upload' },
        update: { mode, status: 'awaiting_upload' },
      });
      await this.notifyOwners(
        c,
        'agreement.upload_due',
        `Legal approved the agreement for ${c.ref}. Upload the signed agreement.`,
      );
      await this.audit.append({
        action: 'agreement.upload_requested',
        entityType: 'Case',
        entityId: caseId,
        actorId: actor.id,
        detail: { ref: c.ref },
      });
      return;
    }

    if (existing?.providerRef) await this.esign.void(existing.providerRef).catch(() => undefined);
    await this.send(actor, c, existing);
  }

  /** The three e-sign invitees, in signing order. */
  private async invitees(c: CaseForAgreement): Promise<AgreementSigner[]> {
    const proposerId = c.onBehalfOfId ?? c.createdById;
    const ids = [proposerId, c.legalStage?.actionedById].filter((x): x is string => !!x);
    const users = await this.prisma.user.findMany({
      where: { id: { in: ids } },
      select: { id: true, name: true, email: true },
    });
    const user = (id?: string | null) => users.find((u) => u.id === id);
    const proposer = user(proposerId);
    const legal = user(c.legalStage?.actionedById);
    const signer = (role: AgreementSignerRole, name?: string | null, email?: string | null) => ({
      role,
      name: name?.trim() || AGREEMENT_SIGNER_LABELS[role],
      email: email?.trim() ?? '',
      status: 'pending' as const,
      signedAt: null,
    });
    return [
      signer('vendor', c.general?.signatoryName, c.general?.signatoryEmail),
      signer('business', proposer?.name, proposer?.email),
      signer('legal', legal?.name, legal?.email),
    ];
  }

  private async send(actor: AuthUser, c: CaseForAgreement, existing: AgreementRow | null) {
    const signers = await this.invitees(c);
    const attempts = (existing?.attempts ?? 0) + 1;
    const missing = signers.filter((s) => !s.email);
    let data: Prisma.CaseAgreementUncheckedUpdateInput;
    if (missing.length) {
      data = { status: 'failed', providerRef: null, expiresAt: null };
    } else {
      try {
        const env = await this.esign.send({
          caseRef: c.ref,
          title: `Vendor agreement — ${c.general?.legalName ?? c.ref}`,
          // TODO: attach the agreement PDF Legal approved once the live provider is chosen.
          invitees: signers.map((s) => ({ key: s.role, name: s.name, email: s.email })),
        });
        data = { status: 'sent', providerRef: env.ref, expiresAt: env.expiresAt };
      } catch {
        data = { status: 'failed', providerRef: null, expiresAt: null };
      }
    }
    const sentAt = new Date();
    const common = {
      mode: 'digital',
      signers: signers as unknown as Prisma.InputJsonValue,
      attempts,
      sentAt,
      lastRemindedAt: null,
      signedAt: null,
    };
    await this.prisma.caseAgreement.upsert({
      where: { caseId: c.id },
      create: {
        id: newId(),
        caseId: c.id,
        ...common,
        ...(data as object),
      } as Prisma.CaseAgreementUncheckedCreateInput,
      update: { ...common, ...data },
    });
    await this.audit.append({
      action: data.status === 'sent' ? 'agreement.esign_sent' : 'agreement.esign_failed',
      entityType: 'Case',
      entityId: c.id,
      actorId: actor.id,
      detail: {
        ref: c.ref,
        attempt: attempts,
        ...(missing.length ? { missingEmail: missing.map((s) => s.role) } : {}),
      },
    });
    if (data.status === 'failed') {
      await this.notifyOwners(
        c,
        'agreement.esign_failed',
        `The agreement for ${c.ref} could not be sent for e-sign. Check the signers and re-send it.`,
      );
    }
  }

  // ---------- progress ----------

  /** Reads the provider's progress for a sent e-sign request and stores the signed copy once done. */
  private async refresh(actor: AuthUser, c: CaseForAgreement, row: AgreementRow) {
    if (row.mode !== 'digital' || row.status !== 'sent' || !row.providerRef) return row;
    let st;
    try {
      st = await this.esign.status(row.providerRef);
    } catch {
      return row; // provider unreachable: show the last known state
    }
    const signers = this.signersOf(row).map((s) => {
      const p = st.signers.find((x) => x.key === s.role);
      return p
        ? {
            ...s,
            status: p.status,
            signedAt: p.signedAt ? p.signedAt.toISOString() : s.signedAt,
          }
        : s;
    });
    const json = signers as unknown as Prisma.InputJsonValue;

    if (st.state === 'completed') {
      // Claim the completion once, so two viewers cannot store the signed copy twice.
      const claimed = await this.prisma.caseAgreement.updateMany({
        where: { id: row.id, status: 'sent' },
        data: { status: 'signed', signedAt: new Date(), signers: json },
      });
      if (claimed.count === 1) {
        try {
          const doc = await this.esign.signedDocument(row.providerRef);
          const file: UploadedFile = {
            buffer: doc.content,
            originalname: doc.filename,
            mimetype: 'application/pdf',
          };
          await this.documents.store(actor, c.id, SIGNED_AGREEMENT_DOC_TYPE, file, undefined, {
            source: 'legal_review',
            comment: 'Signed copy returned by e-sign.',
          });
        } catch (err) {
          // Keep it as sent so the next view tries again.
          await this.prisma.caseAgreement.update({
            where: { id: row.id },
            data: { status: 'sent', signedAt: null },
          });
          throw err;
        }
        await this.audit.append({
          action: 'agreement.esign_completed',
          entityType: 'Case',
          entityId: c.id,
          actorId: actor.id,
          detail: { ref: c.ref },
        });
        await this.notifyOwners(c, 'agreement.signed', `The agreement for ${c.ref} is signed.`);
      }
    } else {
      const status: AgreementStatus =
        st.state === 'declined' ? 'declined' : st.state === 'expired' ? 'expired' : 'sent';
      await this.prisma.caseAgreement.update({
        where: { id: row.id },
        data: { status, signers: json },
      });
      if (status !== 'sent') {
        await this.audit.append({
          action: `agreement.esign_${status}`,
          entityType: 'Case',
          entityId: c.id,
          actorId: actor.id,
          detail: { ref: c.ref },
        });
      }
    }
    return (await this.row(c.id))!;
  }

  /** The agreement's state for the case page. */
  async view(actor: AuthUser, caseId: string) {
    const c = await this.loadCase(actor, caseId);
    const applies = this.applies(c);
    let row = await this.row(caseId);
    if (row) row = await this.refresh(actor, c, row);
    const docs = await this.prisma.document.findMany({
      where: { caseId, docType: SIGNED_AGREEMENT_DOC_TYPE },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        filename: true,
        sizeBytes: true,
        status: true,
        uploadedById: true,
        createdAt: true,
      },
    });
    const owner = isCaseOwner(c, actor.id) || this.isAdmin(actor);
    const status = row?.status as AgreementStatus | undefined;
    const signers = row ? this.signersOf(row) : [];
    const open = !['approved', 'rejected', 'cancelled'].includes(c.stage);
    return {
      applies,
      mode: (row?.mode ?? c.general?.agreementMode ?? null) as 'manual' | 'digital' | null,
      /** null until Legal approves. */
      status: status ?? null,
      signers,
      signedCount: signers.filter((s) => s.status === 'signed').length,
      attempts: row?.attempts ?? 0,
      sentAt: row?.sentAt ?? null,
      expiresAt: row?.expiresAt ?? null,
      lastRemindedAt: row?.lastRemindedAt ?? null,
      signedAt: row?.signedAt ?? null,
      documents: docs.map((d) => ({
        ...d,
        canRemove: status === 'awaiting_upload' && d.uploadedById === actor.id,
      })),
      canUpload: open && owner && status === 'awaiting_upload',
      canRemind: open && this.mayChase(actor, c) && status === 'sent',
      canRetrigger:
        open &&
        this.mayChase(actor, c) &&
        (status === 'expired' || status === 'declined' || status === 'failed'),
    };
  }

  // ---------- actions ----------

  /** Sends the signing link again to whoever has not signed yet (link still valid). */
  async remind(actor: AuthUser, caseId: string) {
    const c = await this.loadCase(actor, caseId);
    if (!this.mayChase(actor, c)) {
      throw new ForbiddenException('Only the proposer or Legal can chase the signatures.');
    }
    let row = await this.row(caseId);
    if (row) row = await this.refresh(actor, c, row);
    if (!row || row.mode !== 'digital' || row.status !== 'sent' || !row.providerRef) {
      throw new BadRequestException('There is no open e-sign request to remind.');
    }
    if (row.lastRemindedAt && Date.now() - row.lastRemindedAt.getTime() < REMIND_COOLDOWN_MS) {
      throw new BadRequestException('A reminder was just sent. Try again in a minute.');
    }
    const pending = this.signersOf(row).filter((s) => s.status === 'pending');
    await this.esign.remind(
      row.providerRef,
      pending.map((s) => s.role),
    );
    await this.prisma.caseAgreement.update({
      where: { id: row.id },
      data: { lastRemindedAt: new Date() },
    });
    await this.audit.append({
      action: 'agreement.esign_reminded',
      entityType: 'Case',
      entityId: caseId,
      actorId: actor.id,
      detail: { ref: c.ref, to: pending.map((s) => s.role) },
    });
    return { reminded: pending.length };
  }

  /** Replaces an expired, declined or failed e-sign request with a new one (new links). */
  async retrigger(actor: AuthUser, caseId: string) {
    const c = await this.loadCase(actor, caseId);
    if (!this.mayChase(actor, c)) {
      throw new ForbiddenException('Only the proposer or Legal can re-send the agreement.');
    }
    let row = await this.row(caseId);
    if (row) row = await this.refresh(actor, c, row);
    if (!row || row.mode !== 'digital' || !['expired', 'declined', 'failed'].includes(row.status)) {
      throw new BadRequestException('Only an expired, declined or failed request can be re-sent.');
    }
    if (row.providerRef) await this.esign.void(row.providerRef).catch(() => undefined);
    await this.send(actor, c, row);
    return { status: (await this.row(caseId))!.status };
  }

  /** Manual route: the uploaded signed agreement is final. */
  async submitSigned(actor: AuthUser, caseId: string) {
    const c = await this.loadCase(actor, caseId);
    if (!isCaseOwner(c, actor.id) && !this.isAdmin(actor)) {
      throw new ForbiddenException('Only the proposer can submit the signed agreement.');
    }
    const row = await this.row(caseId);
    if (row?.status !== 'awaiting_upload') {
      throw new BadRequestException('This case is not waiting for a signed agreement.');
    }
    const clean = await this.prisma.document.count({
      where: { caseId, docType: SIGNED_AGREEMENT_DOC_TYPE, status: 'CLEAN' },
    });
    if (!clean) throw new BadRequestException('Upload the signed agreement before submitting it.');
    await this.prisma.caseAgreement.update({
      where: { id: row.id },
      data: { status: 'signed', signedAt: new Date(), signedById: actor.id },
    });
    await this.audit.append({
      action: 'agreement.signed_uploaded',
      entityType: 'Case',
      entityId: caseId,
      actorId: actor.id,
      detail: { ref: c.ref, files: clean },
    });
    return { ok: true, ref: c.ref };
  }

  /** SAP confirmation waits until the vendor agreement (when there is one) is signed. */
  async assertReadyForSap(caseId: string) {
    const row = await this.row(caseId);
    if (row && row.status !== 'signed') {
      throw new BadRequestException(
        row.mode === 'manual'
          ? 'The signed vendor agreement has not been uploaded yet.'
          : 'The vendor agreement has not been signed by everyone yet.',
      );
    }
  }

  private async notifyOwners(c: CaseForAgreement, kind: string, text: string) {
    for (const owner of caseOwnerIds(c)) {
      await this.notifications.notify(owner, kind, text, `/cases/${c.id}`).catch(() => undefined);
    }
  }
}
