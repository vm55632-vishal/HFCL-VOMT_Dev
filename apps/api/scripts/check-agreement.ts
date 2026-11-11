/**
 * Vendor agreement after Legal approves, against a real database.
 * - Manual: the proposer uploads and submits the signed agreement; SAP waits until then.
 * - Digital: an e-sign request goes to three signers; progress (x of 3), reminders, an expired link
 *   re-sent with a new one, and the signed copy stored on the case once everyone signed.
 * The e-sign provider is a controllable fake, so no timers are involved.
 *
 * Creates temporary cases (refs ZZAGR-*) and always deletes them again.
 * Run: corepack pnpm --filter @vop/api check:agreement
 */
import { SIGNED_AGREEMENT_DOC_TYPE, newId } from '@vop/shared';
import { PrismaService } from '../src/prisma/prisma.service';
import { AgreementService } from '../src/agreement/agreement.service';
import { requestContext } from '../src/common/context';
import type { ESignProvider, ESignStatus } from '../src/providers/contracts';

const prisma = new PrismaService();
const audit = { append: async () => undefined };
const notifications = { notify: async () => undefined };

/** Fake e-sign: the script decides who has signed and whether the link expired. */
class FakeESign implements ESignProvider {
  readonly name = 'fake';
  sent: string[] = [];
  voided: string[] = [];
  reminded: string[][] = [];
  state: Record<string, ESignStatus> = {};
  send(input: { invitees: { key: string }[] }) {
    const ref = `fake-${this.sent.length + 1}`;
    this.sent.push(ref);
    this.state[ref] = {
      state: 'sent',
      signers: input.invitees.map((i) => ({ key: i.key, status: 'pending' as const })),
    };
    return Promise.resolve({ ref, expiresAt: new Date(Date.now() + 7 * 864e5) });
  }
  st(ref: string): ESignStatus {
    const s = this.state[ref];
    if (!s) throw new Error(`unknown envelope ${ref}`);
    return s;
  }
  status(ref: string) {
    return Promise.resolve(this.st(ref));
  }
  remind(_ref: string, keys: string[]) {
    this.reminded.push(keys);
    return Promise.resolve();
  }
  void(ref: string) {
    this.voided.push(ref);
    return Promise.resolve();
  }
  signedDocument() {
    return Promise.resolve({ filename: 'signed.pdf', content: Buffer.from('%PDF-1.4 fake') });
  }
  sign(ref: string, n: number) {
    const st = this.st(ref);
    st.signers.forEach((s, i) => {
      if (i < n) Object.assign(s, { status: 'signed', signedAt: new Date() });
    });
    if (n >= st.signers.length) st.state = 'completed';
  }
}

