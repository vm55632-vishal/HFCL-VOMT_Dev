'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AGREEMENT_SIGNER_LABELS,
  SIGNED_AGREEMENT_DOC_TYPE,
  type AgreementSigner,
  type AgreementStatus,
} from '@vop/shared';
import { API_BASE, apiFetch } from '../lib/api';
import DocLink from './DocLink';
import ManualKycDocs from './ManualKycDocs';
import { Icon } from './icons';

export interface AgreementView {
  applies: boolean;
  mode: 'manual' | 'digital' | null;
  status: AgreementStatus | null;
  signers: AgreementSigner[];
  signedCount: number;
  attempts: number;
  sentAt: string | null;
  expiresAt: string | null;
  lastRemindedAt: string | null;
  signedAt: string | null;
  documents: { id: string; filename: string; sizeBytes: number; status: string }[];
  canUpload: boolean;
  canRemind: boolean;
  canRetrigger: boolean;
}

/** How often an open e-sign request is re-read while the page is open. */
const POLL_MS = 10_000;

const date = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('en-IN', {
        day: 'numeric',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit',
      })
    : '';

/** "in 6 days", "in 3 hours", "in 40 minutes". */
function fromNow(iso: string): string {
  const ms = new Date(iso).getTime() - Date.now();
  const mins = Math.max(1, Math.round(ms / 60_000));
  if (mins < 60) return `in ${mins} minute${mins === 1 ? '' : 's'}`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `in ${hours} hour${hours === 1 ? '' : 's'}`;
  const days = Math.round(hours / 24);
  return `in ${days} days`;
}

const STATUS_PILL: Record<AgreementStatus, { text: string; tone: string }> = {
  awaiting_upload: { text: 'Upload needed', tone: 'warn' },
  sent: { text: 'Out for signature', tone: 'info' },
  expired: { text: 'Link expired', tone: 'danger' },
  declined: { text: 'Declined', tone: 'danger' },
  failed: { text: 'Not sent', tone: 'danger' },
  signed: { text: 'Signed', tone: 'ok' },
};

/**
 * The vendor agreement once Legal has approved it.
 * - Manual signature: the proposer uploads the signed agreement and submits it.
 * - Digital signature: who has signed (x of 3), when the link expires, a reminder for whoever is
 *   left, and a new link when it expired or was declined. The signed copy appears when done.
 * Renders nothing until Legal approves (or when the case has no agreement).
 */
