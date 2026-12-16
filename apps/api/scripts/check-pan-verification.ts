/**
 * PAN verification against a real database and a fake IDfy server on localhost: start, poll,
 * outcomes, no duplicate calls, encrypted records, ownership, and the submit gate.
 * IDfy itself is never called. Rows it creates are always deleted again.
 * Run: corepack pnpm --filter @vop/api check:pan
 */
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { AppConfig } from '@vop/config';
import { newId } from '@vop/shared';
import { PrismaService } from '../src/prisma/prisma.service';
import { requestContext } from '../src/common/context';
import { BlindIndexService } from '../src/crypto/blind-index.service';
import { IdfyPanClient } from '../src/verification/idfy-pan.client';
import { PanCheckService } from '../src/verification/pan-check.service';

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

// The fake IDfy: the name decides the answer; the first poll always says "in progress".
const posts: string[] = [];
const tasks = new Map<string, { name: string; polls: number }>();
const server = createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    res.setHeader('content-type', 'application/json');
    if (req.method === 'POST') {
      const { data } = JSON.parse(body) as { data: { full_name: string } };
      const id = `req-${posts.length + 1}`;
      posts.push(data.full_name);
      if (data.full_name === 'DOWN') {
        res.statusCode = 500;
        return res.end('{}');
      }
      tasks.set(id, { name: data.full_name, polls: 0 });
      return res.end(JSON.stringify({ request_id: id }));
    }
    const id = new URL(req.url!, 'http://x').searchParams.get('request_id')!;
    const t = tasks.get(id)!;
    t.polls += 1;
    if (t.polls === 1 || t.name === 'SLOW') {
      return res.end(JSON.stringify([{ request_id: id, status: 'in_progress' }]));
    }
    const source_output = {
      status: 'id_found',
      pan_status: t.name === 'BAD' ? 'Invalid PAN' : 'Existing and Valid',
      name_match: t.name !== 'WRONG NAME' && t.name !== 'BAD',
      dob_match: t.name !== 'BAD',
    };
    res.end(JSON.stringify([{ request_id: id, status: 'completed', result: { source_output } }]));
  });
});

