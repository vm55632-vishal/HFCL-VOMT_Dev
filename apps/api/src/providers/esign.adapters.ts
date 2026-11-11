import type { ESignEnvelope, ESignProvider, ESignStatus } from './contracts';

/** How long the mock waits between one signer and the next. */
const MOCK_SIGN_STEP_MS = 20_000;
/** Signing links of a real envelope last this long in the mock. */
const MOCK_LINK_DAYS = 7;
/**
 * Words in the case reference or title that change the mock's behaviour, so every path can be
 * tried: "expire" — only the first signer signs and the link expires after a minute;
 * "decline" — the vendor declines.
 */
const MOCK_EXPIRE_MARKER = 'expire';
const MOCK_DECLINE_MARKER = 'decline';
const MOCK_EXPIRE_MS = 60_000;

/** The smallest valid PDF, standing in for the signed agreement. */
function mockPdf(caseRef: string): Buffer {
  const text = `Signed vendor agreement ${caseRef} (mock e-sign)`.replace(/[()\\]/g, '');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${text.length + 40} >>\nstream\nBT /F1 14 Tf 60 780 Td (${text}) Tj ET\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let body = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(body.length);
    body += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = body.length;
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) body += `${String(off).padStart(10, '0')} 00000 n \n`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}

interface MockEnvelope {
  caseRef: string;
  sentAt: number;
  expiresAt: number;
  keys: string[];
  outcome: 'sign' | 'expire' | 'decline';
}

/**
 * Deterministic stand-in for the e-sign provider: no network, nothing is emailed. Signers sign one
 * after another, a few seconds apart, so the progress can be watched on the case page.
 * Stateless: everything is carried in the envelope reference, so an API restart loses nothing.
 */
export class MockESignProvider implements ESignProvider {
  readonly name = 'mock';

  private encode(e: MockEnvelope): string {
    return `mock-esign:${Buffer.from(JSON.stringify(e)).toString('base64url')}`;
  }
  private decode(ref: string): MockEnvelope | null {
    try {
      return JSON.parse(
        Buffer.from(ref.replace(/^mock-esign:/, ''), 'base64url').toString(),
      ) as MockEnvelope;
    } catch {
      return null;
    }
  }

  send(input: {
    caseRef: string;
    title: string;
    invitees: { key: string }[];
  }): Promise<ESignEnvelope> {
    const now = Date.now();
    const marker = `${input.caseRef} ${input.title}`.toLowerCase();
    const outcome = marker.includes(MOCK_EXPIRE_MARKER)
      ? 'expire'
      : marker.includes(MOCK_DECLINE_MARKER)
        ? 'decline'
        : 'sign';
    const expiresAt = outcome === 'expire' ? now + MOCK_EXPIRE_MS : now + MOCK_LINK_DAYS * 864e5;
    const ref = this.encode({
      caseRef: input.caseRef,
      sentAt: now,
      expiresAt,
      keys: input.invitees.map((i) => i.key),
      outcome,
    });
    return Promise.resolve({ ref, expiresAt: new Date(expiresAt) });
  }

  status(ref: string): Promise<ESignStatus> {
    const e = this.decode(ref);
    if (!e) return Promise.resolve({ state: 'expired', signers: [] });
    const now = Date.now();
    // How many have signed by now (in order); "expire" stops after the first one.
    const due = Math.floor((now - e.sentAt) / MOCK_SIGN_STEP_MS);
    const signedCount = Math.min(e.outcome === 'expire' ? 1 : e.keys.length, due);
    const declined = e.outcome === 'decline' && due >= 1;
    const signers = e.keys.map((key, i) => {
      if (declined && i === 0) return { key, status: 'declined' as const };
      if (!declined && i < signedCount)
        return {
          key,
          status: 'signed' as const,
          signedAt: new Date(e.sentAt + (i + 1) * MOCK_SIGN_STEP_MS),
        };
      return { key, status: 'pending' as const };
    });
    const state = declined
      ? 'declined'
      : signedCount === e.keys.length
        ? 'completed'
        : now > e.expiresAt
          ? 'expired'
          : 'sent';
    return Promise.resolve({ state, signers });
  }

  remind(): Promise<void> {
    return Promise.resolve();
  }

  /** Nothing to cancel: a replaced envelope is simply no longer read. */
  void(): Promise<void> {
    return Promise.resolve();
  }

  signedDocument(ref: string): Promise<{ filename: string; content: Buffer }> {
    const caseRef = this.decode(ref)?.caseRef ?? 'agreement';
    return Promise.resolve({
      filename: `${caseRef}-signed-agreement.pdf`,
      content: mockPdf(caseRef),
    });
  }
}

/**
 * Placeholder for the live e-sign provider.
 * TODO: implement against the chosen provider's documented API (envelope create, status or
 * webhook, reminder, void, signed-document download) once it and sandbox credentials are
 * confirmed. Do not invent the contract.
 */
export class NotImplementedESign implements ESignProvider {
  readonly name = 'e-sign (not implemented)';
  private fail<T>(): Promise<T> {
    return Promise.reject(new Error('The e-sign provider is not configured yet (stub).'));
  }
  send(): Promise<ESignEnvelope> {
    return this.fail();
  }
  status(): Promise<ESignStatus> {
    return this.fail();
  }
  remind(): Promise<void> {
    return this.fail();
  }
  void(): Promise<void> {
    return this.fail();
  }
  signedDocument(): Promise<{ filename: string; content: Buffer }> {
    return this.fail();
  }
}
