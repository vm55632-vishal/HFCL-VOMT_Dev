'use client';

import { useState } from 'react';
import { DRAFT_AGREEMENT_DOC_TYPE } from '@vop/shared';
import { apiFetch } from '../lib/api';
import ManualKycDocs from './ManualKycDocs';
import { Icon } from './icons';

/**
 * The proposer's open task on a case whose agreement is signed manually: upload the draft vendor
 * agreement and send it to Legal. The other reviews already run in parallel; Legal's review opens
 * once this is sent.
 */
export default function DraftAgreementTask({
  caseId,
  onSent,
  correction,
}: {
  caseId: string;
  onSent: (ref: string) => void | Promise<void>;
  /** Legal sent the draft back: their comment, and who wrote it. */
  correction?: { note: string; by?: string | null } | null;
}) {
  const [count, setCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    setBusy(true);
    setError(null);
    try {
      const r = await apiFetch<{ ref: string }>(`/cases/${caseId}/draft-agreement/submit`, {
        method: 'POST',
      });
      await onSent(r.ref);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not send the draft agreement.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card dat" id="draft-agreement">
      <div className="dat__head">
        <span className="dat__icon" aria-hidden="true">
          <Icon name="doc" size={20} />
        </span>
        <div>
          <h2>Draft agreement</h2>
          <p className="muted">
            {correction
              ? 'Upload the corrected draft and send it to Legal again.'
              : 'Upload the draft vendor agreement and send it to Legal.'}
          </p>
        </div>
        <span className="pill pill--warn">
          {correction ? 'Correction needed' : 'Action needed'}
        </span>
      </div>
      {correction && (
        <div className="rv-alert rv-alert--warn dat__note" role="status">
          <Icon name="comment" size={18} />
          <div>
            <strong>Legal{correction.by ? ` (${correction.by})` : ''}:</strong> {correction.note}
          </div>
        </div>
      )}
      <ManualKycDocs
        caseId={caseId}
        docType={DRAFT_AGREEMENT_DOC_TYPE}
        what="the draft agreement"
        onCount={setCount}
      />
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="req__actions">
        <button
          type="button"
          className="btn"
          disabled={busy || count === 0}
          onClick={() => void send()}
        >
          {busy ? 'Sending…' : 'Send to Legal'}
          {!busy && <Icon name="arrow" size={16} />}
        </button>
      </div>
    </section>
  );
}
