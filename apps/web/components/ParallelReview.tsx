'use client';

import { Fragment, useState, type CSSProperties, type ReactNode } from 'react';
import { Icon } from './icons';

export interface StageRow {
  status: string;
  decision: string | null;
  remark: string | null;
  actionedById: string | null;
  actionedByName?: string | null;
  enteredAt: string | null;
  completedAt: string | null;
  data?: { agreement?: string } | null;
}

const LABELS: Record<string, string> = {
  evaluation: 'Evaluation Card',
  scm: 'SCM Approval',
  infosec: 'InfoSec',
  fcu: 'FCU',
  operation: 'Operation',
  legal: 'Legal',
};
const stepLabel = (s: string) => LABELS[s] ?? s;

function tone(status: string): 'ok' | 'pending' | 'danger' | 'warn' {
  if (status === 'approved') return 'ok';
  if (status === 'rejected') return 'danger';
  if (status === 'sent_back' || status === 'awaiting_draft') return 'warn';
  return 'pending';
}
function statusLabel(status: string): string {
  return status === 'approved'
    ? 'Approved'
    : status === 'rejected'
      ? 'Rejected'
      : status === 'sent_back'
        ? 'Sent back'
        : status === 'awaiting_draft'
          ? 'Awaiting draft'
          : 'In review';
}
function fmt(dt: string | null | undefined): string | null {
  if (!dt) return null;
  const d = new Date(dt);
  if (isNaN(d.getTime())) return null;
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
const STAGE_ICONS: Record<string, string> = {
  evaluation: 'list',
  scm: 'comment',
  infosec: 'lock',
  fcu: 'shield',
  legal: 'scales',
  operation: 'gear',
};
/** "FCU", "FCU & Legal", "InfoSec, FCU & Legal". */
const joinNames = (names: string[]) =>
  names.length > 1 ? `${names.slice(0, -1).join(', ')} & ${names.at(-1)}` : (names[0] ?? '');

/** One line on where a review stands. */
function reviewText(stage: string, row: StageRow | null | undefined): string {
  const team = stepLabel(stage);
  switch (row?.status) {
    case 'approved':
      return row.actionedByName ? `Approved by ${row.actionedByName}` : `Approved by ${team}`;
    case 'rejected':
      return row.actionedByName ? `Rejected by ${row.actionedByName}` : `Rejected by ${team}`;
    case 'sent_back':
      return 'Returned to the proposer for changes';
    case 'awaiting_draft':
      return row.decision === 'correction'
        ? 'A corrected draft agreement is required'
        : 'Draft agreement is required';
    default:
      if (stage === 'scm') return 'Awaiting the SCM approver';
      return `Review is in progress by ${team} team`;
  }
}

export default function ParallelReview({
  stages,
  reviewStages,
  caseStage,
  onConfirmSap,
  canConfirmSap = false,
  sequentialStages = [],
  gates = [],
}: {
  stages: Record<string, StageRow | null>;
  reviewStages: string[];
  caseStage: string;
  /** The steps the case runs one after another after its reviews (Operation). */
  sequentialStages?: string[];
  onConfirmSap?: () => void;
  canConfirmSap?: boolean;
  /** A collection agency passes these first (Evaluation Card, then SCM); then the reviews open. */
  gates?: string[];
}) {
  const active = reviewStages.filter((s) => LABELS[s] && !gates.includes(s));
  const atGate = gates.find((g) => stages[g]?.status !== 'approved');
  const closed = ['rejected', 'cancelled'].includes(caseStage);
  const done = active.filter((s) => stages[s]?.status === 'approved').length;
  const total = active.length;
  const allDone = total > 0 && done === total;
  const anyRejected = [...gates, ...active, ...sequentialStages].some(
    (s) => stages[s]?.status === 'rejected',
  );

  const sapStatus =
    caseStage === 'approved'
      ? 'confirmed'
      : caseStage === 'rejected' && !anyRejected
        ? 'rejected'
        : caseStage === 'cancelled'
          ? 'cancelled'
          : caseStage === 'sap'
            ? 'ready'
            : 'waiting';
  const sapBadge =
    sapStatus === 'confirmed'
      ? { box: 'ok', pill: 'ok', text: 'Confirmed' }
      : sapStatus === 'rejected'
        ? { box: 'danger', pill: 'danger', text: 'Rejected' }
        : sapStatus === 'cancelled'
          ? { box: 'muted', pill: 'draft', text: 'Cancelled' }
          : sapStatus === 'ready'
            ? { box: 'amber', pill: 'warn', text: 'Ready to Confirm' }
            : { box: 'muted', pill: 'draft', text: 'Waiting' };
  const sapText =
    sapStatus === 'confirmed'
      ? 'The vendor has been confirmed in SAP and activated.'
      : sapStatus === 'rejected'
        ? 'The case was rejected at SAP confirmation.'
        : sapStatus === 'cancelled'
          ? 'This case was cancelled, so no further reviews or confirmation are needed.'
          : sapStatus === 'ready'
            ? sequentialStages.length
              ? 'All reviews and steps are completed. Confirm with SAP to proceed further.'
              : 'All parallel reviews are completed. Confirm with SAP to proceed further.'
            : anyRejected
              ? 'A review was rejected — SAP confirmation will not proceed.'
              : `Will be unlocked after ${
                  sequentialStages.length ? stepLabel(sequentialStages.at(-1)!) : 'every review'
                } is completed`;

  const names = active.map((s) => LABELS[s] ?? s);
  return (
    <section className="rwf">
      <div className="rwf__head">
        <span className="rwf__headicon" aria-hidden="true">
          <Icon name="layers" size={22} />
        </span>
        <div>
          <h2>Review Workflow</h2>
          <p>Track the progress of your vendor onboarding case</p>
        </div>
        <span className={`rwf__count${allDone ? ' is-done' : ''}`}>
          {done} of {total} reviews completed
        </span>
      </div>

      {/* More than five cards don't fit in one row: the later steps get a row of their own. */}
      <div
        className={`rwf__flow${
          total + sequentialStages.length + gates.length > 4 ? ' rwf__flow--rows' : ''
        }`}
      >
        {gates.map((g, i) => (
          <Fragment key={g}>
            <div className="rwf__next rwf__first">
              <ReviewCard
                stage={g}
                row={stages[g]}
                waitingFor={
                  gates.indexOf(atGate ?? '') < i && atGate
                    ? closed
                      ? 'closed'
                      : LABELS[gates[i - 1]!]
                    : undefined
                }
              />
            </div>
            <span className="rwf__arrow" aria-hidden="true">
              <Icon name="arrow" size={20} />
            </span>
          </Fragment>
        ))}
        <div
          className={`rwf__parallel${total > 1 ? ' rwf__parallel--many' : ''}`}
          style={{ '--n': Math.max(1, total) } as CSSProperties}
        >
          {active.map((s) => (
            <ReviewCard
              key={s}
              stage={s}
              row={stages[s]}
              waitingFor={atGate && (closed ? 'closed' : (LABELS[gates.at(-1)!] ?? ''))}
            />
          ))}
        </div>

        {sequentialStages.map((l, i) => {
          const row = stages[l];
          const raw = row?.status ?? 'waiting';
          // A step is "current" only while the case is on it; the later ones just wait.
          const st = raw === 'pending' && caseStage !== l ? 'waiting' : raw;
          const before = i === 0 ? joinNames(names) : stepLabel(sequentialStages[i - 1]!);
          const when = st === 'waiting' ? null : fmt(row?.completedAt ?? row?.enteredAt);
          const t = st === 'waiting' ? 'waiting' : tone(st);
          return (
            <Step key={l}>
              <div className={`rwf__card rwf__card--${t}`}>
                <div className="rwf__cardhead">
                  <span className="rwf__icon" aria-hidden="true">
                    <Icon name={STAGE_ICONS[l] ?? 'check'} size={22} />
                  </span>
                  <div>
                    <h3>{stepLabel(l)}</h3>
                    <span className={`pill pill--${t === 'pending' ? 'draft' : t}`}>
                      {st === 'waiting' ? 'Waiting' : statusLabel(st)}
                    </span>
                  </div>
                </div>
                <p className="rwf__text">
                  {st === 'waiting'
                    ? anyRejected || ['rejected', 'cancelled'].includes(caseStage)
                      ? 'Not started'
                      : `Will start after ${before}${i === 0 ? ' review' : ''}`
                    : st === 'pending'
                      ? `With the ${stepLabel(l)} team`
                      : reviewText(l, row)}
                </p>
                {when && (
                  <p className="rwf__when">
                    <Icon name="clock" size={15} />
                    {row?.completedAt ? when : `Since: ${when}`}
                  </p>
                )}
              </div>
            </Step>
          );
        })}

        <Step>
          <div
            className={`rwf__card rwf__card--${sapBadge.box === 'muted' ? 'waiting' : sapBadge.box}`}
          >
            <div className="rwf__cardhead">
              <span className="rwf__icon rwf__sap" aria-hidden="true">
                SAP
              </span>
              <div>
                <h3>SAP Confirmation</h3>
                <span className={`pill pill--${sapBadge.pill}`}>{sapBadge.text}</span>
              </div>
            </div>
            <p className="rwf__text">{sapText}</p>
            {canConfirmSap && sapStatus === 'ready' && onConfirmSap && (
              <button className="btn btn--sm" onClick={onConfirmSap}>
                Confirm SAP <Icon name="arrow" size={16} />
              </button>
            )}
          </div>
        </Step>
      </div>
    </section>
  );
}

/** An arrow, then the next step. */
function Step({ children }: { children: ReactNode }) {
  return (
    <>
      <span className="rwf__arrow" aria-hidden="true">
        <Icon name="arrow" size={20} />
      </span>
      <div className="rwf__next">{children}</div>
    </>
  );
}

/** One parallel review; the arrow button opens who, when and any comment. */
function ReviewCard({
  stage,
  row,
  waitingFor,
}: {
  stage: string;
  row: StageRow | null | undefined;
  /** Not open yet: the step it waits for, or `closed` when the case ended before it. */
  waitingFor?: string;
}) {
  // SCM's feedback is meant to be read, so its card starts open once there is some.
  const [open, setOpen] = useState(stage === 'scm' && !!row?.remark);
  const waiting = waitingFor !== undefined;
  const st = row?.status ?? 'pending';
  const t = waiting ? 'waiting' : tone(st);
  const since = fmt(row?.enteredAt);
  const completed = fmt(row?.completedAt);
  const label = LABELS[stage] ?? stage;
  return (
    <div className={`rwf__card rwf__card--${t}`}>
      <div className="rwf__cardhead">
        <span className={`rwf__icon rwf__icon--${stage}`} aria-hidden="true">
          <Icon name={STAGE_ICONS[stage] ?? 'check'} size={22} />
        </span>
        <div>
          <h3>{label}</h3>
          <span className={`pill pill--${t === 'pending' || t === 'waiting' ? 'draft' : t}`}>
            {waiting
              ? 'Waiting'
              : st === 'awaiting_draft' && row?.decision === 'correction'
                ? 'Correction requested'
                : statusLabel(st)}
          </span>
        </div>
        <button
          type="button"
          className="rwf__more"
          aria-expanded={open}
          aria-label={`${label} review details`}
          onClick={() => setOpen((o) => !o)}
        >
          <Icon name="chevron" size={17} />
        </button>
      </div>
      <p className="rwf__text">
        {waitingFor === 'closed'
          ? 'Not started'
          : waiting
            ? `Will start after ${waitingFor}`
            : reviewText(stage, row)}
      </p>
      {open && (
        <dl className="rwf__detail">
          <dt>Reviewer</dt>
          <dd>{row?.actionedByName ?? 'Not picked up yet'}</dd>
          <dt>Started</dt>
          <dd>{since ?? 'Not started'}</dd>
          <dt>Completed</dt>
          <dd>{completed ?? 'Not yet'}</dd>
          {row?.remark && (
            <>
              <dt>Comment</dt>
              <dd>{row.remark}</dd>
            </>
          )}
        </dl>
      )}
      {!open && (completed || since) && (
        <p className="rwf__when">
          <Icon name="clock" size={15} />
          {completed ?? `Since: ${since}`}
        </p>
      )}
    </div>
  );
}
