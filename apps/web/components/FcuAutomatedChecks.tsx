'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { MANUAL_KYC_DOC_TYPE } from '@vop/shared';
import { apiFetch, ApiError, API_BASE } from '../lib/api';
import { Icon } from './icons';
import DocLink from './DocLink';
import type { CaseFile } from './CaseFiles';
import { useModalBehavior } from './useModalBehavior';

type KycStatus = 'not_initiated' | 'pending' | 'in_progress' | 'passed' | 'failed' | 'incomplete';

interface KycCheck {
  key: string;
  label: string;
  scope: string;
  status: KycStatus;
  initiatedAt: string | null;
  updatedAt: string | null;
  summary: string | null;
}
interface KycSummary {
  signatory: { name: string; mobile: string; email: string; pan: string };
  digi: KycCheck;
  risk?: {
    overall: 'not_initiated' | 'in_progress' | 'passed' | 'failed';
    checks: KycCheck[];
  };
}

const LABEL: Record<KycStatus, string> = {
  not_initiated: 'Not run',
  pending: 'Queued',
  in_progress: 'Running',
  passed: 'Passed',
  failed: 'Failed',
  incomplete: 'Incomplete',
};
const ICON: Record<string, string> = {
  digi_kyc: 'shield',
  manual_kyc: 'doc',
  hunter: 'search',
  ixsite: 'flow',
  crif_cibil: 'chart',
};

const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '';
const size = (n: number) =>
  n < 1024 * 1024
    ? `${Math.max(1, Math.round(n / 1024))} KB`
    : `${(n / 1024 / 1024).toFixed(1)} MB`;

/**
 * The FCU's read-only view of the checks done on the signatory when the proposer filled the
 * questionnaire: Digi KYC (or the manual KYC documents, if the proposer took the manual route) and
 * the risk checks Hunter, IXSite and CRIF / CIBIL. Nothing is started or re-run from here: Digi KYC
 * can only be done once.
 */
export default function FcuAutomatedChecks({
  caseId,
  kycMode,
  docs,
}: {
  caseId: string;
  /** The KYC route the proposer chose: 'digital' (Digi KYC) or 'manual' (documents). */
  kycMode?: string | null;
  /** The case's documents; the manual KYC ones are picked out here. */
  docs: CaseFile[];
}) {
  const [data, setData] = useState<KycSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showManual, setShowManual] = useState(false);
  const manual = kycMode === 'manual';
  const kycDocs = docs.filter((d) => d.docType === MANUAL_KYC_DOC_TYPE);

  const load = useCallback(async () => {
    try {
      setData(await apiFetch<KycSummary>(`/cases/${caseId}/kyc`));
      setError(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not load the automated checks.');
    }
  }, [caseId]);

  useEffect(() => {
    void load();
  }, [load]);

  // A check still finishing: refresh every few seconds; the server moves the run forward on read.
  const running = data?.digi.status === 'in_progress' || data?.risk?.overall === 'in_progress';
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => void load(), 3000);
    return () => clearInterval(t);
  }, [running, load]);

  if (!data) {
    return error ? (
      <p className="error" role="alert">
        {error}
      </p>
    ) : (
      <div className="dk-card dk-skeleton" aria-busy="true">
        <span />
        <span />
      </div>
    );
  }

  const latestDoc = kycDocs.reduce<string | null>(
    (m, d) => (!m || d.createdAt > m ? d.createdAt : m),
    null,
  );
  const cleanDocs = kycDocs.filter((d) => d.status === 'CLEAN').length;
  const kycRow: KycCheck = manual
    ? {
        key: 'manual_kyc',
        label: 'Manual KYC',
        scope: '',
        status: cleanDocs > 0 ? 'passed' : 'not_initiated',
        initiatedAt: null,
        updatedAt: latestDoc,
        summary: `${cleanDocs} document${cleanDocs === 1 ? '' : 's'}`,
      }
    : data.digi;
  const checks = [kycRow, ...(data.risk?.checks ?? [])];

  return (
    <div className="fac">
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <ul className="dk-risk">
        {checks.map((k) => (
          <li key={k.key}>
            <span className="dk-risk__icon" aria-hidden="true">
              <Icon name={ICON[k.key] ?? 'shield'} size={16} />
            </span>
            <span className="dk-risk__name">
              <strong>{k.label}</strong>
              <small>{k.summary ?? k.scope}</small>
            </span>
            <span className="dk-risk__when">{when(k.updatedAt ?? k.initiatedAt)}</span>
            <span className="fac__end">
              {k.key === 'manual_kyc' && (
                <button
                  type="button"
                  className="btn btn--sm btn--ghost"
                  onClick={() => setShowManual(true)}
                >
                  View details
                </button>
              )}
              <span className={`kyc-pill kyc-pill--${k.status}`}>
                {k.key === 'manual_kyc' && k.status === 'passed'
                  ? 'Documents provided'
                  : LABEL[k.status]}
              </span>
            </span>
          </li>
        ))}
      </ul>

      {showManual && (
        <ManualKycDialog
          caseId={caseId}
          signatory={data.signatory}
          docs={kycDocs}
          onClose={() => setShowManual(false)}
        />
      )}
    </div>
  );
}

