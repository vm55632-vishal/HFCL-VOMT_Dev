import {
  activeReviewStages,
  CASE_PHASES,
  GATE_STAGES,
  isGateStage,
  isSequentialStage,
  nextSequentialStage,
  stageSequence,
} from './stages';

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
  it('runs Operation, then SAP', () => {
    const seq = stageSequence();
    expect(seq).toEqual(['operation']);
    expect(nextSequentialStage(seq)).toBe('operation');
    expect(nextSequentialStage(seq, 'operation')).toBe('sap');
  });
  it('skips Operation for a foreign vendor', () => {
    expect(stageSequence(true)).toEqual([]);
    expect(nextSequentialStage(stageSequence(true))).toBe('sap');
  });
  it('knows which stages run on their own', () => {
    expect(isSequentialStage('operation')).toBe(true);
    expect(isSequentialStage('fcu')).toBe(false);
  });
});

describe('collection agency gates', () => {
  it('runs Evaluation Card, then SCM, before the parallel reviews', () => {
    expect(GATE_STAGES).toEqual(['evaluation', 'scm']);
    const at = (s: string) => (CASE_PHASES as readonly string[]).indexOf(s);
    expect(at('evaluation')).toBeLessThan(at('scm'));
    expect(at('scm')).toBeLessThan(at('review'));
  });
  it('does not treat any other stage as a gate', () => {
    expect(isGateStage('scm')).toBe(true);
    for (const s of ['fcu', 'operation', 'sap', '', null]) expect(isGateStage(s)).toBe(false);
  });
});
