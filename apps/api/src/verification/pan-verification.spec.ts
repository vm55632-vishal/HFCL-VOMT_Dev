import type { AppConfig } from '@vop/config';
import { PanVerificationService } from './pan-verification.service';

const config = {
  panVerify: {
    enabled: true,
    baseUrl: 'https://provider.example.test',
    gstServiceTypeId: '12',
    gstVerifyServiceTypeId: '30',
    token: undefined,
  },
} as unknown as AppConfig;

const prisma = { integrationToken: { findUnique: async () => ({ token: 'stored-token' }) } };

function service() {
  const noCache = { get: async () => null, set: async () => undefined };
  return new PanVerificationService(config, prisma as never, noCache as never);
}

const reply = (body: unknown) =>
  Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));

describe('PanVerificationService (EY lookups)', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  it('reports a provider error that arrives inside an HTTP 200, instead of calling it a record', async () => {
    global.fetch = (() =>
      reply({
        response: {
          body: {
            statusCode: 425,
            statusMsg: 'Something went wrong',
            data: { message: [{ code: 401, message: 'IP not whitelisted' }] },
          },
        },
      })) as typeof fetch;
    const r = await service().verifyGstin('27ABCDE1234F1Z5');
    expect(r.verified).toBe(false);
    expect(r.message).toMatch(/not whitelisted/i);
    expect(r.details).toBeUndefined();
  });

  it('lists the GSTINs registered on a PAN', async () => {
    global.fetch = (() =>
      reply({
        response: { body: { data: [{ gstin: '27ABCDE1234F1Z5', authStatus: 'Active' }] } },
      })) as typeof fetch;
    expect(await service().gstinsForPan('ABCDE1234F')).toEqual([
      { gstin: '27ABCDE1234F1Z5', authStatus: 'Active' },
    ]);
  });

  it('never throws when the GSTIN list cannot be fetched', async () => {
    global.fetch = (() => Promise.reject(new Error('down'))) as typeof fetch;
    expect(await service().gstinsForPan('ABCDE1234F')).toBeUndefined();
  });
});
