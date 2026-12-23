'use client';
import Link from 'next/link';

import { useCallback, useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { apiFetch, ApiError } from '../../../lib/api';

interface CaseRow {
  id: string;
  ref: string;
  legalName: string;
  categoryKey: string;
  stage: string;
  tier: string;
  createdAt: string;
}

const STAGE_LABELS: Record<string, string> = {
  evaluation: 'Evaluation Card',
  scm: 'SCM Approval and Feedback',
  rcm: 'RCM Approval',
  ey: 'EY DD',
  ncm: 'NCM Approval',
  infosec: 'InfoSec',
  fcu: 'FCU',
  operation: 'Operation',
  legal: 'Legal',
  sap: 'SAP confirmation',
};

const STAGE_BLURB: Record<string, string> = {
  evaluation:
    'Collection agency requests awaiting your evaluation, before the other reviews start.',
  scm: 'Collection agency requests Evaluation Card has approved, awaiting your approval and feedback.',
  rcm: 'Collection agency requests SCM has approved, awaiting your approval.',
  ey: 'Collection agency requests FCU DD has cleared, awaiting your EY due diligence and report.',
  ncm: 'Collection agency requests EY DD has approved, awaiting your approval.',
  infosec: 'Cases needing IT / network / application / PII access, awaiting your security review.',
  fcu: 'Submitted cases awaiting your fraud-control review.',
  operation: 'Cases whose reviews are done, awaiting your operations check before SAP.',
  legal: 'Submitted cases awaiting your legal review and agreement drafting.',
  sap: 'Cases where every review and approval is complete — confirm them into SAP/ERP.',
};

export default function StageQueue() {
  const { stage } = useParams<{ stage: string }>();
  const [rows, setRows] = useState<CaseRow[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const label = STAGE_LABELS[stage] ?? stage;
  // Set when a reviewer has just decided a case and been sent back here.
  const params = useSearchParams();
  const doneRef = params.get('done');
  const decision = params.get('decision');
  const doneText =
    doneRef && decision
      ? `${doneRef} ${
          decision === 'approve' ? 'approved' : decision === 'reject' ? 'rejected' : 'sent back'
        }.`
      : null;

  const load = useCallback(async () => {
    try {
      setRows(await apiFetch<CaseRow[]>(`/cases?queue=${encodeURIComponent(stage)}`));
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : 'Failed to load.');
    }
  }, [stage]);
  useEffect(() => {
    void load();
  }, [load]);

  return (
    <main className="wrap">
      <div className="topbar">
        <div>
          <h1>{label} queue</h1>
          <p className="lead">
            {STAGE_BLURB[stage] ?? 'Cases awaiting this stage.'} · {rows.length}
          </p>
        </div>
      </div>
      {doneText && (
        <div
          className={`rv-alert rv-alert--${decision === 'approve' ? 'info' : 'warn'}`}
          role="status"
        >
          <span>{doneText}</span>
        </div>
      )}
      {msg && <p className="note">{msg}</p>}

      <section className="card">
        <table className="tbl">
          <thead>
            <tr>
              <th>Ref</th>
              <th>Vendor</th>
              <th>Category</th>
              <th>Tier</th>
              <th>Raised</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id}>
                <td>
                  <Link href={`/cases/${c.id}`}>
                    <code>{c.ref}</code>
                  </Link>
                </td>
                <td>{c.legalName}</td>
                <td className="muted">{c.categoryKey}</td>
                <td>
                  <span className={`pill tier--${c.tier}`}>{c.tier}</span>
                </td>
                <td className="muted">{new Date(c.createdAt).toLocaleDateString()}</td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={5} className="muted">
                  Nothing awaiting {label} right now.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>
    </main>
  );
}
