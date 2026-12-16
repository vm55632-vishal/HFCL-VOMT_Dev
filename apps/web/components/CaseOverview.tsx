'use client';

// The case page's frame: the vendor banner, the progress steps, and the side column (what the
// proposer has to do, the latest activity, and key facts).

import type { ReactNode } from 'react';
import Link from 'next/link';
import { useBranding } from './BrandingProvider';
import type { StageRow } from './ParallelReview';
import { Icon } from './icons';

export function caseDate(iso?: string | null, withTime = true): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  });
}

const STEP_NAMES: Record<string, string> = {
  evaluation: 'Evaluation Card',
  scm: 'SCM Approval',
  infosec: 'InfoSec',
  fcu: 'FCU',
  legal: 'Legal',
  operation: 'Operation',
  sap: 'SAP Confirmation',
  review: 'Reviews',
  draft: 'Draft',
  approved: 'Approved',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
};
export const stepName = (s: string) =>
  STEP_NAMES[s] ?? s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, ' ');

/* ------------------------------------------------------------------ banner */

export function caseStatus(c: { stage: string; onHold: boolean; sentBack: boolean }): {
  text: string;
  tone: 'ok' | 'warn' | 'danger' | 'muted';
} {
  if (c.stage === 'approved') return { text: 'Approved', tone: 'ok' };
  if (c.stage === 'rejected') return { text: 'Rejected', tone: 'danger' };
  if (c.stage === 'cancelled') return { text: 'Cancelled', tone: 'muted' };
  if (c.onHold) return { text: 'On Hold', tone: 'warn' };
  if (c.sentBack) return { text: 'Changes Requested', tone: 'warn' };
  if (c.stage === 'draft') return { text: 'Draft', tone: 'muted' };
  return { text: 'In Progress', tone: 'ok' };
}

export function CaseHero({
  name,
  caseRef,
  status,
  vendorCode,
  createdAt,
  proposer,
  vendorType,
  actions,
}: {
  name: string;
  caseRef: string;
  status: ReturnType<typeof caseStatus>;
  vendorCode?: string | null;
  createdAt?: string | null;
  proposer?: string | null;
  vendorType?: string | null;
  actions?: ReactNode;
}) {
  return (
    <header className="chero">
      <Skyline />
      <Link href="/cases" className="chero__back">
        <Icon name="arrow" size={18} />
        Back to My Cases
      </Link>
      <div className="chero__main">
        <span className="chero__icon" aria-hidden="true">
          <svg viewBox="0 0 48 48" width="48" height="48" fill="currentColor">
            <path d="M9 14 25 6v34H9V14Zm5 5v4h3v-4h-3Zm6 0v4h3v-4h-3Zm-6 8v4h3v-4h-3Zm6 0v4h3v-4h-3Z" />
            <path
              opacity=".72"
              d="M27 17h12v23H27V17Zm3 5v3h2v-3h-2Zm4 0v3h2v-3h-2Zm-4 7v3h2v-3h-2Zm4 0v3h2v-3h-2Z"
            />
            <path d="M5 40h38v2.5H5z" />
          </svg>
        </span>
        <div className="chero__text">
          <div className="chero__title">
            <h1>{name}</h1>
            <span className={`chero__status chero__status--${status.tone}`}>{status.text}</span>
          </div>
          <p className="chero__ref">
            <span className="chero__id">{caseRef}</span>
            <span>Vendor Onboarding</span>
            {vendorCode && <span>Vendor code {vendorCode}</span>}
          </p>
          <ul className="chero__facts">
            {createdAt && (
              <li>
                <Icon name="calendar" size={16} />
                Created on: {caseDate(createdAt, false)}
              </li>
            )}
            {proposer && (
              <li>
                <Icon name="user" size={16} />
                Proposer: <strong>{proposer}</strong>
              </li>
            )}
            {vendorType && (
              <li>
                <Icon name="tag" size={16} />
                Vendor Type: <strong>{vendorType}</strong>
              </li>
            )}
          </ul>
        </div>
        {actions && <div className="chero__actions">{actions}</div>}
      </div>
    </header>
  );
}

