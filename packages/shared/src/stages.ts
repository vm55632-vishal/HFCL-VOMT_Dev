/**
 * Review model (layered over the sequential workflow engine). When a proposer submits a case it
 * fans out to independent reviewers — FCU and Legal always, plus InfoSec when the IT/PII
 * questionnaire flagged it — who each act on their own per-stage record in parallel.
 *
 * Then the case runs through sequential steps, one after another: Operation, then the SAP
 * confirmation gate, where the SAP role confirms the vendor into SAP/ERP (the final stage). While a
 * sequential step is current, `case.stage` holds its key. A foreign vendor skips FCU and Operation.
 */

import { categoryHasAgencyDetails } from './agency';

/**
 * Evaluation Card: a gate before the parallel reviews, for collection agencies (Vendor Collection).
 * On submit the case goes only to the Evaluation Card approver (`case.stage = 'evaluation'`), who
 * approves it (it then goes to SCM, see SCM_STAGE) or sends it back to the proposer with a remark; a
 * resubmitted case returns to Evaluation Card. It cannot reject.
 */
export const EVALUATION_STAGE = 'evaluation' as const;
export type EvaluationStage = typeof EVALUATION_STAGE;
export const categoryHasEvaluation = (categoryKey?: string | null): boolean =>
  categoryHasAgencyDetails(categoryKey);

/**
 * SCM Approval and Feedback: the second gate for collection agencies, opened when Evaluation Card
 * approves (`case.stage = 'scm'`). The SCM approver reads the request and approves it (the parallel
 * reviews then open) or rejects it (the case closes). A remark is required for both.
 */
export const SCM_STAGE = 'scm' as const;

/** The gates a collection agency case passes one after another before its parallel reviews. */
export const GATE_STAGES = [EVALUATION_STAGE, SCM_STAGE] as const;
export type GateStage = (typeof GATE_STAGES)[number];
export function isGateStage(v: unknown): v is GateStage {
  return typeof v === 'string' && (GATE_STAGES as readonly string[]).includes(v);
}

/** Every reviewer stage with its own table + owning role (parallel ones and Operation). */
export const REVIEW_STAGES = ['infosec', 'fcu', 'operation', 'legal'] as const;
export type ReviewStage = (typeof REVIEW_STAGES)[number];

/** The review stages that run in parallel when a case is submitted. */
export const PARALLEL_STAGES = [
  'infosec',
  'fcu',
  'legal',
] as const satisfies readonly ReviewStage[];

/** Operation runs on its own after the parallel reviews, just before SAP. */
export const OPERATION_STAGE = 'operation' as const;

/** A step that runs on its own after the parallel reviews, before SAP confirmation. */
export type SequentialStage = typeof OPERATION_STAGE;

export function isSequentialStage(v: unknown): v is SequentialStage {
  return v === OPERATION_STAGE;
}

/**
 * The sequential steps a case runs after its parallel reviews, in order: Operation (skipped for a
 * foreign vendor). SAP confirmation follows the last one.
 */
export function stageSequence(foreign = false): SequentialStage[] {
  return foreign ? [] : [OPERATION_STAGE];
}

/**
 * Where a case goes once the step it is on is approved: the next step in its sequence, or SAP
 * confirmation. `after` is the step just approved (omit it when the parallel reviews just finished).
 */
export function nextSequentialStage(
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
  'evaluation',
  'scm',
  'review',
  'operation',
  'sap',
  'approved',
  'rejected',
] as const;
export type CasePhase = (typeof CASE_PHASES)[number];

/** Per-stage review record status. */
export const STAGE_STATUSES = ['pending', 'approved', 'rejected', 'sent_back'] as const;
export type StageStatus = (typeof STAGE_STATUSES)[number];

/** The role that owns each review stage / gate (role key === stage key here). */
export const STAGE_ROLE: Record<ReviewStage | GateStage, string> = {
  evaluation: 'evaluation',
  scm: 'scm',
  infosec: 'infosec',
  fcu: 'fcu',
  operation: 'operation',
  legal: 'legal',
};

/** Human labels for stages/phases shown in the UI. */
export const STAGE_LABELS: Record<string, string> = {
  draft: 'Draft',
  review: 'In review',
  evaluation: 'Evaluation Card',
  scm: 'SCM Approval and Feedback',
  infosec: 'InfoSec',
  fcu: 'FCU',
  operation: 'Operation',
  legal: 'Legal',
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