const esign = new FakeESign();
// Stores the "signed copy" as a document row, as DocumentsService.store would after scanning.
const documents = {
  store: async (actor: { id: string }, caseId: string, docType: string) =>
    prisma.document.create({
      data: {
        id: newId(),
        caseId,
        docType,
        filename: 'signed.pdf',
        storageKey: `check/${newId()}`,
        contentType: 'application/pdf',
        fileType: 'pdf',
        sizeBytes: 1,
        sha256: '0',
        status: 'CLEAN',
        uploadedById: actor.id,
      },
    }),
};
const svc = new AgreementService(
  prisma,
  audit as never,
  documents as never,
  notifications as never,
  esign,
);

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
    where: { entityId: hfcl.id, categoryKey: { not: 'foreign_vendor' } },
    select: { categoryKey: true, workflowKey: true, workflowVersion: true, createdById: true },
  });
  const as = <T>(fn: () => Promise<T>) =>
    requestContext.run({ correlationId: 'agr', entityScope: hfcl.id }, async () => await fn());
  const user = (role: string, id: string, perms: string[]) =>
    ({ id, roles: [role], permissions: new Set(perms), entityId: hfcl.id }) as never;
  const proposer = user('proposer', base.createdById, ['vendor:read', 'vendor:edit']);
  const legalUser = await prisma.user.findFirst({ select: { id: true } });
  const legal = user('legal', legalUser!.id, ['vendor:read', 'vendor:read_all']);
  const viewer = user('auditor', newId(), ['vendor:read', 'vendor:read_all']);

  const makeCase = (ref: string, mode: string, signatoryEmail: string | null) =>
    prisma.case.create({
      data: {
        id: newId(),
        ref,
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
        general: {
          create: {
            id: newId(),
            legalName: `${ref} Pvt Ltd`,
            agreementMode: mode,
            signatoryName: 'Asha Vendor',
            signatoryEmail,
          },
        },
        legalStage: {
          create: { id: newId(), status: 'approved', actionedById: legalUser!.id },
        },
      },
    });
  const status = async (id: string) =>
    (await prisma.caseAgreement.findUnique({ where: { caseId: id } }))?.status;

  try {
    // ---------- manual ----------
    const m = await makeCase('ZZAGR-M', 'manual', 'asha@example.com');
    await as(() => svc.startAfterLegal(legal, m.id));
    check(
      'manual: Legal approval asks for the signed agreement',
      (await status(m.id)) === 'awaiting_upload',
    );
    check(
      'manual: SAP cannot confirm yet',
      /not been uploaded/i.test(await err(() => svc.assertReadyForSap(m.id))),
    );
    check(
      'manual: the proposer sees the upload',
      (await as(() => svc.view(proposer, m.id))).canUpload,
    );
    check('manual: others do not', !(await as(() => svc.view(viewer, m.id))).canUpload);
    check(
      'manual: submitting without a file is refused',
      /upload the signed/i.test(await as(() => err(() => svc.submitSigned(proposer, m.id)))),
    );
    await documents.store({ id: base.createdById }, m.id, SIGNED_AGREEMENT_DOC_TYPE);
    check(
      'manual: someone else cannot submit it',
      /only the proposer/i.test(await as(() => err(() => svc.submitSigned(viewer, m.id)))),
    );
    await as(() => svc.submitSigned(proposer, m.id));
    check('manual: submitted -> signed', (await status(m.id)) === 'signed');
    check('manual: SAP may confirm', (await err(() => svc.assertReadyForSap(m.id))) === 'no error');

    // ---------- digital ----------
    const d = await makeCase('ZZAGR-D', 'digital', 'asha@example.com');
    await as(() => svc.startAfterLegal(legal, d.id));
    let v = await as(() => svc.view(proposer, d.id));
    check(
      'digital: sent for e-sign on Legal approval',
      v.status === 'sent' && esign.sent.length === 1,
    );
    check(
      'digital: three signers, vendor first',
      v.signers.length === 3 &&
        v.signers[0]?.role === 'vendor' &&
        v.signers[0]?.email === 'asha@example.com',
    );
    check(
      'digital: SAP cannot confirm yet',
      /not been signed/i.test(await err(() => svc.assertReadyForSap(d.id))),
    );
    esign.sign('fake-1', 2);
    v = await as(() => svc.view(proposer, d.id));
    check('digital: progress reads 2 of 3', v.signedCount === 2 && v.status === 'sent');
    check('digital: the proposer can send a reminder', v.canRemind && !v.canRetrigger);
    await as(() => svc.remind(proposer, d.id));
    check(
      'digital: the reminder goes only to who has not signed',
      JSON.stringify(esign.reminded.at(-1)) === '["legal"]',
    );
    check(
      'digital: a second reminder straight away is refused',
      /just sent/i.test(await as(() => err(() => svc.remind(proposer, d.id)))),
    );
    check(
      'digital: a viewer who is not proposer or Legal cannot chase',
      /only the proposer or legal/i.test(await as(() => err(() => svc.remind(viewer, d.id)))),
    );
    esign.st('fake-1').state = 'expired';
    v = await as(() => svc.view(proposer, d.id));
    check('digital: an expired link shows as expired', v.status === 'expired' && v.canRetrigger);
    check(
      'digital: reminding an expired link is refused',
      /no open e-sign/i.test(await as(() => err(() => svc.remind(proposer, d.id)))),
    );
    await as(() => svc.retrigger(legal, d.id));
    v = await as(() => svc.view(proposer, d.id));
    check(
      'digital: Legal re-sends -> new link, old one cancelled',
      v.status === 'sent' &&
        v.attempts === 2 &&
        esign.voided.includes('fake-1') &&
        v.signedCount === 0,
    );
    esign.sign('fake-2', 3);
    v = await as(() => svc.view(viewer, d.id));
    check('digital: all three signed -> signed', v.status === 'signed');
    check(
      'digital: the signed copy is stored on the case',
      v.documents.length === 1 && v.documents[0]?.status === 'CLEAN',
    );
    await as(() => svc.view(proposer, d.id));
    check(
      'digital: viewing again does not store it twice',
      (await prisma.document.count({
        where: { caseId: d.id, docType: SIGNED_AGREEMENT_DOC_TYPE },
      })) === 1,
    );
    check(
      'digital: SAP may confirm',
      (await err(() => svc.assertReadyForSap(d.id))) === 'no error',
    );

    // ---------- digital, no vendor email ----------
    const f = await makeCase('ZZAGR-F', 'digital', null);
    await as(() => svc.startAfterLegal(legal, f.id));
    v = await as(() => svc.view(proposer, f.id));
    check(
      'digital: no vendor email -> not sent, can be re-sent',
      v.status === 'failed' && v.canRetrigger,
    );
  } finally {
    await prisma.case.deleteMany({ where: { ref: { startsWith: 'ZZAGR-' } } });
    console.log(
      `\n${pass} passed, ${fail} failed; test cases left: ${await prisma.case.count({ where: { ref: { startsWith: 'ZZAGR-' } } })}`,
    );
    await prisma.$disconnect();
  }
}
main().catch((e: unknown) => {
  console.error(String(e).split('\n').slice(0, 12).join('\n'));
  process.exit(1);
});