/** A quiet city skyline in the brand's colours (decoration only). */
function Skyline() {
  const windows = (x: number, y: number, w: number, h: number) => (
    <g fill="var(--brand-tint)" opacity=".85">
      <rect x={x} y={y} width={w} height={h} rx="1" />
      <rect x={x + w + 4} y={y} width={w} height={h} rx="1" />
      <rect x={x} y={y + h + 5} width={w} height={h} rx="1" />
      <rect x={x + w + 4} y={y + h + 5} width={w} height={h} rx="1" />
    </g>
  );
  return (
    <svg
      className="chero__art"
      viewBox="0 0 560 170"
      preserveAspectRatio="xMaxYMax meet"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="cheroTower" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--brand-primary)" stopOpacity=".62" />
          <stop offset="1" stopColor="var(--brand-sidebar-active)" stopOpacity=".5" />
        </linearGradient>
        <linearGradient id="cheroHill" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="var(--brand-sidebar-active)" stopOpacity="0" />
          <stop offset=".55" stopColor="var(--brand-sidebar-active)" stopOpacity=".42" />
          <stop offset="1" stopColor="var(--brand-primary)" stopOpacity=".28" />
        </linearGradient>
      </defs>
      <path
        d="M40 170C150 120 190 60 270 78s90-60 170-50 80 30 120 14v128Z"
        fill="var(--brand-primary)"
        opacity=".05"
      />
      <g fill="var(--brand-primary)" opacity=".14">
        <path d="M268 100h16v50h-16zM388 66h20v84h-20zM462 78l9-22 9 22v72h-18zM500 96h15v54h-15z" />
      </g>
      <g fill="url(#cheroTower)">
        <path d="M232 104l32-12v62h-32zM306 52l66-24v128h-66zM416 66l34 13v76h-34zM484 108h22v44h-22z" />
      </g>
      {windows(239, 108, 7, 10)}
      {windows(318, 62, 19, 25)}
      {windows(423, 86, 8, 14)}
      <path d="M130 170c110-28 220-34 300-24 60 7 100 14 130 12v12Z" fill="url(#cheroHill)" />
      <path d="M522 34l7-8 7 8-7 6Z" fill="var(--brand-primary)" opacity=".35" />
    </svg>
  );
}

/* ------------------------------------------------------------------- steps */

type StepState = 'done' | 'current' | 'todo' | 'stopped';

export function CaseSteps({
  stage,
  stages,
  reviewStages,
  sequence,
  gates = [],
}: {
  stage: string;
  stages: Record<string, StageRow | null>;
  reviewStages: string[];
  /** The steps after the reviews, in order (Operation). */
  sequence: string[];
  /** A collection agency: the gates it passes before the reviews (Evaluation Card, then SCM). */
  gates?: string[];
}) {
  const approved = (s: string) => stages[s]?.status === 'approved';
  const atGate = gates.find((g) => !approved(g));
  const reviewsDone = reviewStages.length > 0 && reviewStages.every(approved);
  const ended = stage === 'rejected' || stage === 'cancelled';
  const steps: { key: string; label: string; done: boolean; current: boolean }[] = [
    { key: 'vendor', label: 'Vendor Details', done: stage !== 'draft', current: stage === 'draft' },
    {
      key: 'signatory',
      label: 'Authorized Signatory',
      done: stage !== 'draft',
      current: false,
    },
    ...gates.map((g) => ({
      key: g,
      label: stepName(g),
      done: stage === 'approved' || approved(g),
      current: stage === g || (stage === 'review' && atGate === g),
    })),
    {
      key: 'review',
      label: 'Reviews',
      done: stage === 'approved' || reviewsDone,
      current: stage === 'review' && !atGate,
    },
    ...sequence.map((s) => ({
      key: s,
      label: stepName(s),
      done: stage === 'approved' || approved(s),
      current: stage === s,
    })),
    { key: 'sap', label: 'SAP Confirmation', done: stage === 'approved', current: stage === 'sap' },
  ];
  // A closed case stopped at its first unfinished step.
  const stoppedAt = ended ? steps.findIndex((s) => !s.done) : -1;
  return (
    <ol className="csteps" aria-label="Case progress">
      {steps.map((s, i) => {
        const state: StepState =
          i === stoppedAt ? 'stopped' : s.current ? 'current' : s.done ? 'done' : 'todo';
        const text =
          state === 'done'
            ? 'Completed'
            : state === 'current'
              ? 'In Progress'
              : state === 'stopped'
                ? stepName(stage)
                : ended
                  ? 'Not started'
                  : 'Pending';
        return (
          <li
            key={s.key}
            className={`csteps__item is-${state}`}
            aria-current={state === 'current' ? 'step' : undefined}
          >
            <span className="csteps__dot" aria-hidden="true">
              {state === 'done' ? (
                <Icon name="tick" size={16} />
              ) : state === 'stopped' ? (
                <Icon name="close" size={15} />
              ) : (
                i + 1
              )}
            </span>
            <span className="csteps__label">{s.label}</span>
            <span className="csteps__state">{text}</span>
          </li>
        );
      })}
    </ol>
  );
}

/* ------------------------------------------------------------- side column */

export interface CaseTask {
  text: string;
  button: string;
  icon: string;
  onClick: () => void;
}

interface TimelineActivity {
  at: string;
  action: string;
  actorName?: string | null;
}

