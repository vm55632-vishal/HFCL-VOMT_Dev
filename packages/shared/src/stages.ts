/**
 * Review model (layered over the sequential workflow engine). When a proposer submits a case it
 * fans out to independent reviewers — FCU and Legal always, plus InfoSec when the IT/PII
 * questionnaire flagged it — who each act on their own per-stage record in parallel.
 *
 * Then the case runs through sequential steps, one after another: the optional approval levels
 * (L1 -> L2 -> L3; each vendor category chooses which it needs, none by default, and a case keeps
 * the levels it was submitted with), then Operation, then the SAP confirmation gate, where the SAP
 * role confirms the vendor into SAP/ERP (the final stage). While a sequential step is current,
 * `case.stage` holds its key. A foreign vendor skips FCU and Operation.
 */

/** Every reviewer stage with its own table + owning role (parallel ones and Operation). */
export const REVIEW_STAGES = ['infosec', 'fcu', 'operation', 'legal'] as const;
export type ReviewStage = (typeof REVIEW_STAGES)[number];

/** The review stages that run in parallel when a case is submitted. */
export const PARALLEL_STAGES = [
  'infosec',
  'fcu',
  'legal',
] as const satisfies readonly ReviewStage[];

/** Operation runs on its own after the parallel reviews and approval levels, just before SAP. */
export const OPERATION_STAGE = 'operation' as const;

/** Sequential approval levels, in the order they run. Each has its own table + owning role. */
export const APPROVAL_LEVELS = ['l1', 'l2', 'l3'] as const;
export type ApprovalLevel = (typeof APPROVAL_LEVELS)[number];

export function isApprovalLevel(v: unknown): v is ApprovalLevel {
  return typeof v === 'string' && (APPROVAL_LEVELS as readonly string[]).includes(v);
}

/** Clean a configured list of levels: known levels only, no repeats, in L1 -> L2 -> L3 order. */
export function normaliseApprovalLevels(
  levels: readonly unknown[] | null | undefined,
): ApprovalLevel[] {
  const set = new Set((levels ?? []).filter(isApprovalLevel));
  return APPROVAL_LEVELS.filter((l) => set.has(l));
}

/** A step that runs on its own, one after another: an approval level, or Operation. */
export type SequentialStage = ApprovalLevel | typeof OPERATION_STAGE;

export function isSequentialStage(v: unknown): v is SequentialStage {
  return isApprovalLevel(v) || v === OPERATION_STAGE;
}

/**
 * The sequential steps a case runs after its parallel reviews, in order: the approval levels it
 * uses, then Operation (skipped for a foreign vendor). SAP confirmation follows the last one.
 */
export function stageSequence(
  levels: readonly ApprovalLevel[],
  foreign = false,
): SequentialStage[] {
  return [...normaliseApprovalLevels(levels), ...(foreign ? [] : [OPERATION_STAGE])];
}

/**
 * Where a case goes once the step it is on is approved: the next step in its sequence, or SAP
 * confirmation. `after` is the step just approved (omit it when the parallel reviews just finished).
 */
export function nextAfterApproval(
  sequence: readonly SequentialStage[],
  after?: SequentialStage,
): SequentialStage | typeof SAP_STAGE {
  const from = after ? sequence.indexOf(after) + 1 : 0;
  return sequence[from] ?? SAP_STAGE;
}

/** The final confirmation stage key. */
export const SAP_STAGE = 'sap';

/** High-level case phases held on `case.stage`. */
export const CASE_PHASES = [
  'draft',
  'review',
  'l1',
  'l2',
  'l3',
  'operation',
  'sap',
  'approved',
  'rejected',
] as const;
export type CasePhase = (typeof CASE_PHASES)[number];

/** Per-stage review record status. */
export const STAGE_STATUSES = ['pending', 'approved', 'rejected', 'sent_back'] as const;
export type StageStatus = (typeof STAGE_STATUSES)[number];

/** The role that owns each review stage / approval level (role key === stage key here). */
export const STAGE_ROLE: Record<ReviewStage | ApprovalLevel, string> = {
  infosec: 'infosec',
  fcu: 'fcu',
  operation: 'operation',
  legal: 'legal',
  l1: 'l1',
  l2: 'l2',
  l3: 'l3',
};

/** Human labels for stages/phases shown in the UI. */
export const STAGE_LABELS: Record<string, string> = {
  draft: 'Draft',
  review: 'In review',
  infosec: 'InfoSec',
  fcu: 'FCU',
  operation: 'Operation',
  legal: 'Legal',
  l1: 'L1 approval',
  l2: 'L2 approval',
  l3: 'L3 approval',
  sap: 'SAP confirmation',
  approved: 'Approved',
  rejected: 'Rejected',
};

/** Review stages a foreign vendor does not go through: FCU due diligence and Operations. */
export const FOREIGN_SKIPPED_STAGES: readonly ReviewStage[] = ['fcu', 'operation'];

/**
 * The parallel review stages that are active for a case: FCU and Legal, plus InfoSec if flagged.
 * A foreign vendor skips FCU, so it is reviewed by Legal (and InfoSec) only. Operation is not
 * parallel: it comes later (see {@link stageSequence}).
 */
export function activeReviewStages(infosecRequired: boolean, foreign = false): ReviewStage[] {
  return PARALLEL_STAGES.filter(
    (s) => (s !== 'infosec' || infosecRequired) && !(foreign && FOREIGN_SKIPPED_STAGES.includes(s)),
  );
}
