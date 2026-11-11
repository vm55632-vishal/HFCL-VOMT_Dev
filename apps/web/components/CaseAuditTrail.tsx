'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { STAGE_LABELS, docTypeLabel } from '@vop/shared';
import { apiFetch } from '../lib/api';
import { Icon } from './icons';
import { initials } from './DetailParts';

interface TrailChange {
  key: string;
  section: string;
  label: string;
  from: string;
  to: string;
}

interface TrailEntry {
  id: string;
  at: string;
  action: string;
  outcome: 'SUCCESS' | 'FAILURE' | 'DENIED';
  actor: { name: string; email: string | null } | null;
  actorRole: string | null;
  detail: Record<string, unknown>;
  file: { name: string; docType: string } | null;
  ip?: string | null;
  userAgent?: string | null;
}

type Kind = 'change' | 'status' | 'decision' | 'document' | 'kyc' | 'view' | 'other';

/** One line in the grid. A single action can give two lines (e.g. submit: fields + state). */
interface Row {
  rid: string;
  entry: TrailEntry;
  /** Stage the case was in when this happened (the grid groups by it). */
  stage: string;
  event: string;
  icon: string;
  description: string;
  kind: Kind;
  /** The button the user clicked. */
  button: string;
  status?: { from: string; to: string };
  changes?: TrailChange[];
}

const BUTTONS: Record<string, string> = {
  'case.draft_create': 'Autosave',
  'case.draft_save': 'Save draft',
  'case.create': 'Submit',
  'case.update': 'Resubmit case',
  'case.draft_discard': 'Discard draft',
  'case.comment': 'Add comment',
  'case.checklist': 'Checklist tick',
  'case.export_pdf': 'Export PDF',
  'case.view_sensitive': 'Show',
  'case.verify': 'Verify',
  'case.delete': 'Delete',
  'case.submit': 'Submit',
  'case.approve': 'Approve',
  'case.reject': 'Reject',
  'case.return': 'Send back',
  'case.hold': 'Hold',
  'case.resume': 'Resume',
  'case.cancel': 'Cancel case',
  'case.assign': 'Assign',
  'document.upload': 'Upload',
  'document.download': 'Download',
  'document.remove': 'Remove',
  'document.rejected_malware': 'Upload',
  'kyc.initiate': 'Initiate Digi KYC',
  'kyc.digi_resend': 'Resend link',
  'kyc.risk_initiate': 'Initiate checks',
  'kyc.digi_complete': 'System',
  'kyc.complete': 'System',
  'erp.push': 'System',
  'vendor.block': 'Block vendor',
  'vendor.reactivate': 'Reactivate',
};

/** Event name and icon for actions that are not a field update or a stage move. */
const EVENTS: Record<string, { event: string; icon: string; kind: Kind }> = {
  'case.draft_create': { event: 'Draft started', icon: 'plus', kind: 'change' },
  'case.draft_discard': { event: 'Draft discarded', icon: 'close', kind: 'change' },
  'case.comment': { event: 'Comment added', icon: 'comment', kind: 'other' },
  'case.checklist': { event: 'Checklist updated', icon: 'list', kind: 'decision' },
  'case.export_pdf': { event: 'Exported PDF', icon: 'download', kind: 'view' },
  'case.view_sensitive': { event: 'Viewed full value', icon: 'eye', kind: 'view' },
  'case.verify': { event: 'Verification run', icon: 'shield', kind: 'kyc' },
  'case.delete': { event: 'Case deleted', icon: 'close', kind: 'change' },
  'case.hold': { event: 'Put on hold', icon: 'clock', kind: 'decision' },
  'case.resume': { event: 'Resumed', icon: 'clock', kind: 'decision' },
  'case.assign': { event: 'Assigned', icon: 'user', kind: 'decision' },
  'document.upload': { event: 'Uploaded file(s)', icon: 'upload', kind: 'document' },
  'document.download': { event: 'Downloaded file', icon: 'download', kind: 'document' },
  'document.remove': { event: 'Removed file', icon: 'close', kind: 'document' },
  'document.rejected_malware': { event: 'Upload blocked', icon: 'alert', kind: 'document' },
  'kyc.initiate': { event: 'Digi KYC initiated', icon: 'shield', kind: 'kyc' },
  'kyc.digi_resend': { event: 'Digi KYC link resent', icon: 'mail', kind: 'kyc' },
  'kyc.risk_initiate': { event: 'Risk checks initiated', icon: 'shield', kind: 'kyc' },
  'kyc.digi_complete': { event: 'Digi KYC completed', icon: 'check', kind: 'kyc' },
  'kyc.complete': { event: 'KYC checks completed', icon: 'check', kind: 'kyc' },
  'erp.push': { event: 'Pushed to ERP', icon: 'building', kind: 'decision' },
  'vendor.block': { event: 'Vendor blocked', icon: 'lock', kind: 'decision' },
  'vendor.reactivate': { event: 'Vendor reactivated', icon: 'key', kind: 'decision' },
};

