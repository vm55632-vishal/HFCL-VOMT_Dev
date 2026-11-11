/**
 * FCU due diligence: who conducts the address checks (the FCU team in-house, or an FCU vendor
 * agency the case is handed to) and the supporting documents each "Yes" answer needs.
 */
export const FCU_CONDUCTED_BY = ['inhouse', 'agency'] as const;
export type FcuConductedBy = (typeof FCU_CONDUCTED_BY)[number];

export const FCU_CONDUCTED_BY_LABELS: Record<FcuConductedBy, string> = {
  inhouse: 'In-house',
  agency: 'FCU vendor',
};

/** Proof uploaded for a residential address check answered "Yes". */
export const FCU_RESIDENTIAL_PROOF_DOC_TYPE = 'fcu_residential_proof';
/** Proof uploaded for an office address check answered "Yes". */
export const FCU_OFFICE_PROOF_DOC_TYPE = 'fcu_office_proof';

/** Where a case handed to an agency stands: with the agency, or answered and handed back. */
export type FcuAgencyStatus = 'assigned' | 'submitted';
