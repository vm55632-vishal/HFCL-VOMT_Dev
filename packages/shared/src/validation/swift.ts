// SWIFT / BIC (ISO 9362): four letters (bank), two letters (country), two alphanumerics
// (location), then an optional three-character branch code.
export const SWIFT_RE = /^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/;

export interface SwiftResult {
  valid: boolean;
  swift?: string;
  errors: string[];
}

/** Validate a SWIFT / BIC code format offline (8 or 11 characters). */
export function validateSwift(input: string): SwiftResult {
  const swift = (input || '').trim().toUpperCase();
  if (!SWIFT_RE.test(swift)) {
    return {
      valid: false,
      errors: ['SWIFT code must be 8 or 11 characters (e.g. DEUTDEFF or DEUTDEFF500).'],
    };
  }
  return { valid: true, swift, errors: [] };
}
