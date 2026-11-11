import {
  activeReviewStages,
  isSequentialStage,
  nextAfterApproval,
  normaliseApprovalLevels,
  stageSequence,
} from './stages';

describe('approval levels', () => {
  it('keeps known levels only, without repeats, in L1 -> L2 -> L3 order', () => {
    expect(normaliseApprovalLevels(['l3', 'l1', 'l3', 'x', 7])).toEqual(['l1', 'l3']);
    expect(normaliseApprovalLevels(null)).toEqual([]);
  });

  it('goes from the reviews to the first level the case uses, then on to SAP', () => {
    expect(nextAfterApproval(['l1', 'l2', 'l3'])).toBe('l1');
    expect(nextAfterApproval(['l1', 'l2', 'l3'], 'l1')).toBe('l2');
    expect(nextAfterApproval(['l1', 'l2', 'l3'], 'l3')).toBe('sap');
    expect(nextAfterApproval(['l2'])).toBe('l2');
    expect(nextAfterApproval(['l1', 'l3'], 'l1')).toBe('l3');
  });

  it('goes straight to SAP when the case uses no levels', () => {
    expect(nextAfterApproval([])).toBe('sap');
  });
});

describe('active review stages', () => {
  it('runs FCU and Legal in parallel, plus InfoSec when flagged (Operation is not parallel)', () => {
    expect(activeReviewStages(false)).toEqual(['fcu', 'legal']);
    expect(activeReviewStages(true)).toEqual(['infosec', 'fcu', 'legal']);
  });
  it('leaves FCU out for a foreign vendor', () => {
    expect(activeReviewStages(false, true)).toEqual(['legal']);
    expect(activeReviewStages(true, true)).toEqual(['infosec', 'legal']);
  });
});

describe('sequential steps after the reviews', () => {
  it('runs the approval levels, then Operation, then SAP', () => {
    const seq = stageSequence(['l2', 'l1']);
    expect(seq).toEqual(['l1', 'l2', 'operation']);
    expect(nextAfterApproval(seq)).toBe('l1');
    expect(nextAfterApproval(seq, 'l2')).toBe('operation');
    expect(nextAfterApproval(seq, 'operation')).toBe('sap');
  });
  it('goes from the reviews straight to Operation when the case uses no levels', () => {
    expect(nextAfterApproval(stageSequence([]))).toBe('operation');
  });
  it('skips Operation for a foreign vendor', () => {
    expect(stageSequence(['l1'], true)).toEqual(['l1']);
    expect(nextAfterApproval(stageSequence([], true))).toBe('sap');
  });
  it('knows which stages run on their own', () => {
    expect(isSequentialStage('operation')).toBe(true);
    expect(isSequentialStage('l3')).toBe(true);
    expect(isSequentialStage('fcu')).toBe(false);
  });
});
