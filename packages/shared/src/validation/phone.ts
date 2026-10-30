// Indian mobile: ten digits starting 6-9.
export const INDIAN_MOBILE_RE = /^[6-9]\d{9}$/;
// International contact number: optional "+", then digits with optional spaces or hyphens.
export const INTL_PHONE_RE = /^\+?\d[\d -]*\d$/;

/**
 * A signatory's contact number: a 10-digit Indian mobile, or for a foreign vendor any
 * international number of 7 to 15 digits (E.164 length), e.g. "+44 20 7946 0958".
 */
export function validateContactNumber(
  input: string,
  foreign: boolean,
): { valid: boolean; error?: string } {
  const v = (input || '').trim();
  if (!foreign) {
    return INDIAN_MOBILE_RE.test(v)
      ? { valid: true }
      : { valid: false, error: 'Enter a valid 10-digit Indian mobile number.' };
  }
  const digits = v.replace(/\D/g, '').length;
  return INTL_PHONE_RE.test(v) && digits >= 7 && digits <= 15
    ? { valid: true }
    : {
        valid: false,
        error: 'Enter a valid contact number with country code, e.g. +44 20 7946 0958.',
      };
}
