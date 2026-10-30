import { sanitiseRegistry, tradeNameFor } from './cases.service';

describe('sanitiseRegistry (data minimisation for reviewers)', () => {
  it('never exposes the full PAN number', () => {
    const pan = sanitiseRegistry('pan', { pan: 'ABCDE1234F', verified: true });
    expect(pan).not.toHaveProperty('pan');
    const msme = sanitiseRegistry('msme', {
      pan: 'ABCDE1234F',
      details: { udyamNumber: 'UDYAM-X' },
    });
    expect(msme).not.toHaveProperty('pan');
    expect(msme.details).toEqual({ udyamNumber: 'UDYAM-X' });
  });

  it('drops Aadhaar / DOB / gender from the PAN result but keeps the name and status', () => {
    const out = sanitiseRegistry('pan', {
      fields: {
        name: 'ACME LTD',
        panStatus: 'Active',
        aadhaarStatus: 'Linked',
        maskedAadhaar: 'XXXX XXXX 1234',
        dob: '01/01/1990',
        gender: 'M',
      },
    });
    expect(out.fields).toEqual({ name: 'ACME LTD', panStatus: 'Active', aadhaarStatus: 'Linked' });
  });

  it('masks the bank account and drops the bank reference / provider message', () => {
    const out = sanitiseRegistry('bank', {
      active: true,
      details: {
        accountNumber: '123456789012',
        holderName: 'ACME LTD',
        bankRRN: '99887766',
        message: 'raw provider response',
        ifsc: 'SBIN0001234',
      },
    });
    const details = out.details as Record<string, unknown>;
    expect(details.accountNumber).toBe('••••9012');
    expect(details).not.toHaveProperty('bankRRN');
    expect(details).not.toHaveProperty('message');
    expect(details.holderName).toBe('ACME LTD');
  });

  it('masks a bank profile captured without the details wrapper', () => {
    const out = sanitiseRegistry('bank', {
      accountNumber: '123456789012',
      ifsc: 'SBIN0001234',
      active: true,
      activeStatus: 'Yes',
      holderName: 'ACME LTD',
      bankRRN: '99887766',
      message: 'raw provider response',
    });
    expect(out).not.toHaveProperty('accountNumber');
    expect(out).not.toHaveProperty('bankRRN');
    expect(out).not.toHaveProperty('message');
    const details = out.details as Record<string, unknown>;
    expect(details.accountNumber).toBe('••••9012');
    expect(details.holderName).toBe('ACME LTD');
    expect(details.ifsc).toBe('SBIN0001234');
    expect(details.active).toBe(true);
  });

  it('leaves GST results intact', () => {
    const out = sanitiseRegistry('gst', { details: { gstStatus: 'Active', legalName: 'ACME' } });
    expect(out.details).toEqual({ gstStatus: 'Active', legalName: 'ACME' });
  });
});

describe('tradeNameFor (trade name stored on submit)', () => {
  it('uses the legal name when there is no GST', () => {
    expect(tradeNameFor({ legalName: 'ACME LTD' })).toBe('ACME LTD');
  });
  it('uses the legal name for a foreign vendor', () => {
    expect(tradeNameFor({ legalName: 'Globex GmbH', categoryKey: 'vendor_foreign_creditor' })).toBe(
      'Globex GmbH',
    );
  });
  it('keeps a trade name that was given', () => {
    expect(tradeNameFor({ legalName: 'ACME LTD', tradeName: 'Acme Motors' })).toBe('Acme Motors');
  });
  it('leaves it empty for a GST vendor without one', () => {
    expect(tradeNameFor({ legalName: 'ACME LTD', gstin: '27AAAPA1234A1Z5' })).toBeNull();
  });
});