async function main() {
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const prisma = new PrismaService();
  const config = {
    crypto: { blindIndexKey: 'check-pan-blind-index-key' },
    idfy: {
      baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      accountId: 'test',
      apiKey: 'test',
    },
  } as unknown as AppConfig;
  const audits: { action: string; entityId?: string; detail?: unknown }[] = [];
  const cached: unknown[] = [];
  const blind = new BlindIndexService(config);
  // Reversible stand-in for envelope encryption, so the check needs no key service.
  const crypto = {
    encryptToString: async (v: string) => 'enc:' + Buffer.from(v).toString('base64'),
    decryptFromString: async (v: string) => Buffer.from(v.slice(4), 'base64').toString(),
  };
  const svc = new PanCheckService(
    prisma,
    new IdfyPanClient(config),
    { gstinsForPan: async () => [{ gstin: '27ABCPE1234F1Z5' }] } as never,
    crypto as never,
    blind,
    { set: async (...a: unknown[]) => void cached.push(a) } as never,
    { append: async (a: never) => void audits.push(a) } as never,
  );
  const hfcl = await prisma.entity.findUniqueOrThrow({ where: { code: 'HFCL' } });
  const hhfl = await prisma.entity.findUniqueOrThrow({ where: { code: 'HHFL' } });
  const inEntity = <T>(entityId: string, fn: () => Promise<T>) =>
    requestContext.run({ correlationId: 'pan', entityScope: entityId }, async () => await fn());
  const as = <T>(fn: () => Promise<T>) => inEntity(hfcl.id, fn);
  const me = { id: newId(), entityId: hfcl.id } as never;
  const other = { id: newId(), entityId: hfcl.id } as never;
  const userIds = [(me as { id: string }).id, (other as { id: string }).id];
  const pan = 'ZZZPZ9999Z';
  const input = (name: string) => ({ pan, name, dob: '1980-04-15' });
  const finishCheck = async (id: string) => {
    await as(() => svc.get(me, id));
    return as(() => svc.get(me, id));
  };
  const caseId = newId();

  try {
    const a = await as(() => svc.start(me, input('Good Person')));
    check('a new check is in progress', a.status === 'in_progress');
    const again = await as(() => svc.start(me, input('  good   PERSON ')));
    check('clicking again returns the same check', again.id === a.id && posts.length === 1);
    check(
      'the same PAN with other details waits for the running check',
      /already being verified/.test(
        await err(() => as(() => svc.start(me, input('Someone Else')))),
      ),
    );
    check(
      'another user cannot read the check',
      /not found/.test(await err(() => as(() => svc.get(other, a.id)))),
    );
    check(
      'another company cannot read the check',
      /not found/.test(await err(() => inEntity(hhfl.id, () => svc.get(me, a.id)))),
    );
    const v = await finishCheck(a.id);
    check('PAN, name and date agree: verified', v.status === 'verified' && v.verified);
    check('the GSTINs on the PAN come with it', v.gstins?.length === 1);
    check('the verified result is kept for the case', cached.length === 1);
    const reuse = await as(() => svc.start(me, input('Good Person')));
    check('verified details are not sent again', reuse.verified && posts.length === 1);

    const row = await as(() => prisma.panVerification.findFirstOrThrow({ where: { id: a.id } }));
    check(
      'inputs, response, status and times are stored',
      !!row.inputEnc && !!row.responseEnc && row.status === 'verified' && !!row.completedAt,
    );
    check(
      'no readable PAN or name in the record or the audit entries',
      !/ZZZPZ9999Z|good person/i.test(JSON.stringify(row) + JSON.stringify(audits)),
    );
    check(
      'request and result are audited once each',
      audits.map((x) => x.action).join() === 'pan.verify.request,pan.verify.result',
    );

    const p = await finishCheck((await as(() => svc.start(me, input('WRONG NAME')))).id);
    check(
      'only the date matches: partially matched, not verified',
      p.status === 'partially_matched' && !p.verified && /name does not/.test(p.message ?? ''),
    );
    const b = await finishCheck((await as(() => svc.start(me, input('BAD')))).id);
    check('an invalid PAN: failed', b.status === 'failed' && /not valid/.test(b.message ?? ''));
    const d = await as(() => svc.start(me, input('DOWN')));
    check('IDfy unavailable: failed with a message', d.status === 'failed' && !!d.message);

    const before = posts.length;
    const both = await Promise.allSettled(
      [1, 2, 3].map(() => as(() => svc.start(me, input('SLOW')))),
    );
    const ids = new Set(both.flatMap((r) => (r.status === 'fulfilled' ? [r.value.id] : [])));
    check('three clicks at once make one IDfy call', posts.length === before + 1 && ids.size === 1);
    const slowId = [...ids][0]!;
    await as(() =>
      prisma.panVerification.updateMany({
        where: { id: slowId },
        data: { requestedAt: new Date(Date.now() - 5 * 60_000) },
      }),
    );
    const late = await as(() => svc.get(me, slowId));
    check('no answer in time: failed', late.status === 'failed' && /in time/.test(late.message!));

    // Submit gate, on a temporary draft.
    const base = await prisma.case.findFirstOrThrow({
      where: { entityId: hfcl.id },
      select: { workflowKey: true, workflowVersion: true, createdById: true },
    });
    await prisma.case.create({
      data: {
        id: caseId,
        ref: 'ZZPAN-1',
        entityId: hfcl.id,
        categoryKey: 'it_vendor',
        workflowKey: base.workflowKey,
        workflowVersion: base.workflowVersion,
        stage: 'draft',
        tier: 'low',
        riskScore: 0,
        createdById: base.createdById,
        general: { create: { id: newId(), legalName: 'ZZ PAN TEST', justification: '', spend: 0 } },
      },
    });
    const gate = (name: string, dob = '1980-04-15', p2: string | undefined = pan) =>
      err(() =>
        as(() => svc.assertForSubmit(caseId, { pan: p2, panHolderName: name, panDob: dob }, false)),
      );
    check('a verified PAN can be submitted', (await gate('Good Person')) === 'no error');
    check('a partially matched one cannot', /Verify/.test(await gate('WRONG NAME')));
    check('a changed date cannot', /Verify/.test(await gate('Good Person', '1981-04-15')));
    check(
      'a masked PAN on a draft cannot',
      /Verify/.test(await gate('Good Person', undefined, '••••••••••')),
    );
    await prisma.case.update({ where: { id: caseId }, data: { stage: 'review' } });
    check(
      'a sent-back case with its PAN unchanged is not checked again',
      (await gate('', '', '••••••••••')) === 'no error',
    );
    check(
      'a sent-back case with a new PAN is',
      /Verify/.test(await gate('X', '1980-04-15', 'ZZZPZ8888Z')),
    );
  } finally {
    await prisma.case.deleteMany({ where: { id: caseId } });
    await prisma.panVerification.deleteMany({ where: { requestedById: { in: userIds } } });
    const left = await prisma.panVerification.count({ where: { requestedById: { in: userIds } } });
    console.log(`\n${pass} passed, ${fail} failed; test rows left: ${left}`);
    await prisma.$disconnect();
    server.close();
  }
  process.exit(fail ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
