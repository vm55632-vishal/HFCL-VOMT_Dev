/**
 * Sequential steps against a real database: a case moves parallel reviews ->
 * Operation -> SAP, only the current step's role can act, the removed L1-L3 levels are refused,
 * send-back and reject behave, and the queues list it at the right time.
 *
 * Creates one temporary case (ref ZZOPR-1) and always deletes it again.
 * Run: corepack pnpm --filter @vop/api check:operation
 */
import { newId } from '@vop/shared';
import { PrismaService } from '../src/prisma/prisma.service';
import { CasesService } from '../src/cases/cases.service';
import { requestContext } from '../src/common/context';

const prisma = new PrismaService();
const audit = { append: async () => undefined };
type Ctor = new (...a: never[]) => unknown;
const svc = new (CasesService as unknown as Ctor)(
  ...([prisma, audit, null, null, null, null, null, null, null, null, null] as never[]),
) as unknown as {
  stageDecision: (
    a: never,
    id: string,
    stage: string,
    d: 'approve' | 'reject' | 'sendback',
    note?: string,
  ) => Promise<{ phase: string }>;
  list: (a: never, f: Record<string, string>) => Promise<{ id: string }[]>;
  bulk: (
    a: never,
    act: string,
    ids: string[],
    note?: string,
  ) => Promise<{ results: { ok: boolean; message?: string }[] }>;
};

let pass = 0;
let fail = 0;
const check = (label: string, ok: boolean, extra = '') => {
  ok ? pass++ : fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${extra ? '  — ' + extra : ''}`);
};
const err = async (fn: () => Promise<unknown>) => {
  try {
    await fn();
    return 'no error';
  } catch (e) {
    return (e as Error).message;
  }
};

async function main() {
  const hfcl = await prisma.entity.findUniqueOrThrow({ where: { code: 'HFCL' } });
  const base = await prisma.case.findFirstOrThrow({
    where: { entityId: hfcl.id },
    select: { categoryKey: true, workflowKey: true, workflowVersion: true, createdById: true },
  });
  const as = <T>(fn: () => Promise<T>) =>
    requestContext.run({ correlationId: 'opr', entityScope: hfcl.id }, async () => await fn());
  const actor = (role: string) =>
    ({
      id: base.createdById,
      roles: [role],
      permissions: new Set(['vendor:read_all', 'workflow_stage:approve']),
      entityId: hfcl.id,
    }) as never;
  const stageOf = async (id: string) =>
    (await prisma.case.findUniqueOrThrow({ where: { id }, select: { stage: true } })).stage;

  // Parallel reviews: FCU approved, Legal still pending. Operation is not a
  // parallel review: it waits until they are done.
  const c = await prisma.case.create({
    data: {
      id: newId(),
      ref: 'ZZOPR-1',
      entityId: hfcl.id,
      categoryKey: base.categoryKey,
      workflowKey: base.workflowKey,
      workflowVersion: base.workflowVersion,
      stage: 'review',
      tier: 'low',
      riskScore: 0,
      createdById: base.createdById,
      lastUpdatedById: base.createdById,
      infosecRequired: false,
      fcuStage: { create: { id: newId(), status: 'approved' } },
      legalStage: { create: { id: newId(), status: 'pending' } },
      sapStage: { create: { id: newId(), status: 'waiting' } },
    },
  });

  try {
    const op = (d: 'approve' | 'reject' | 'sendback', note?: string, role = 'operation') =>
      as(() => svc.stageDecision(actor(role), c.id, 'operation', d, note));
    const opStatus = async () =>
      (await prisma.caseOperation.findUnique({ where: { caseId: c.id } }))?.status;
    const inQueue = async (q: string) =>
      (await as(() => svc.list(actor(q), { queue: q }))).some((r) => r.id === c.id);

    check(
      'Operation cannot act during the parallel reviews',
      /not awaiting/i.test(await err(() => op('approve'))),
    );
    check('the case is not in the Operation queue yet', !(await inQueue('operation')));
    await as(() => svc.stageDecision(actor('legal'), c.id, 'legal', 'approve'));
    check(
      'last review approved -> Operation opens',
      (await stageOf(c.id)) === 'operation' && (await opStatus()) === 'pending',
    );
    check('the case is in the Operation queue', await inQueue('operation'));
    check('SAP cannot confirm before Operation', !(await inQueue('sap')));
    for (const l of ['l1', 'l2', 'l3']) {
      check(
        `${l.toUpperCase()} no longer exists as a stage`,
        /unknown review stage/i.test(
          await as(() => err(() => svc.stageDecision(actor(l), c.id, l, 'approve'))),
        ),
      );
    }
    check(
      'another role cannot act on Operation',
      /only the operation/i.test(await err(() => op('approve', undefined, 'legal'))),
    );
    check('send-back needs a remark', /remark/i.test(await err(() => op('sendback'))));

    await op('sendback', 'Need the latest GST return');
    check(
      'send-back returns the case to the proposer',
      (await stageOf(c.id)) === 'review' && (await opStatus()) === 'sent_back',
    );
    // What the proposer's resubmit does for a step that sent the case back.
    await prisma.caseOperation.update({ where: { caseId: c.id }, data: { status: 'pending' } });
    await prisma.case.update({ where: { id: c.id }, data: { stage: 'operation' } });

    await op('reject', 'Not required');
    check('reject closes the case', (await stageOf(c.id)) === 'rejected');
    const reopened = await as(() => svc.bulk(actor('proposer'), 'reopen', [c.id], 'Try again'));
    check(
      'reopening resumes at Operation',
      !!reopened.results[0]?.ok &&
        (await stageOf(c.id)) === 'operation' &&
        (await opStatus()) === 'pending',
      reopened.results[0]?.message,
    );

    await op('approve');
    check(
      'Operation approved -> SAP confirmation opens',
      (await stageOf(c.id)) === 'sap' &&
        (await prisma.caseSap.findUnique({ where: { caseId: c.id } }))?.status === 'pending',
    );
  } finally {
    await prisma.case.deleteMany({ where: { ref: 'ZZOPR-1' } });
    console.log(
      `\n${pass} passed, ${fail} failed; test cases left: ${await prisma.case.count({ where: { ref: 'ZZOPR-1' } })}`,
    );
    await prisma.$disconnect();
  }
}
main().catch((e: unknown) => {
  console.error(String(e).split('\n').slice(0, 12).join('\n'));
  process.exit(1);
});
