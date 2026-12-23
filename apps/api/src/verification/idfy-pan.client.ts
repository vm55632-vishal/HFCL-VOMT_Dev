import { Inject, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { AppConfig } from '@vop/config';
import { APP_CONFIG } from '../config/config.module';

/** What IDfy checks: the PAN, and the holder's name and date as printed on it. */
export interface PanCheckInput {
  pan: string;
  name: string;
  /** Date of birth, or of incorporation / formation for a non-individual: YYYY-MM-DD. */
  dob: string;
}

/** The outcome of a finished IDfy task. */
export interface PanCheckOutcome {
  panValid: boolean;
  nameMatch: boolean;
  dobMatch: boolean;
  panStatus?: string;
  aadhaarStatus?: string;
}

export type PanTaskState =
  | { state: 'in_progress' }
  | { state: 'completed'; outcome: PanCheckOutcome; raw: unknown }
  | { state: 'failed'; message: string; raw?: unknown };

/** An IDfy call that could not be completed. The message is safe to show to the user. */
export class IdfyError extends Error {}

const TIMEOUT_MS = 15_000;

/**
 * IDfy "verify with source" for a PAN. Asynchronous:
 *   1. POST {base}/v3/tasks/async/verify_with_source/ind_pan  -> { request_id }
 *   2. GET  {base}/v3/tasks?request_id=<id>                   -> the task, once finished
 * Credentials come only from config and never reach the browser or the logs.
 */
@Injectable()
export class IdfyPanClient {
  private readonly logger = new Logger(IdfyPanClient.name);

  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  get configured(): boolean {
    const { accountId, apiKey } = this.config.idfy;
    return !!accountId && !!apiKey;
  }

  /** Queue a check. Returns IDfy's request id, which is what the result is looked up by. */
  async submit(taskId: string, input: PanCheckInput): Promise<string> {
    const body = await this.call('/v3/tasks/async/verify_with_source/ind_pan', {
      method: 'POST',
      body: JSON.stringify({
        task_id: taskId,
        group_id: randomUUID(),
        data: { id_number: input.pan, full_name: input.name, dob: input.dob },
      }),
    });
    const id = (body as { request_id?: unknown } | null)?.request_id;
    if (typeof id !== 'string' || !id) {
      throw new IdfyError('The PAN verification service did not accept the request. Try again.');
    }
    return id;
  }

  /** Ask for the result of a queued check. */
  async fetchResult(requestId: string): Promise<PanTaskState> {
    const body = await this.call(`/v3/tasks?request_id=${encodeURIComponent(requestId)}`, {
      method: 'GET',
    });
    const state = parsePanTask(body, requestId);
    if (state.state === 'failed') {
      this.logger.warn(`IDfy PAN task ${requestId} failed: ${state.message}`);
    }
    return state;
  }

  private async call(path: string, init: { method: string; body?: string }): Promise<unknown> {
    const { baseUrl, accountId, apiKey } = this.config.idfy;
    let res: Response;
    try {
      res = await fetch(`${baseUrl.replace(/\/$/, '')}${path}`, {
        ...init,
        headers: {
          'Content-Type': 'application/json',
          'account-id': accountId ?? '',
          'api-key': apiKey ?? '',
        },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (err) {
      this.logger.warn(`IDfy request failed: ${(err as Error).name}`);
      throw new IdfyError('The PAN verification service is unavailable. Try again.');
    }
    if (!res.ok) {
      // The body may echo the PAN or name, so only the status is logged.
      this.logger.warn(`IDfy answered HTTP ${res.status}`);
      if (res.status === 401 || res.status === 403) {
        throw new IdfyError(
          'The PAN verification service rejected our credentials. Contact the administrator.',
        );
      }
      if (res.status === 429) {
        throw new IdfyError('The PAN verification service is busy. Try again in a minute.');
      }
      throw new IdfyError('The PAN verification service could not process the request. Try again.');
    }
    return res.json().catch(() => null) as Promise<unknown>;
  }
}

const obj = (v: unknown): Record<string, unknown> | undefined =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;

/**
 * Read an IDfy task.
 *
 * TODO(idfy): the request side is from IDfy's own samples, but the result field names below
 * (result.source_output: status, pan_status, name_match, dob_match, aadhaar_seeding_status) still
 * have to be confirmed against a real response or IDfy's documentation. Until then this fails
 * closed: a finished task that lacks any expected field is "failed", never verified.
 */
export function parsePanTask(body: unknown, requestId: string): PanTaskState {
  const tasks = (Array.isArray(body) ? body : [body])
    .map(obj)
    .filter((t): t is Record<string, unknown> => !!t);
  const task =
    tasks.find((t) => t.request_id === requestId) ??
    (tasks.length === 1 && tasks[0]!.request_id === undefined ? tasks[0] : undefined);
  // Not listed yet: the task is still queued.
  if (!task) return { state: 'in_progress' };

  const status = String(task.status ?? '').toLowerCase();
  if (status === 'failed') {
    return {
      state: 'failed',
      message: 'The PAN could not be checked with the source. Try again.',
      raw: body,
    };
  }
  if (status !== 'completed') return { state: 'in_progress' };

  const out = obj(obj(task.result)?.source_output);
  const panStatus = typeof out?.pan_status === 'string' ? out.pan_status.trim() : undefined;
  const found = typeof out?.status === 'string' ? out.status.toLowerCase() : undefined;
  if (found === 'id_not_found') {
    return {
      state: 'completed',
      outcome: { panValid: false, nameMatch: false, dobMatch: false, panStatus },
      raw: body,
    };
  }
  if (
    !out ||
    !panStatus ||
    typeof out.name_match !== 'boolean' ||
    typeof out.dob_match !== 'boolean'
  ) {
    return {
      state: 'failed',
      message:
        'The PAN verification service sent a reply we could not read. Contact the administrator.',
      raw: body,
    };
  }
  const seeding = out.aadhaar_seeding_status;
  let aadhaarStatus: string | undefined;
  if (typeof seeding === 'boolean') aadhaarStatus = seeding ? 'Linked' : 'Not linked';
  else if (typeof seeding === 'string') aadhaarStatus = seeding.trim() || undefined;
  return {
    state: 'completed',
    outcome: {
      panValid: isValidPanStatus(panStatus),
      nameMatch: out.name_match,
      dobMatch: out.dob_match,
      panStatus,
      aadhaarStatus,
    },
    raw: body,
  };
}

/**
 * "Existing and Valid…" is valid; "Invalid", "Not valid", "Fake", "Deleted"… are not. Only "not"
 * right before "valid" counts: IDfy's "Existing and Valid. Not Applicable" (Aadhaar seeding does
 * not apply, e.g. to a company) is a valid PAN.
 */
export function isValidPanStatus(status: string): boolean {
  if (/\b(invalid|not\s+valid|fake|deleted|deactivated|non-?existing)\b/i.test(status))
    return false;
  return /\bvalid\b/i.test(status);
}
