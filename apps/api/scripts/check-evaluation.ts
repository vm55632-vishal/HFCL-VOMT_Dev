/**
 * Evaluation Card against a real database: a collection agency case (Vendor Collection) waits at
 * Evaluation Card before any other review. Only the Evaluation Card approver acts; it cannot
 * reject; send-back needs a remark and returns the case to the proposer; approve sends the case to
 * SCM Approval and Feedback. SCM approves (the parallel reviews open, Legal waiting for the draft
 * agreement when one is due) or rejects (the case closes), always with a remark.
 *
 * Creates one temporary case (ref ZZEVAL-1) and always deletes it again.
 * Run: corepack pnpm --filter @vop/api check:evaluation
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
    action: 'reopen',
    ids: string[],
    note: string,
  ) => Promise<{ succeeded: number; results: { message?: string }[] }>;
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
    select: { workflowKey: true, workflowVersion: true, createdById: true },
  });
  const as = <T>(fn: () => Promise<T>) =>
    requestContext.run({ correlationId: 'eval', entityScope: hfcl.id }, async () => await fn());
  const actor = (role: string) =>
    ({
      id: base.createdById,
      roles: [role],
      permissions: new Set(['vendor:read_all', 'workflow_stage:approve']),
      entityId: hfcl.id,
    }) as never;
  const stageOf = async (id: string) =>
    (await prisma.case.findUniqueOrThrow({ where: { id }, select: { stage: true } })).stage;
  const evalRow = (id: string) => prisma.caseEvaluation.findUnique({ where: { caseId: id } });

  // As submitted: at Evaluation Card, no parallel review rows yet. Agreement signed manually, with
  // no draft agreement uploaded, so Legal must wait once the reviews open.
  const c = await prisma.case.create({
    data: {
      id: newId(),
      ref: 'ZZEVAL-1',
      entityId: hfcl.id,
      categoryKey: 'vendor_collection',
      workflowKey: base.workflowKey,
      workflowVersion: base.workflowVersion,
      stage: 'evaluation',
      tier: 'low',
      riskScore: 0,
      createdById: base.createdById,
      lastUpdatedById: base.createdById,
      infosecRequired: false,
      general: {
        create: {
          id: newId(),
          legalName: 'ZZ Eval Agency',
          agreementMode: 'manual',
        } as never,
      },
      evaluationStage: { create: { id: newId(), status: 'pending' } },
      sapStage: { create: { id: newId(), status: 'waiting' } },
    },
  });

  try {
    check(
      'the case is in the Evaluation Card queue',
      (await as(() => svc.list(actor('evaluation'), { queue: 'evaluation' }))).some(
        (r) => r.id === c.id,
      ),
    );
    check(
      'it is not in the FCU or Legal queue yet',
      !(await as(() => svc.list(actor('fcu'), { queue: 'fcu' }))).some((r) => r.id === c.id) &&
        !(await as(() => svc.list(actor('legal'), { queue: 'legal' }))).some((r) => r.id === c.id),
    );
    check(
      'FCU cannot act while Evaluation Card is pending',
      /not part|not awaiting/i.test(
        await as(() => err(() => svc.stageDecision(actor('fcu'), c.id, 'fcu', 'approve'))),
      ),
    );
    check(
      'another role cannot act on Evaluation Card',
      /only the evaluation card/i.test(
        await as(() => err(() => svc.stageDecision(actor('legal'), c.id, 'evaluation', 'approve'))),
      ),
    );
    check(
      'Evaluation Card cannot reject',
      /not reject/i.test(
        await as(() =>
          err(() => svc.stageDecision(actor('evaluation'), c.id, 'evaluation', 'reject', 'No')),
        ),
      ),
    );
    check(
      'send-back needs a remark',
      /remark/i.test(
        await as(() =>
          err(() => svc.stageDecision(actor('evaluation'), c.id, 'evaluation', 'sendback')),
        ),
      ),
    );

    await as(() =>
      svc.stageDecision(actor('evaluation'), c.id, 'evaluation', 'sendback', 'Fill the bucket mix'),
    );
    const sent = await evalRow(c.id);
    check(
      'send-back returns the case to the proposer with the remark',
      (await stageOf(c.id)) === 'review' &&
        sent?.status === 'sent_back' &&
        sent.remark === 'Fill the bucket mix',
    );
    check(
      'a sent-back case leaves the Evaluation Card queue',
      !(await as(() => svc.list(actor('evaluation'), { queue: 'evaluation' }))).some(
        (r) => r.id === c.id,
      ),
    );
    check(
      'no parallel review opened on send-back',
      !(await prisma.caseFcu.findUnique({ where: { caseId: c.id } })) &&
        !(await prisma.caseLegal.findUnique({ where: { caseId: c.id } })),
    );
    check(
      'Evaluation Card cannot act again until the proposer resubmits',
      /not awaiting/i.test(
        await as(() =>
          err(() => svc.stageDecision(actor('evaluation'), c.id, 'evaluation', 'approve')),
        ),
      ),
    );

    // What the proposer's resubmit does for Evaluation Card.
    await prisma.caseEvaluation.update({ where: { caseId: c.id }, data: { status: 'pending' } });
    await prisma.case.update({ where: { id: c.id }, data: { stage: 'evaluation' } });

    const scm = (d: 'approve' | 'reject' | 'sendback', note?: string, role = 'scm') =>
      as(() => svc.stageDecision(actor(role), c.id, 'scm', d, note));
    const scmRow = () => prisma.caseScm.findUnique({ where: { caseId: c.id } });
    const inQueue = async (q: string) =>
      (await as(() => svc.list(actor(q), { queue: q }))).some((x) => x.id === c.id);

    check(
      'SCM cannot act before Evaluation Card approves',
      /not awaiting/i.test(await err(() => scm('approve', 'Early'))),
    );
    const e = await as(() => svc.stageDecision(actor('evaluation'), c.id, 'evaluation', 'approve'));
    check('Evaluation Card is recorded as approved', (await evalRow(c.id))?.status === 'approved');
    check(
      'Evaluation Card approval sends the case to SCM',
      e.phase === 'scm' &&
        (await stageOf(c.id)) === 'scm' &&
        (await scmRow())?.status === 'pending' &&
        (await inQueue('scm')),
    );
    check(
      'no parallel review opens yet',
      !(await prisma.caseFcu.findUnique({ where: { caseId: c.id } })) && !(await inQueue('fcu')),
    );
    check(
      'SCM sees it in its own case list, without choosing a queue',
      (await as(() => svc.list(actor('scm'), {}))).some((x) => x.id === c.id),
    );
    check(
      'another role cannot act on SCM',
      /only the scm/i.test(await err(() => scm('approve', 'Ok', 'evaluation'))) &&
        /only the scm/i.test(await err(() => scm('reject', 'No', 'legal'))),
    );
    check('approve needs a remark', /remark/i.test(await err(() => scm('approve'))));
    check('a blank remark is not enough', /remark/i.test(await err(() => scm('approve', '   '))));
    check('reject needs a remark', /remark/i.test(await err(() => scm('reject'))));
    check('SCM cannot send back', /not send it back/i.test(await err(() => scm('sendback', 'x'))));
    check('nothing changed by the refused attempts', (await scmRow())?.status === 'pending');

    const rej = await scm('reject', 'Rates too high');
    const rejected = await scmRow();
    check(
      'reject closes the case and keeps the remark',
      rej.phase === 'rejected' &&
        (await stageOf(c.id)) === 'rejected' &&
        rejected?.status === 'rejected' &&
        rejected.remark === 'Rates too high',
    );
    check(
      'no parallel review opened on reject',
      !(await prisma.caseFcu.findUnique({ where: { caseId: c.id } })),
    );
    check(
      'a rejected case cannot be decided again',
      /closed/i.test(await err(() => scm('approve', 'x'))),
    );

    const re = await as(() => svc.bulk(actor('proposer'), 'reopen', [c.id], 'Rates revised'));
    check(
      'reopening a case SCM rejected returns it to SCM, not past it',
      re.succeeded === 1 &&
        (await stageOf(c.id)) === 'scm' &&
        (await scmRow())?.status === 'pending' &&
        !(await prisma.caseFcu.findUnique({ where: { caseId: c.id } })),
      re.results[0]?.message,
    );

    const r = await scm('approve', 'Commercials agreed');
    const approved = await scmRow();
    check(
      'approve moves the case into review and keeps the remark',
      r.phase === 'review' &&
        (await stageOf(c.id)) === 'review' &&
        approved?.status === 'approved' &&
        approved.remark === 'Commercials agreed',
    );
    check(
      'the remark is in the case history',
      (
        await prisma.caseActivity.findFirst({ where: { caseId: c.id, action: 'scm_approve' } })
      )?.note?.includes('Commercials agreed') === true,
    );
    check(
      'approve opens FCU and Legal; Legal waits for the draft agreement',
      (await prisma.caseFcu.findUnique({ where: { caseId: c.id } }))?.status === 'pending' &&
        (await prisma.caseLegal.findUnique({ where: { caseId: c.id } }))?.status ===
          'awaiting_draft',
    );
    check(
      'InfoSec stays closed (not flagged)',
      !(await prisma.caseInfosec.findUnique({ where: { caseId: c.id } })),
    );
    check('the case is now in the FCU queue', await inQueue('fcu'));
    check('it has left the SCM queue', !(await inQueue('scm')));
  } finally {
    await prisma.case.deleteMany({ where: { ref: 'ZZEVAL-1' } });
    console.log(
      `\n${pass} passed, ${fail} failed; test cases left: ${await prisma.case.count({ where: { ref: 'ZZEVAL-1' } })}`,
    );
    await prisma.$disconnect();
  }
}
main().catch((e: unknown) => {
  console.error(String(e).split('\n').slice(0, 12).join('\n'));
  process.exit(1);
});
