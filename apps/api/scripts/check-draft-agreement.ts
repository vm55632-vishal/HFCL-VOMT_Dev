/**
 * Manually signed agreement against a real database: the other reviews run while Legal waits for
 * the draft agreement; only the proposer can send it, only once a clean draft is on the case, and
 * then the case reaches the Legal queue.
 *
 * Creates one temporary case (ref ZZDRAFT-1) and always deletes it again.
 * Run: corepack pnpm --filter @vop/api check:draft-agreement
 */
import { DRAFT_AGREEMENT_DOC_TYPE, newId } from '@vop/shared';
import { PrismaService } from '../src/prisma/prisma.service';
import { CasesService } from '../src/cases/cases.service';
import { requestContext } from '../src/common/context';

const REF = 'ZZDRAFT-1';
const prisma = new PrismaService();
const audit = { append: async () => undefined };
const notifications = { notify: async () => undefined };
type Ctor = new (...a: never[]) => unknown;
const svc = new (CasesService as unknown as Ctor)(
  ...([prisma, audit, null, null, null, null, null, notifications, null, null, null] as never[]),
) as unknown as {
  stageDecision: (
    a: never,
    id: string,
    stage: string,
    d: 'approve' | 'reject' | 'sendback',
  ) => Promise<{ phase: string }>;
  list: (
    a: never,
    f: Record<string, string>,
  ) => Promise<{ id: string; draftAgreementDue?: boolean }[]>;
  submitDraftAgreement: (a: never, id: string) => Promise<{ ref: string }>;
  legalCorrection: (a: never, id: string, note: string) => Promise<unknown>;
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
    requestContext.run({ correlationId: 'draft', entityScope: hfcl.id }, async () => await fn());
  const actor = (role: string, id = base.createdById, perms = ['workflow_stage:approve']) =>
    ({ id, roles: [role], permissions: new Set(perms), entityId: hfcl.id }) as never;
  const proposer = actor('proposer', base.createdById, ['vendor:edit']);
  const stranger = actor('proposer', newId(), ['vendor:edit']);
  const legal = actor('legal', newId(), ['vendor:read_all', 'workflow_stage:approve']);
  const legalRow = async (id: string) =>
    (await prisma.caseLegal.findUnique({ where: { caseId: id } }))?.status;
  const inLegalQueue = async (id: string) =>
    (await as(() => svc.list(legal, { queue: 'legal' }))).some((r) => r.id === id);

  // Submitted with a manually signed agreement: FCU is reviewing, Legal waits for the draft.
  const c = await prisma.case.create({
    data: {
      id: newId(),
      ref: REF,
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
      fcuStage: { create: { id: newId(), status: 'pending' } },
      legalStage: { create: { id: newId(), status: 'awaiting_draft' } },
      general: {
        create: { id: newId(), legalName: `${REF} Pvt Ltd`, agreementMode: 'manual' },
      },
      sapStage: { create: { id: newId(), status: 'waiting' } },
    },
  });

  try {
    check('Legal waits for the draft', (await legalRow(c.id)) === 'awaiting_draft');
    check('not in the Legal queue yet', !(await inLegalQueue(c.id)));
    check(
      'FCU can review meanwhile (case in the FCU queue)',
      (await as(() => svc.list(actor('fcu'), { queue: 'fcu' }))).some((r) => r.id === c.id),
    );
    check(
      "proposer's list flags the draft agreement as due",
      !!(await as(() => svc.list(proposer, {}))).find((r) => r.id === c.id)?.draftAgreementDue,
    );
    check(
      'Legal cannot decide before the draft is sent',
      /not awaiting/i.test(
        await as(() => err(() => svc.stageDecision(legal, c.id, 'legal', 'approve'))),
      ),
    );
    check(
      'sending without an uploaded draft is refused',
      /upload the draft/i.test(await as(() => err(() => svc.submitDraftAgreement(proposer, c.id)))),
    );
    await prisma.document.create({
      data: {
        id: newId(),
        caseId: c.id,
        docType: DRAFT_AGREEMENT_DOC_TYPE,
        filename: 'draft.pdf',
        storageKey: `check/${newId()}`,
        contentType: 'application/pdf',
        fileType: 'pdf',
        sizeBytes: 1,
        sha256: '0',
        status: 'CLEAN',
        uploadedById: base.createdById,
      },
    });
    check(
      'someone other than the proposer cannot send it',
      /only the proposer/i.test(
        await as(() => err(() => svc.submitDraftAgreement(stranger, c.id))),
      ),
    );
    await as(() => svc.submitDraftAgreement(proposer, c.id));
    check('sent -> Legal review opens', (await legalRow(c.id)) === 'pending');
    check('case is now in the Legal queue', await inLegalQueue(c.id));
    check(
      'no longer flagged as due for the proposer',
      !(await as(() => svc.list(proposer, {}))).find((r) => r.id === c.id)?.draftAgreementDue,
    );
    // Legal asks for a correction: only the draft goes back to the proposer.
    check(
      'a correction needs a comment',
      /what needs correcting/i.test(
        await as(() => err(() => svc.legalCorrection(legal, c.id, '  '))),
      ),
    );
    check(
      'only Legal can ask for a correction',
      /only the legal/i.test(
        await as(() => err(() => svc.legalCorrection(stranger, c.id, 'Fix clause 4'))),
      ),
    );
    await as(() => svc.legalCorrection(legal, c.id, 'Fix clause 4'));
    const corrected = await prisma.caseLegal.findUnique({ where: { caseId: c.id } });
    check(
      'correction -> Legal waits for a corrected draft, with the comment',
      corrected?.status === 'awaiting_draft' &&
        corrected.decision === 'correction' &&
        corrected.remark === 'Fix clause 4',
    );
    check(
      'the case stays in review (other reviews carry on)',
      (await prisma.case.findUniqueOrThrow({ where: { id: c.id } })).stage === 'review',
    );
    check('it left the Legal queue', !(await inLegalQueue(c.id)));
    check(
      "it is back in the proposer's to-do",
      !!(await as(() => svc.list(proposer, {}))).find((r) => r.id === c.id)?.draftAgreementDue,
    );
    await as(() => svc.submitDraftAgreement(proposer, c.id));
    const resent = await prisma.caseLegal.findUnique({ where: { caseId: c.id } });
    check(
      'corrected draft sent -> Legal reviews again, fresh',
      resent?.status === 'pending' && resent.decision === null && (await inLegalQueue(c.id)),
    );
    check(
      'sending twice is refused',
      /not waiting/i.test(await as(() => err(() => svc.submitDraftAgreement(proposer, c.id)))),
    );
  } finally {
    await prisma.case.deleteMany({ where: { ref: REF } });
    console.log(
      `\n${pass} passed, ${fail} failed; test cases left: ${await prisma.case.count({ where: { ref: REF } })}`,
    );
    await prisma.$disconnect();
  }
}
main().catch((e: unknown) => {
  console.error(String(e).split('\n').slice(0, 12).join('\n'));
  process.exit(1);
});