const EVENT_TEXT: Record<string, string> = {
  draft_created: 'Draft Started',
  created: 'Case Created',
  submitted_for_review: 'Sent for Review',
  resubmitted: 'Case Resubmitted',
  draft_agreement_submitted: 'Draft Agreement Sent to Legal',
  legal_correction: 'Legal Asked for a Correction',
  reopened: 'Case Reopened',
  reopen: 'Case Reopened',
  hold: 'Put on Hold',
  resume: 'Case Resumed',
  cancel: 'Case Cancelled',
  cancelled: 'Case Cancelled',
  sap_approve: 'Confirmed in SAP',
  sap_reject: 'Rejected at SAP Confirmation',
};
function eventText(action: string): string {
  if (EVENT_TEXT[action]) return EVENT_TEXT[action];
  const m = /^(.+)_(approve|reject|sendback)$/.exec(action);
  if (m) {
    const verb = { approve: 'Approved', reject: 'Rejected', sendback: 'Sent Back' }[m[2] as string];
    return /^l\d$/.test(m[1]!) ? `${m[1]!.toUpperCase()} ${verb}` : `${stepName(m[1]!)} ${verb}`;
  }
  return action.replace(/_/g, ' ').replace(/\b[a-z]/g, (x) => x.toUpperCase());
}

const MAX_EVENTS = 5;

export function CaseAside({
  task,
  activity,
  stages,
  stage,
  openStages,
  dueAt,
  onViewAll,
}: {
  task?: CaseTask | null;
  activity: TimelineActivity[];
  stages: Record<string, StageRow | null>;
  stage: string;
  /** The stages the case is waiting on now. */
  openStages: string[];
  dueAt?: string | null;
  onViewAll: () => void;
}) {
  const { brand } = useBranding();
  const support = brand.supportUrl;
  const supportHref = support && !/^https?:/i.test(support) ? `mailto:${support}` : support;

  // "Created" and "sent for review" are recorded together on a direct submission: show one.
  const past = activity
    .filter(
      (a) =>
        a.action !== 'submitted_for_review' ||
        !activity.some((b) => b.action === 'created' && b.at.slice(0, 16) === a.at.slice(0, 16)),
    )
    .map((a) => ({ at: a.at, text: eventText(a.action), by: a.actorName, open: false }));
  const open = openStages.map((s) => {
    const row = stages[s];
    const text =
      row?.status === 'awaiting_draft'
        ? row.decision === 'correction'
          ? 'Awaiting Corrected Draft'
          : 'Awaiting Draft Agreement'
        : row?.status === 'sent_back'
          ? `Awaiting Changes for ${stepName(s)}`
          : s === 'sap' || s === 'operation' || s === 'evaluation' || s === 'scm' || /^l\d$/.test(s)
            ? `Awaiting ${stepName(s)}`
            : `${stepName(s)} Review in Progress`;
    return { at: row?.enteredAt ?? '', text, by: null, open: true };
  });
  const events = [...past.slice(-Math.max(1, MAX_EVENTS - open.length)), ...open];

  return (
    <aside className="caside" aria-label="Case summary">
      {task && (
        <section className="caside__card caside__task">
          <h2>
            <Icon name="bolt" size={22} />
            Action Required
          </h2>
          <p>{task.text}</p>
          <button type="button" className="btn" onClick={task.onClick}>
            <Icon name={task.icon} size={18} />
            {task.button}
          </button>
        </section>
      )}

      <section className="caside__card">
        <div className="caside__head">
          <h2>
            <Icon name="clock" size={20} />
            Activity Timeline
          </h2>
          <button type="button" className="caside__all" onClick={onViewAll}>
            View All <Icon name="arrow" size={14} />
          </button>
        </div>
        {events.length === 0 ? (
          <p className="muted">Nothing has happened on this case yet.</p>
        ) : (
          <ol className="ctl">
            {events.map((e, i) => (
              <li key={`${e.text}-${i}`} className={e.open ? 'is-open' : undefined}>
                <span className="ctl__dot" aria-hidden="true">
                  <Icon name={e.open ? 'clock' : 'tick'} size={e.open ? 20 : 13} />
                </span>
                <strong>{e.text}</strong>
                {e.at && (
                  <small>
                    {e.open && 'Since '}
                    {caseDate(e.at)}
                  </small>
                )}
                {e.by && <small>by {e.by}</small>}
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="caside__card caside__info">
        <h2>
          <Icon name="info" size={20} />
          Quick Info
        </h2>
        <dl>
          <dt>Current Stage</dt>
          <dd>{stepName(stage)}</dd>
          {openStages.length > 0 && (
            <>
              <dt>Waiting On</dt>
              <dd>
                {openStages
                  .map((s) =>
                    ['awaiting_draft', 'sent_back'].includes(stages[s]?.status ?? '')
                      ? 'Proposer'
                      : stepName(s),
                  )
                  .filter((v, i, all) => all.indexOf(v) === i)
                  .join(', ')}
              </dd>
            </>
          )}
          {dueAt && (
            <>
              <dt>Due By</dt>
              <dd>{caseDate(dueAt, false)}</dd>
            </>
          )}
          {support && supportHref && (
            <>
              <dt>Support</dt>
              <dd>
                <a href={supportHref} target="_blank" rel="noopener noreferrer">
                  {support.replace(/^https?:\/\//, '')}
                </a>
              </dd>
            </>
          )}
        </dl>
      </section>
    </aside>
  );
}
