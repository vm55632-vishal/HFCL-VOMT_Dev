/**
 * Evaluation Card against a real database: a collection agency case (Vendor Collection) waits at
 * Evaluation Card before any other review. Only the Evaluation Card approver acts; it cannot
 * reject; send-back needs a remark and returns the case to the proposer; approve sends the case to
 * SCM Approval and Feedback. SCM approves (the parallel reviews open, Legal waiting for the draft
 * agreement when one is due) or sends the case back to the proposer, always with a remark.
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
// Just enough of the other services for a real resubmission (updateDraft).
const workflow = { key: '', version: 1 };
const workflows = { publishedDefinition: async () => workflow };
const categories = {
  get: async (key: string) => ({
    key,
    active: true,
    workflowKey: workflow.key,
    enhancedDueDiligence: false,
  }),
};
const team = { proposerFor: async (a: { id: string }) => a, resolve: async () => null };
const dropdowns = { assertAgency: async () => undefined };
type Ctor = new (...a: never[]) => unknown;
const svc = new (CasesService as unknown as Ctor)(
  ...([
    prisma,
    audit,
    null,
    null,
    workflows,
    categories,
    null,
    null,
    null,
    team,
    null,
    dropdowns,
  ] as never[]),
) as unknown as {
  stageDecision: (
    a: never,
    id: string,
    stage: string,
    d: 'approve' | 'reject' | 'sendback',
    note?: string,
    extra?: unknown,
  ) => Promise<{ phase: string }>;
  submitDraftAgreement: (a: never, id: string) => Promise<unknown>;
  updateDraft: (a: never, id: string, input: never) => Promise<{ stage: string }>;
  captureResponses: () => Promise<void>;
  recordTrail: () => Promise<void>;
  list: (
    a: never,
    f: Record<string, string>,
  ) => Promise<{ id: string; draftAgreementDue?: boolean }[]>;
  bulk: (
    a: never,
    action: 'reopen',
    ids: string[],
    note: string,
  ) => Promise<{ succeeded: number; results: { message?: string }[] }>;
};

// Not under test here; both need the encryption service.
svc.captureResponses = async () => undefined;
svc.recordTrail = async () => undefined;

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
  workflow.key = base.workflowKey;
  workflow.version = base.workflowVersion;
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

    const resubmission = {
      categoryKey: 'vendor_collection',
      legalName: 'ZZ Eval Agency',
      agreementMode: 'manual',
      spend: 0,
    };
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
        /only the scm/i.test(await err(() => scm('sendback', 'No', 'legal'))),
    );
    check('approve needs a remark', /remark/i.test(await err(() => scm('approve'))));
    check('a blank remark is not enough', /remark/i.test(await err(() => scm('approve', '   '))));
    check('send-back needs a remark', /remark/i.test(await err(() => scm('sendback'))));
    check('SCM cannot reject', /not reject/i.test(await err(() => scm('reject', 'x'))));
    check('nothing changed by the refused attempts', (await scmRow())?.status === 'pending');

    const back = await scm('sendback', 'Rates too high');
    const returned = await scmRow();
    check(
      'send-back returns the case to the proposer with the remark',
      back.phase === 'review' &&
        (await stageOf(c.id)) === 'review' &&
        returned?.status === 'sent_back' &&
        returned.remark === 'Rates too high' &&
        !(await inQueue('scm')),
    );
    check(
      'no parallel review opened on send-back',
      !(await prisma.caseFcu.findUnique({ where: { caseId: c.id } })) &&
        !(await prisma.caseLegal.findUnique({ where: { caseId: c.id } })),
    );
    check(
      'SCM cannot act again until the proposer resubmits',
      /not awaiting/i.test(await err(() => scm('approve', 'x'))),
    );

    // The proposer's real resubmission (the PAN lookups and master checks are stubbed).
    await as(() => svc.updateDraft(actor('proposer'), c.id, resubmission as never));
    check(
      'a resubmission returns straight to SCM, with Evaluation Card still approved',
      (await stageOf(c.id)) === 'scm' &&
        (await scmRow())?.status === 'pending' &&
        (await evalRow(c.id))?.status === 'approved' &&
        (await inQueue('scm')) &&
        !(await prisma.caseFcu.findUnique({ where: { caseId: c.id } })),
    );
    check(
      'the proposer cannot change it while it is with SCM',
      /with scm/i.test(
        await err(() => as(() => svc.updateDraft(actor('proposer'), c.id, resubmission as never))),
      ),
    );

    // Cases SCM rejected before send-back replaced reject can still be reopened.
    await prisma.caseScm.update({ where: { caseId: c.id }, data: { status: 'rejected' } });
    await prisma.case.update({ where: { id: c.id }, data: { stage: 'rejected' } });
    const re = await as(() => svc.bulk(actor('proposer'), 'reopen', [c.id], 'Rates revised'));
    check(
      'reopening a case closed at SCM returns it to SCM, not past it',
      re.succeeded === 1 &&
        (await stageOf(c.id)) === 'scm' &&
        (await scmRow())?.status === 'pending' &&
        !(await prisma.caseFcu.findUnique({ where: { caseId: c.id } })),
      re.results[0]?.message,
    );

    const rcm = (d: 'approve' | 'reject' | 'sendback', note?: string, role = 'rcm') =>
      as(() => svc.stageDecision(actor(role), c.id, 'rcm', d, note));
    const rcmRow = () => prisma.caseRcm.findUnique({ where: { caseId: c.id } });
    check(
      'RCM cannot act before SCM approves',
      /not awaiting/i.test(await err(() => rcm('approve', 'Early'))),
    );

    const r = await scm('approve', 'Commercials agreed');
    const approved = await scmRow();
    check(
      'SCM approval sends the case to RCM and keeps the remark',
      r.phase === 'rcm' &&
        (await stageOf(c.id)) === 'rcm' &&
        approved?.status === 'approved' &&
        approved.remark === 'Commercials agreed' &&
        (await rcmRow())?.status === 'pending' &&
        (await inQueue('rcm')) &&
        !(await inQueue('scm')),
    );
    check(
      'the SCM remark is in the case history',
      (
        await prisma.caseActivity.findFirst({ where: { caseId: c.id, action: 'scm_approve' } })
      )?.note?.includes('Commercials agreed') === true,
    );
    check(
      'no parallel review opens before RCM approves',
      !(await prisma.caseFcu.findUnique({ where: { caseId: c.id } })) && !(await inQueue('fcu')),
    );
    check(
      'another role cannot act on RCM',
      /only the rcm/i.test(await err(() => rcm('approve', 'Ok', 'scm'))) &&
        /only the rcm/i.test(await err(() => rcm('sendback', 'No', 'evaluation'))),
    );
    check('RCM approve needs a remark', /remark/i.test(await err(() => rcm('approve'))));
    check('RCM send-back needs a remark', /remark/i.test(await err(() => rcm('sendback'))));
    check('RCM cannot reject', /not reject/i.test(await err(() => rcm('reject', 'x'))));
    check(
      'the proposer cannot change it while it is with RCM',
      /with rcm/i.test(
        await err(() => as(() => svc.updateDraft(actor('proposer'), c.id, resubmission as never))),
      ),
    );

    const rback = await rcm('sendback', 'Region already covered');
    check(
      'RCM send-back returns the case to the proposer with the remark',
      rback.phase === 'review' &&
        (await rcmRow())?.status === 'sent_back' &&
        (await rcmRow())?.remark === 'Region already covered' &&
        !(await inQueue('rcm')),
    );
    await as(() => svc.updateDraft(actor('proposer'), c.id, resubmission as never));
    check(
      'a resubmission returns straight to RCM, with Evaluation Card and SCM still approved',
      (await stageOf(c.id)) === 'rcm' &&
        (await rcmRow())?.status === 'pending' &&
        (await scmRow())?.status === 'approved' &&
        (await evalRow(c.id))?.status === 'approved' &&
        !(await prisma.caseFcu.findUnique({ where: { caseId: c.id } })),
    );

    const rr = await rcm('approve', 'Region needs an agency');
    check(
      'RCM approval moves the case into review and keeps the remark',
      rr.phase === 'review' &&
        (await stageOf(c.id)) === 'review' &&
        (await rcmRow())?.status === 'approved' &&
        (await rcmRow())?.remark === 'Region needs an agency',
    );
    check(
      'approve opens FCU DD only; Legal waits for its turn later',
      (await prisma.caseFcu.findUnique({ where: { caseId: c.id } }))?.status === 'pending' &&
        !(await prisma.caseLegal.findUnique({ where: { caseId: c.id } })) &&
        !(await inQueue('legal')),
    );
    check(
      'InfoSec stays closed (not flagged)',
      !(await prisma.caseInfosec.findUnique({ where: { caseId: c.id } })),
    );
    check('the case is now in the FCU queue', await inQueue('fcu'));
    check('it has left the RCM queue', !(await inQueue('rcm')));

    // A clean file on the case, as an upload would leave it (scanned, stored).
    const fakeDoc = (docType: string) =>
      prisma.document.create({
        data: {
          id: newId(),
          caseId: c.id,
          docType,
          filename: `${docType}.pdf`,
          storageKey: `zz-check/${newId()}`,
          contentType: 'application/pdf',
          fileType: 'pdf',
          sizeBytes: 10,
          sha256: newId(),
          status: 'CLEAN',
          uploadedById: c.createdById,
        },
      });
    await fakeDoc('fcu_dd_report');
    const step = (
      stage: string,
      d: 'approve' | 'reject' | 'sendback',
      note?: string,
      role = stage,
    ) =>
      as(() =>
        svc.stageDecision(actor(role), c.id, stage as never, d, note, {
          fcu:
            stage === 'fcu'
              ? {
                  initiatedOn: '2026-12-21',
                  conductedBy: 'inhouse',
                  residentialAddressCheck: false,
                  officeAddressCheck: false,
                  overallFinding: 'positive',
                }
              : undefined,
        }),
      );
    const rowOf = (t: 'caseEy' | 'caseNcm' | 'caseLegal') =>
      (
        prisma[t] as unknown as {
          findUnique: (a: unknown) => Promise<{ status: string; remark: string | null } | null>;
        }
      ).findUnique({ where: { caseId: c.id } });

    check(
      'EY DD cannot act while FCU DD is pending',
      /not awaiting/i.test(await err(() => step('ey', 'approve', 'x'))),
    );
    const f = await step('fcu', 'approve');
    check(
      'FCU DD approval sends the case to EY DD',
      f.phase === 'ey' &&
        (await stageOf(c.id)) === 'ey' &&
        (await rowOf('caseEy'))?.status === 'pending' &&
        (await inQueue('ey')) &&
        !(await inQueue('fcu')),
    );
    check(
      'EY DD cannot approve without the EY report',
      /ey due-diligence report/i.test(await err(() => step('ey', 'approve'))),
    );
    check(
      'another role cannot act on EY DD',
      /only the ey/i.test(await err(() => step('ey', 'approve', 'x', 'fcu'))),
    );
    await step('ey', 'sendback', 'Ownership papers missing');
    check(
      'EY DD send-back returns the case to the proposer',
      (await stageOf(c.id)) === 'review' &&
        (await rowOf('caseEy'))?.status === 'sent_back' &&
        !(await inQueue('ey')),
    );
    await as(() => svc.updateDraft(actor('proposer'), c.id, resubmission as never));
    check(
      'a resubmission returns straight to EY DD, with FCU DD still approved',
      (await stageOf(c.id)) === 'ey' &&
        (await rowOf('caseEy'))?.status === 'pending' &&
        (await prisma.caseFcu.findUnique({ where: { caseId: c.id } }))?.status === 'approved',
    );
    await fakeDoc('ey_dd_report');
    const ey = await step('ey', 'approve');
    check(
      'EY DD approval (with the report) sends the case to NCM',
      ey.phase === 'ncm' &&
        (await stageOf(c.id)) === 'ncm' &&
        (await rowOf('caseNcm'))?.status === 'pending' &&
        (await inQueue('ncm')),
    );
    check('NCM cannot reject', /not reject/i.test(await err(() => step('ncm', 'reject', 'x'))));
    check('NCM approve needs a remark', /remark/i.test(await err(() => step('ncm', 'approve'))));
    check(
      'another role cannot act on NCM',
      /only the ncm/i.test(await err(() => step('ncm', 'approve', 'x', 'ey'))),
    );
    const n = await step('ncm', 'approve', 'Cleared at NCM');
    check(
      'NCM approval sends the case to Legal, which waits for the draft agreement',
      n.phase === 'legal' &&
        (await stageOf(c.id)) === 'legal' &&
        (await rowOf('caseNcm'))?.remark === 'Cleared at NCM' &&
        (await rowOf('caseLegal'))?.status === 'awaiting_draft' &&
        !(await inQueue('legal')),
    );
    check(
      'the case list flags the draft agreement as due',
      (await as(() => svc.list(actor('proposer'), {}))).find((x) => x.id === c.id)
        ?.draftAgreementDue === true,
    );
    await fakeDoc('draft_agreement');
    await as(() => svc.submitDraftAgreement(actor('proposer'), c.id));
    check(
      'sending the draft opens Legal',
      (await rowOf('caseLegal'))?.status === 'pending' && (await inQueue('legal')),
    );
    const l = await step('legal', 'approve');
    check(
      'Legal approval sends the case to SAP confirmation',
      l.phase === 'sap' && (await stageOf(c.id)) === 'sap' && (await inQueue('sap')),
    );
    check(
      'Operation never ran for the collection agency',
      !(await prisma.caseOperation.findUnique({ where: { caseId: c.id } })),
    );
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