export default function AgreementExecution({
  caseId,
  onState,
}: {
  caseId: string;
  /** Told the agreement's state, e.g. so SAP confirmation can wait for the signature. */
  onState?: (v: AgreementView | null) => void;
}) {
  const [v, setV] = useState<AgreementView | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [uploaded, setUploaded] = useState(0);

  const load = useCallback(async () => {
    try {
      const next = await apiFetch<AgreementView>(`/cases/${caseId}/agreement`);
      setV(next);
      onState?.(next);
    } catch {
      /* keep the last state */
    }
  }, [caseId, onState]);

  useEffect(() => {
    void load();
  }, [load]);

  // An open e-sign request is followed live while the page is open.
  useEffect(() => {
    if (v?.status !== 'sent') return;
    const t = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(t);
  }, [v?.status, load]);

  async function act(key: string, path: string, done: string) {
    setBusy(key);
    setMsg(null);
    try {
      await apiFetch(`/cases/${caseId}/agreement/${path}`, { method: 'POST' });
      setMsg({ ok: true, text: done });
      await load();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'That did not work.' });
    } finally {
      setBusy(null);
    }
  }

  if (!v || !v.applies || !v.status) return null;
  const pill = STATUS_PILL[v.status];
  const total = v.signers.length || 3;
  const digital = v.mode === 'digital';

  return (
    <section className="card agx" id="agreement">
      <div className="agx__head">
        <span className={`agx__icon agx__icon--${pill.tone}`} aria-hidden="true">
          <Icon name={v.status === 'signed' ? 'check' : 'doc'} size={20} />
        </span>
        <div className="agx__title">
          <h2>Vendor agreement</h2>
          <p className="muted">{digital ? 'Digital signature (e-sign)' : 'Manual signature'}</p>
        </div>
        <span className={`pill pill--${pill.tone}`}>{pill.text}</span>
      </div>

      {digital && v.status !== 'signed' && (
        <>
          <div className="agx__progress">
            <div className="agx__count">
              <strong>
                {v.signedCount} of {total}
              </strong>{' '}
              signed
            </div>
            <div
              className="agx__bar"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={total}
              aria-valuenow={v.signedCount}
              aria-label="Signatures collected"
            >
              <span style={{ width: `${(v.signedCount / total) * 100}%` }} />
            </div>
            <div className="agx__when muted">
              {v.status === 'sent' && v.expiresAt && <>Link expires {fromNow(v.expiresAt)}</>}
              {v.status === 'expired' && v.expiresAt && <>Link expired {date(v.expiresAt)}</>}
              {v.status === 'declined' && <>A signer declined</>}
              {v.status === 'failed' && <>Could not be sent</>}
              {v.attempts > 1 && <> · attempt {v.attempts}</>}
            </div>
          </div>

          <ol className="agx__signers">
            {v.signers.map((s) => (
              <li key={s.role} className={`agx__signer is-${s.status}`}>
                <span className="agx__dot" aria-hidden="true">
                  <Icon
                    name={s.status === 'signed' ? 'check' : s.status === 'declined' ? 'x' : 'clock'}
                    size={14}
                  />
                </span>
                <span className="agx__who">
                  <strong>{s.name}</strong>
                  <small>
                    {AGREEMENT_SIGNER_LABELS[s.role]}
                    {s.email ? ` · ${s.email}` : ' · no email on file'}
                  </small>
                </span>
                <span className="agx__state">
                  {s.status === 'signed'
                    ? `Signed ${date(s.signedAt)}`
                    : s.status === 'declined'
                      ? 'Declined'
                      : 'Waiting'}
                </span>
              </li>
            ))}
          </ol>

          {v.status === 'failed' && (
            <p className="agx__hint">
              The request could not be sent. Check that every signer has an email address, then send
              it again.
            </p>
          )}

          {(v.canRemind || v.canRetrigger) && (
            <div className="req__actions">
              {v.canRetrigger && (
                <button
                  type="button"
                  className="btn"
                  disabled={busy !== null}
                  onClick={() =>
                    void act('retrigger', 'retrigger', 'A new signing link has been sent.')
                  }
                >
                  <Icon name="refresh" size={16} />
                  {busy === 'retrigger' ? 'Sending…' : 'Send new link'}
                </button>
              )}
              {v.canRemind && (
                <button
                  type="button"
                  className="btn btn--ghost"
                  disabled={busy !== null}
                  onClick={() =>
                    void act('remind', 'remind', 'Reminder sent to everyone who has not signed.')
                  }
                >
                  <Icon name="mail" size={16} />
                  {busy === 'remind' ? 'Sending…' : 'Send reminder'}
                </button>
              )}
            </div>
          )}
        </>
      )}

      {!digital && v.status === 'awaiting_upload' && (
        <>
          {v.canUpload ? (
            <>
              <ManualKycDocs
                caseId={caseId}
                docType={SIGNED_AGREEMENT_DOC_TYPE}
                what="the signed agreement"
                split
                onCount={setUploaded}
              />
              <div className="req__actions">
                <button
                  type="button"
                  className="btn"
                  disabled={busy !== null || uploaded === 0}
                  onClick={() => void act('submit', 'submit', 'Signed agreement submitted.')}
                >
                  {busy === 'submit' ? 'Submitting…' : 'Submit signed agreement'}
                </button>
              </div>
            </>
          ) : (
            <p className="muted">Waiting for the proposer to upload the signed agreement.</p>
          )}
        </>
      )}

      {v.status === 'signed' && (
        <div className="agx__done">
          <p>
            Signed{v.signedAt ? ` on ${date(v.signedAt)}` : ''}
            {digital ? ` by all ${total} signers` : ''}.
          </p>
          <div className="fv-docs">
            {v.documents
              .filter((d) => d.status === 'CLEAN')
              .map((d) => (
                <DocLink
                  key={d.id}
                  className="fv-doc"
                  href={`${API_BASE}/cases/${caseId}/documents/${d.id}/download`}
                  filename={d.filename}
                  title={`Open ${d.filename}`}
                >
                  <Icon name="doc" size={14} />
                  <span className="fv-doc__name">{d.filename}</span>
                </DocLink>
              ))}
          </div>
        </div>
      )}

      {msg && (
        <p className={msg.ok ? 'agx__msg' : 'error'} role="status">
          {msg.text}
        </p>
      )}
    </section>
  );
}
