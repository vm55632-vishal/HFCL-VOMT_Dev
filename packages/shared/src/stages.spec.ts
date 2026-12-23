import {
  activeReviewStages,
  CASE_PHASES,
  GATE_STAGES,
  gatesOf,
  nextGate,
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
    expect(GATE_STAGES).toEqual(['evaluation', 'scm', 'rcm']);
    const at = (s: string) => (CASE_PHASES as readonly string[]).indexOf(s);
    expect(at('evaluation')).toBeLessThan(at('scm'));
    expect(at('scm')).toBeLessThan(at('rcm'));
    expect(at('rcm')).toBeLessThan(at('review'));
  });
  it('does not treat any other stage as a gate', () => {
    expect(isGateStage('scm')).toBe(true);
    for (const s of ['fcu', 'operation', 'sap', '', null]) expect(isGateStage(s)).toBe(false);
  });

  it('goes from one gate to the next, and then to the reviews', () => {
    expect(nextGate('evaluation')).toBe('scm');
    expect(nextGate('scm')).toBe('rcm');
    expect(nextGate('rcm')).toBeNull();
  });

  it('leaves out a gate added after the case had passed the gate before it', () => {
    const ok = { status: 'approved' };
    expect(gatesOf({ evaluation: { status: 'pending' } })).toEqual(['evaluation', 'scm', 'rcm']);
    expect(gatesOf({ evaluation: ok, scm: { status: 'pending' } })).toEqual([
      'evaluation',
      'scm',
      'rcm',
    ]);
    // Approved by SCM before RCM existed: it went straight to the reviews.
    expect(gatesOf({ evaluation: ok, scm: ok })).toEqual(['evaluation', 'scm']);
    // Approved by Evaluation Card before SCM existed.
    expect(gatesOf({ evaluation: ok })).toEqual(['evaluation']);
    expect(gatesOf({ evaluation: ok, scm: ok, rcm: { status: 'pending' } })).toEqual([
      'evaluation',
      'scm',
      'rcm',
    ]);
  });

  it('runs a collection agency through FCU DD (and InfoSec), then EY DD, NCM and Legal', () => {
    expect(activeReviewStages(false, false, true)).toEqual(['fcu']);
    expect(activeReviewStages(true, false, true)).toEqual(['infosec', 'fcu']);
    const seq = stageSequence(false, true);
    expect(seq).toEqual(['ey', 'ncm', 'legal']);
    expect(nextSequentialStage(seq)).toBe('ey');
    expect(nextSequentialStage(seq, 'ey')).toBe('ncm');
    expect(nextSequentialStage(seq, 'ncm')).toBe('legal');
    expect(nextSequentialStage(seq, 'legal')).toBe('sap');
  });
});