/** The manual KYC the proposer did instead of Digi KYC: who was checked and the documents given. */
function ManualKycDialog({
  caseId,
  signatory,
  docs,
  onClose,
}: {
  caseId: string;
  signatory: KycSummary['signatory'];
  docs: CaseFile[];
  onClose: () => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useModalBehavior({ panelRef, initialFocusRef: closeRef, onClose });
  const mobile = signatory.mobile
    ? signatory.mobile.startsWith('+')
      ? signatory.mobile
      : `+91 ${signatory.mobile}`
    : '—';

  return (
    <div
      className="vdm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        className="vdm__panel dlg mkd"
        role="dialog"
        aria-modal="true"
        aria-labelledby="mkd-title"
      >
        <div className="vdm__grab" aria-hidden="true" />
        <div className="dlg__body">
          <span className="dlg__icon mkd__icon" aria-hidden="true">
            <Icon name="doc" size={24} />
          </span>
          <h2 id="mkd-title">Manual KYC</h2>

          <h3 className="mkd__h">Signatory</h3>
          <dl className="mkd__who">
            <div>
              <dt>Name</dt>
              <dd>{signatory.name || '—'}</dd>
            </div>
            <div>
              <dt>PAN</dt>
              <dd className="mono">{signatory.pan || '—'}</dd>
            </div>
            <div>
              <dt>Email</dt>
              <dd>{signatory.email || '—'}</dd>
            </div>
            <div>
              <dt>Mobile</dt>
              <dd>{mobile}</dd>
            </div>
          </dl>

          <h3 className="mkd__h">
            Documents <span className="mkd__count">{docs.length}</span>
          </h3>
          {docs.length === 0 ? (
            <p className="muted">No documents were uploaded.</p>
          ) : (
            <ul className="mkd__docs">
              {docs.map((d) => (
                <li key={d.id}>
                  <span className="dk-risk__icon" aria-hidden="true">
                    <Icon name="doc" size={16} />
                  </span>
                  <span className="mkd__doc">
                    <strong title={d.filename}>{d.filename}</strong>
                    <small>
                      {size(d.sizeBytes)} · {d.uploadedByName ?? 'Proposer'} · {when(d.createdAt)}
                    </small>
                  </span>
                  {d.status === 'CLEAN' ? (
                    <DocLink
                      className="btn btn--sm btn--ghost"
                      href={`${API_BASE}/cases/${caseId}/documents/${d.id}/download`}
                      filename={d.filename}
                    >
                      Open
                    </DocLink>
                  ) : (
                    <span className="kyc-pill kyc-pill--incomplete">{d.status.toLowerCase()}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="dlg__foot">
          <button ref={closeRef} type="button" className="btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
