/**
 * Executing the vendor agreement once Legal approves it.
 * - Manual signature: the proposer uploads the signed agreement and submits it.
 * - Digital signature: the agreement is sent for e-sign to three signers; the signed copy comes
 *   back into the case when all of them have signed.
 * SAP confirmation waits until the agreement is signed.
 */

/** Where the agreement stands. */
export const AGREEMENT_STATUSES = [
  /** Manual: waiting for the proposer to upload the signed agreement. */
  'awaiting_upload',
  /** Digital: sent for e-sign, not everyone has signed yet. */
  'sent',
  /** Digital: the signing link expired before everyone signed. */
  'expired',
  /** Digital: a signer declined to sign. */
  'declined',
  /** Digital: the e-sign request could not be sent (e.g. no signatory email). */
  'failed',
  /** Signed (uploaded, or every e-sign signer signed). */
  'signed',
] as const;
export type AgreementStatus = (typeof AGREEMENT_STATUSES)[number];

/** The three people who e-sign the agreement, in signing order. */
export const AGREEMENT_SIGNER_ROLES = ['vendor', 'business', 'legal'] as const;
export type AgreementSignerRole = (typeof AGREEMENT_SIGNER_ROLES)[number];

export const AGREEMENT_SIGNER_LABELS: Record<AgreementSignerRole, string> = {
  vendor: 'Vendor authorised signatory',
  business: 'Business owner (proposer)',
  legal: 'Legal',
};

export type AgreementSignerStatus = 'pending' | 'signed' | 'declined';

export interface AgreementSigner {
  role: AgreementSignerRole;
  name: string;
  email: string;
  status: AgreementSignerStatus;
  signedAt: string | null;
}

/** Whether a vendor agreement is part of this case at all. */
export function agreementApplies(c: {
  foreign: boolean;
  signAgreement?: string | null;
  agreementMode?: string | null;
}): boolean {
  if (c.foreign && c.signAgreement !== 'yes') return false;
  return c.agreementMode === 'digital' || c.agreementMode === 'manual';
}
