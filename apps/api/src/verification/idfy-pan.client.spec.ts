import type { AppConfig } from '@vop/config';
import { panCheckStatusOf } from '@vop/shared';
import { panCheckSchema } from './pan-verification.controller';
import { IdfyPanClient, isValidPanStatus, parsePanTask } from './idfy-pan.client';

const config = {
  idfy: { baseUrl: 'https://idfy.example.test', accountId: 'acct', apiKey: 'secret-key' },
} as unknown as AppConfig;

const done = (source_output: unknown) => [
  { request_id: 'r1', status: 'completed', result: { source_output } },
];
const good = {
  status: 'id_found',
  pan_status: 'Existing and Valid. PAN is Operative',
  name_match: true,
  dob_match: true,
  aadhaar_seeding_status: true,
};

describe('IdfyPanClient', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  it('sends the PAN, name and date in the documented shape, with the credentials as headers', async () => {
    const calls: [string, RequestInit][] = [];
    global.fetch = ((url: string, init: RequestInit) => {
      calls.push([url, init]);
      return Promise.resolve(new Response(JSON.stringify({ request_id: 'r1' }), { status: 202 }));
    }) as unknown as typeof fetch;
    const id = await new IdfyPanClient(config).submit('task-1', {
      pan: 'ABCPE1234F',
      name: 'TEST PERSON',
      dob: '1980-04-15',
    });
    expect(id).toBe('r1');
    const [url, init] = calls[0]!;
    expect(url).toBe('https://idfy.example.test/v3/tasks/async/verify_with_source/ind_pan');
    expect(init.headers).toMatchObject({ 'account-id': 'acct', 'api-key': 'secret-key' });
    expect(JSON.parse(init.body as string)).toMatchObject({
      task_id: 'task-1',
      data: { id_number: 'ABCPE1234F', full_name: 'TEST PERSON', dob: '1980-04-15' },
    });
  });

  it('reports rejected credentials without exposing the key or the response body', async () => {
    global.fetch = (() =>
      Promise.resolve(new Response('bad key secret-key', { status: 401 }))) as typeof fetch;
    const call = new IdfyPanClient(config).fetchResult('r1');
    await expect(call).rejects.toThrow(/rejected our credentials/);
    await expect(call).rejects.not.toThrow(/secret-key/);
  });
});

describe('parsePanTask', () => {
  it('reads a completed task', () => {
    expect(parsePanTask(done(good), 'r1')).toMatchObject({
      state: 'completed',
      outcome: { panValid: true, nameMatch: true, dobMatch: true, aadhaarStatus: 'Linked' },
    });
  });

  it('keeps waiting while the task is queued, running or not listed yet', () => {
    expect(parsePanTask([{ request_id: 'r1', status: 'in_progress' }], 'r1').state).toBe(
      'in_progress',
    );
    expect(parsePanTask([], 'r1').state).toBe('in_progress');
  });

  it("never uses another request's task", () => {
    expect(parsePanTask([{ ...done(good)[0], request_id: 'other' }], 'r1').state).toBe(
      'in_progress',
    );
  });

  it('fails closed when a finished task lacks an expected field', () => {
    for (const key of ['pan_status', 'name_match', 'dob_match'] as const) {
      const { [key]: _omit, ...rest } = good;
      expect(parsePanTask(done(rest), 'r1').state).toBe('failed');
    }
    expect(parsePanTask(done({ ...good, name_match: 'true' }), 'r1').state).toBe('failed');
    expect(parsePanTask(done(undefined), 'r1').state).toBe('failed');
  });

  it('treats a PAN that was not found as not valid', () => {
    expect(parsePanTask(done({ status: 'id_not_found' }), 'r1')).toMatchObject({
      state: 'completed',
      outcome: { panValid: false },
    });
  });
});

describe('PAN outcome', () => {
  it('reads the PAN status text', () => {
    expect(isValidPanStatus('Existing and Valid. PAN is Operative')).toBe(true);
    for (const s of ['Invalid PAN', 'Not Valid', 'Fake PAN', 'Deleted', 'Deactivated', '']) {
      expect(isValidPanStatus(s)).toBe(false);
    }
  });

  it('is verified only when the PAN, name and date all agree', () => {
    const s = (panValid: boolean, nameMatch: boolean, dobMatch: boolean) =>
      panCheckStatusOf({ panValid, nameMatch, dobMatch });
    expect(s(true, true, true)).toBe('verified');
    expect(s(true, true, false)).toBe('partially_matched');
    expect(s(true, false, true)).toBe('partially_matched');
    expect(s(true, false, false)).toBe('failed');
    expect(s(false, true, true)).toBe('failed');
  });

  it('requires a well-formed PAN, a name and a real past date', () => {
    const ok = { pan: 'abcpe1234f', name: 'Test Person', dob: '1980-04-15' };
    expect(panCheckSchema.parse(ok).pan).toBe('ABCPE1234F');
    for (const bad of [
      { pan: 'ABC' },
      { name: ' ' },
      { dob: '15-04-1980' },
      { dob: '1980-02-31' },
      { dob: '2999-01-01' },
    ]) {
      expect(panCheckSchema.safeParse({ ...ok, ...bad }).success).toBe(false);
    }
  });
});