const DECISION: Record<string, { word: string; button: string; icon: string }> = {
  approve: { word: 'Approved', button: 'Approve', icon: 'check' },
  reject: { word: 'Rejected', button: 'Reject', icon: 'x' },
  sendback: { word: 'Sent back', button: 'Send back', icon: 'undo' },
};

const stageName = (s: string) =>
  STAGE_LABELS[s] ?? (s ? s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ') : '');
const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const roleLabel = (r: string | null) =>
  r ? r.replace(/_/g, ' ').replace(/\b[a-z]/g, (c) => c.toUpperCase()) : null;

/** Turn the recorded actions (oldest first) into grid lines, tracking the case's stage. */
function toRows(entriesOldestFirst: TrailEntry[]): Row[] {
  const rows: Row[] = [];
  let current = 'draft';
  for (const e of entriesOldestFirst) {
    const d = e.detail;
    const stageAt = str(d.from) ?? current;
    const button = BUTTONS[e.action] ?? '—';
    const base = { entry: e, stage: stageAt, button };
    const decision = str(d.decision);
    const remark = str(d.remark) ?? str(d.comment) ?? str(d.reason);
    // A submit recorded before stage moves were logged still moved the case into review.
    let next = str(d.to) ?? (e.action === 'case.create' ? 'review' : current);

    if (e.action.startsWith('case.stage_') || e.action.startsWith('case.sap_')) {
      const dec = DECISION[decision ?? ''] ?? {
        word: decision ?? '',
        button: decision ?? '',
        icon: 'flow',
      };
      const who = e.action.startsWith('case.sap_')
        ? 'SAP confirmation'
        : stageName(str(d.stage) ?? '');
      rows.push({
        ...base,
        rid: `${e.id}:d`,
        event: `${who}: ${dec.word}`,
        icon: dec.icon,
        description: remark ?? `${who} ${dec.word.toLowerCase()}`,
        kind: 'decision',
        button: dec.button,
      });
      next = str(d.phase) ?? current;
    } else if (EVENTS[e.action]) {
      const ev = EVENTS[e.action]!;
      const desc =
        e.file?.name ??
        remark ??
        (str(d.item) ? `${String(d.item)} — ${d.done ? 'ticked' : 'unticked'}` : null) ??
        (str(d.field) ? `Field: ${String(d.field).toUpperCase()}` : null) ??
        '';
      rows.push({
        ...base,
        rid: `${e.id}:e`,
        event: ev.event,
        icon: ev.icon,
        description: desc,
        kind: ev.kind,
      });
    }

    // A submit / resubmit recorded before field changes were logged: show the action itself.
    if ((e.action === 'case.create' || e.action === 'case.update') && !Array.isArray(d.changes)) {
      const create = e.action === 'case.create';
      rows.push({
        ...base,
        rid: `${e.id}:e`,
        event: create ? 'Submitted for review' : 'Resubmitted',
        icon: 'flow',
        description: create ? 'Case submitted for review' : 'Case amended and resubmitted',
        kind: 'decision',
      });
    }

    // A recorded save / submit lists the fields it changed.
    if (Array.isArray(d.changes)) {
      const changes = d.changes as TrailChange[];
      const names = changes.map((c) => c.label);
      rows.push({
        ...base,
        rid: `${e.id}:f`,
        event: 'Fields updated',
        icon: 'pencil',
        description: names.length
          ? names.slice(0, 4).join(', ') + (names.length > 4 ? ` +${names.length - 4} more` : '')
          : 'No field values changed',
        kind: 'change',
        changes,
      });
    }

    // The case moved to another stage.
    const isWorkflowAction =
      !EVENTS[e.action] && !e.action.startsWith('case.stage_') && !e.action.startsWith('case.sap_');
    if (next !== stageAt || (isWorkflowAction && str(d.to) && !Array.isArray(d.changes))) {
      rows.push({
        ...base,
        rid: `${e.id}:s`,
        event: 'State changed',
        icon: 'swap',
        description: `${stageName(stageAt)} → ${stageName(next)}`,
        kind: 'status',
        status: { from: stageName(stageAt), to: stageName(next) },
      });
    }

    // Anything else recorded (e.g. a workflow action without a stage move).
    if (!rows.some((r) => r.entry === e)) {
      const words = e.action.replace(/^[a-z]+\./, '').replace(/_/g, ' ');
      rows.push({
        ...base,
        rid: `${e.id}:o`,
        event: words.charAt(0).toUpperCase() + words.slice(1),
        icon: 'flow',
        description: remark ?? '',
        kind: 'other',
      });
    }
    current = next;
  }
  // Newest first; within one action the state change sits above the field updates.
  return rows.reverse();
}

const FILTERS: { id: 'all' | Kind; label: string }[] = [
  { id: 'all', label: 'All events' },
  { id: 'change', label: 'Fields updated' },
  { id: 'status', label: 'State changes' },
  { id: 'decision', label: 'Decisions' },
  { id: 'document', label: 'Files' },
  { id: 'kyc', label: 'KYC & verification' },
  { id: 'view', label: 'Views & exports' },
];

const dateTime = (iso: string) =>
  new Date(iso).toLocaleString('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

function dayLabel(iso: string) {
  const d = new Date(iso);
  const n = d.getDate();
  const suffix =
    n % 10 === 1 && n !== 11
      ? 'st'
      : n % 10 === 2 && n !== 12
        ? 'nd'
        : n % 10 === 3 && n !== 13
          ? 'rd'
          : 'th';
  return `${n}${suffix} ${d.toLocaleString('en-US', { month: 'short' })}, ${d.getFullYear()}`;
}

/** A field name that reads on its own (e.g. "Authorised signatory name", not just "Name"). */
const SECTION_PREFIX: Record<string, string> = {
  'Authorised signatory': 'Authorised signatory',
  'Vendor contact (SPOC)': 'SPOC',
};
function fieldName(c: TrailChange): string {
  const prefix = SECTION_PREFIX[c.section];
  if (!prefix || c.label.toLowerCase().startsWith(prefix.toLowerCase())) return c.label;
  return `${prefix} ${c.label.charAt(0).toLowerCase()}${c.label.slice(1)}`.replace(' pAN', ' PAN');
}

function Details({ row }: { row: Row }) {
  const e = row.entry;
  const d = e.detail;
  const remark = str(d.remark) ?? str(d.comment) ?? str(d.reason);
  const role = roleLabel(e.actorRole);
  const facts: string[] = [];
  if (str(d.tier)) facts.push(`Risk tier: ${String(d.tier)}`);
  if (Array.isArray(d.reopened) && d.reopened.length)
    facts.push(`Reopened for review: ${(d.reopened as string[]).map(stageName).join(', ')}`);
  if (typeof d.duplicateFlags === 'number' && d.duplicateFlags > 0)
    facts.push(`Possible duplicates flagged: ${d.duplicateFlags}`);
  if (typeof d.sizeBytes === 'number')
    facts.push(`Size: ${Math.max(1, Math.round(d.sizeBytes / 1024))} KB`);
  if (typeof d.version === 'number' && d.version > 1) facts.push(`Version ${d.version}`);
  if (str(d.onBehalfOf)) facts.push(`Raised on behalf of ${String(d.onBehalfOf)}`);

  const changes = row.changes ?? null;
  return (
    <div className="atd">
      <div className="atd-head">
        <span className={`atg-ico atg-ico--${row.kind}`} aria-hidden="true">
          <Icon name={row.icon} size={15} />
        </span>
        <div>
          <strong>{row.event}</strong>
          <div className="muted atd-time">{dateTime(e.at)}</div>
        </div>
        {e.outcome !== 'SUCCESS' && <span className="atd-bad">{e.outcome.toLowerCase()}</span>}
      </div>

      {/* What changed comes first: the status move, or each field's old and new value. */}
      {row.status && (
        <div className="atd-block">
          <div className="atd-title">Status change</div>
          <table className="atd-table">
            <thead>
              <tr>
                <th>Old status</th>
                <th>New status</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>{row.status.from}</td>
                <td className="atd-new">{row.status.to}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {changes && (
        <div className="atd-block">
          <div className="atd-title">
            {changes.length} field change{changes.length === 1 ? '' : 's'}
          </div>
          {changes.length === 0 ? (
            <p className="muted atd-small">No field values changed in this save.</p>
          ) : (
            <>
              {d.firstRecord === true && (
                <p className="muted atd-small">
                  First detailed record for this case: values are shown as they were entered.
                </p>
              )}
              <div className="atd-tablewrap">
                <table className="atd-table atd-table--fields">
                  <thead>
                    <tr>
                      <th>Field name</th>
                      <th>Old value</th>
                      <th>New value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {changes.map((c) => (
                      <tr key={c.key}>
                        <td>
                          <span className="atd-field">{fieldName(c)}</span>
                          <span className="atd-sec">{c.section}</span>
                        </td>
                        <td className="atd-old">
                          {c.from || <span className="atd-blank">—</span>}
                        </td>
                        <td className="atd-new">
                          {c.to || <span className="atd-blank">removed</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}

      {remark && (
        <div className="atd-block">
          <div className="atd-title">{str(d.comment) ? 'Comment' : 'Remark'}</div>
          <blockquote className="atd-note">{remark}</blockquote>
        </div>
      )}

      <div className="atd-block">
        <div className="atd-title">About this action</div>
        <dl className="atd-meta">
          <dt>Done by</dt>
          <dd>
            <span className="atg-avatar" aria-hidden="true">
              {e.actor ? initials(e.actor.name) : 'S'}
            </span>
            <span>
              <strong>{e.actor?.name ?? 'System'}</strong>
              {e.actor?.email && <span className="muted"> · {e.actor.email}</span>}
              {role && <span className="muted"> · {role}</span>}
            </span>
          </dd>
          <dt>Date &amp; time</dt>
          <dd>{dateTime(e.at)}</dd>
          <dt>Button clicked</dt>
          <dd>
            <span className="atd-chip">{row.button}</span>
          </dd>
          <dt>Stage</dt>
          <dd>{stageName(row.stage)}</dd>
          {e.file && (
            <>
              <dt>File</dt>
              <dd>
                {e.file.name} <span className="muted">· {docTypeLabel(e.file.docType)}</span>
              </dd>
            </>
          )}
          {(e.ip || e.userAgent) && (
            <>
              <dt>Device</dt>
              <dd className="atd-net">
                {e.ip && <>IP {e.ip}</>}
                {e.ip && e.userAgent && ' · '}
                {e.userAgent}
              </dd>
            </>
          )}
        </dl>
        {facts.length > 0 && <p className="muted atd-small">{facts.join(' · ')}</p>}
      </div>
    </div>
  );
}

export default function CaseAuditTrail({ caseId, active }: { caseId: string; active: boolean }) {
  const [entries, setEntries] = useState<TrailEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | Kind>('all');
  const [showFilter, setShowFilter] = useState(false);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [closed, setClosed] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    setError(null);
    try {
      setEntries(await apiFetch<TrailEntry[]>(`/cases/${caseId}/audit-trail`));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the audit trail.');
    }
  }, [caseId]);

  // Loaded when the tab is opened, and fresh each time it is opened again.
  useEffect(() => {
    if (active) void load();
  }, [active, load]);

  const allRows = useMemo(() => toRows([...(entries ?? [])].reverse()), [entries]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allRows.filter((r) => {
      if (filter !== 'all' && r.kind !== filter) return false;
      if (!q) return true;
      const e = r.entry;
      return [
        r.event,
        r.description,
        r.button,
        stageName(r.stage),
        e.actor?.name,
        e.actor?.email,
        e.file?.name,
        str(e.detail.remark),
        str(e.detail.comment),
        ...(r.changes ?? []).flatMap((c) => [c.label, c.from, c.to]),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [allRows, filter, query]);

  // Consecutive lines in the same stage form one group (newest first).
  const groups = useMemo(() => {
    const out: { key: string; stage: string; rows: Row[] }[] = [];
    for (const r of rows) {
      const last = out[out.length - 1];
      if (last && last.stage === r.stage) last.rows.push(r);
      else out.push({ key: `${r.stage}:${r.rid}`, stage: r.stage, rows: [r] });
    }
    return out;
  }, [rows]);

  const current = rows.find((r) => r.rid === selected) ?? rows[0] ?? null;
  const newestGroupKey = groups[0]?.key;

  return (
    <section className="cf-card atg-card">
      <div className="atg-layout">
        <div className="atg-main">
          <div className="atg-toolbar">
            <label className="atg-search">
              <Icon name="search" size={15} />
              <input
                type="search"
                placeholder="Search audit trail"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Search the audit trail"
              />
            </label>
            <div className="atg-tools">
              <button
                type="button"
                className={`atg-iconbtn${filter !== 'all' ? ' is-on' : ''}`}
                onClick={() => setShowFilter((v) => !v)}
                aria-expanded={showFilter}
                title="Filter events"
              >
                <Icon name="filter" size={16} />
              </button>
              <button
                type="button"
                className="atg-iconbtn"
                onClick={() => void load()}
                title="Refresh"
              >
                <Icon name="refresh" size={16} />
              </button>
            </div>
          </div>
          {showFilter && (
            <div className="atg-filters" role="group" aria-label="Filter events">
              {FILTERS.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={`atg-fchip${filter === f.id ? ' is-on' : ''}`}
                  onClick={() => setFilter(f.id)}
                >
                  {f.label}
                </button>
              ))}
            </div>
          )}

          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}

          <div className="atg-grid" role="table" aria-label="Audit trail">
            <div className="atg-row atg-row--head" role="row">
              <span role="columnheader">Event date</span>
              <span role="columnheader">User</span>
              <span role="columnheader">Event</span>
              <span role="columnheader">Description</span>
              <span aria-hidden="true" />
            </div>
            {!entries && !error && <p className="muted atg-empty">Loading the audit trail…</p>}
            {entries && rows.length === 0 && (
              <p className="muted atg-empty">
                {allRows.length === 0
                  ? 'Nothing recorded yet.'
                  : 'No events match the search or filter.'}
              </p>
            )}
            {groups.map((g) => {
              const isClosed = closed.has(g.key);
              const newest = g.rows[0]!.entry.at;
              const oldest = g.rows[g.rows.length - 1]!.entry.at;
              const range =
                g.key === newestGroupKey
                  ? `${dayLabel(oldest)} - Present`
                  : dayLabel(oldest) === dayLabel(newest)
                    ? dayLabel(newest)
                    : `${dayLabel(oldest)} - ${dayLabel(newest)}`;
              return (
                <div key={g.key} role="rowgroup">
                  <button
                    type="button"
                    className="atg-group"
                    aria-expanded={!isClosed}
                    onClick={() =>
                      setClosed((s) => {
                        const n = new Set(s);
                        if (n.has(g.key)) n.delete(g.key);
                        else n.add(g.key);
                        return n;
                      })
                    }
                  >
                    <span className={`atg-caret${isClosed ? ' is-closed' : ''}`} aria-hidden="true">
                      <Icon name="chevron" size={14} />
                    </span>
                    <strong>{stageName(g.stage)}</strong>
                    <span className="atg-range">{range}</span>
                  </button>
                  {!isClosed &&
                    g.rows.map((r) => (
                      <button
                        key={r.rid}
                        type="button"
                        role="row"
                        className={`atg-row${current?.rid === r.rid ? ' is-sel' : ''}`}
                        onClick={() => setSelected(r.rid)}
                        aria-pressed={current?.rid === r.rid}
                      >
                        <span role="cell" className="atg-date">
                          {dateTime(r.entry.at)}
                        </span>
                        <span role="cell" className="atg-user">
                          {r.entry.actor?.name ?? 'System'}
                        </span>
                        <span role="cell" className="atg-event">
                          <span className={`atg-ico atg-ico--${r.kind}`} aria-hidden="true">
                            <Icon name={r.icon} size={14} />
                          </span>
                          {r.event}
                        </span>
                        <span role="cell" className="atg-desc" title={r.description}>
                          {r.description}
                        </span>
                        <span className="atg-go" aria-hidden="true">
                          <Icon name="chevron" size={14} />
                        </span>
                      </button>
                    ))}
                </div>
              );
            })}
          </div>
        </div>

        {/* The panel runs the full height of the list; its content stays in view on scroll. */}
        <aside className="atg-side" aria-label="Action details">
          <div className="atg-side__inner">
            <h3>Action details</h3>
            {current ? (
              <Details row={current} />
            ) : (
              <p className="muted">Select an event to see its details.</p>
            )}
          </div>
        </aside>
      </div>
    </section>
  );
}
