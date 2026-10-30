import { validatePan } from './pan';
import { validateGstin, gstinCheckDigit } from './gstin';
import { validateIfsc } from './ifsc';
import { validateSwift } from './swift';
import { validateContactNumber } from './phone';
import { EntityType } from '../types';

// A GSTIN built from a known PAN with a correct check digit, for deterministic tests.
// PAN: AAACA1234A → GSTIN state 27 (Maharashtra), entity 1, Z, computed check digit.
const PAN = 'AAACA1234A';
const gstinBody = `27${PAN}1Z`; // 14 chars once we append the check digit
const GSTIN = gstinBody + gstinCheckDigit(gstinBody);

describe('validatePan', () => {
  it('accepts a well-formed PAN and derives holder type', () => {
    const r = validatePan('aaaca1234a');
    expect(r.valid).toBe(true);
    expect(r.pan).toBe('AAACA1234A');
    expect(r.holderTypeChar).toBe('C');
    expect(r.suggestedEntity).toBe(EntityType.PrivateLimited);
  });

  it('rejects a malformed PAN', () => {
    expect(validatePan('ABC123').valid).toBe(false);
    expect(validatePan('AAACA1234').valid).toBe(false);
  });
});

describe('validateGstin', () => {
  it('accepts a GSTIN with a valid state code, embedded PAN and check digit', () => {
    const r = validateGstin(GSTIN);
    expect(r.valid).toBe(true);
    expect(r.stateCode).toBe('27');
    expect(r.embeddedPan).toBe(PAN);
  });

  it('detects a wrong check digit', () => {
    const bad = GSTIN.slice(0, 14) + (GSTIN.slice(14) === 'A' ? 'B' : 'A');
    const r = validateGstin(bad);
    expect(r.valid).toBe(false);
    expect(r.errors.join(' ')).toMatch(/check digit/i);
  });

  it('cross-checks the embedded PAN against the vendor PAN', () => {
    expect(validateGstin(GSTIN, PAN).panMatches).toBe(true);
    const r = validateGstin(GSTIN, 'ZZZZZ9999Z');
    expect(r.panMatches).toBe(false);
    expect(r.valid).toBe(false);
  });

  it('rejects an invalid state code', () => {
    const badState = '00' + GSTIN.slice(2);
    // recompute the format still matches; state code 00 is invalid
    expect(validateGstin(badState).errors.join(' ')).toMatch(/state code/i);
  });
});

describe('validateIfsc', () => {
  it('accepts a valid IFSC and splits bank/branch', () => {
    const r = validateIfsc('hdfc0001234');
    expect(r.valid).toBe(true);
    expect(r.bankCode).toBe('HDFC');
    expect(r.branchCode).toBe('001234');
  });

  it('rejects an IFSC without the mandatory 0 in position 5', () => {
    expect(validateIfsc('HDFC1001234').valid).toBe(false);
  });
});

describe('validateSwift', () => {
  it('accepts 8 and 11 character codes, in any case', () => {
    expect(validateSwift('DEUTDEFF').valid).toBe(true);
    expect(validateSwift('deutdeff500').swift).toBe('DEUTDEFF500');
  });
  it('rejects other lengths and characters', () => {
    expect(validateSwift('DEUTDEF').valid).toBe(false);
    expect(validateSwift('DEUTDEFF50').valid).toBe(false);
    expect(validateSwift('1EUTDEFF').valid).toBe(false);
  });
});

describe('validateContactNumber', () => {
  it('needs a 10-digit Indian mobile for a domestic vendor', () => {
    expect(validateContactNumber('9876543210', false).valid).toBe(true);
    expect(validateContactNumber('+44 20 7946 0958', false).valid).toBe(false);
  });
  it('accepts an international number for a foreign vendor', () => {
    expect(validateContactNumber('+44 20 7946 0958', true).valid).toBe(true);
    expect(validateContactNumber('+1-415-555-0132', true).valid).toBe(true);
    expect(validateContactNumber('9876543210', true).valid).toBe(true);
  });
  it('rejects letters and wrong lengths for a foreign vendor', () => {
    expect(validateContactNumber('+44 ABC', true).valid).toBe(false);
    expect(validateContactNumber('+12345', true).valid).toBe(false);
    expect(validateContactNumber('+1234567890123456', true).valid).toBe(false);
  });
});
