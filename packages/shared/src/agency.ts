/**
 * Agency details: asked in the questionnaire for collection agencies (category Vendor Collection).
 * The dropdown options come from the dropdown master table (`dropdown_option`), managed by admins
 * like the vendor categories; the lists are named here.
 */

/** Dropdown lists kept in the dropdown master table, with their admin-facing names. */
export const DROPDOWN_LISTS = {
  loan_product: 'Loan product',
  bucket: 'Bucket(s)',
  related_party: 'Related to Hero FinCorp / Hero group company',
  appointed_for: 'Agency appointed for',
  agency_product: 'Products',
} as const;
export type DropdownList = keyof typeof DROPDOWN_LISTS;
export const DROPDOWN_LIST_KEYS = Object.keys(DROPDOWN_LISTS) as DropdownList[];
export const isDropdownList = (v: unknown): v is DropdownList =>
  typeof v === 'string' && v in DROPDOWN_LISTS;

/** The category whose cases are asked the agency details. */
export const AGENCY_CATEGORY_KEY = 'vendor_collection';
export const categoryHasAgencyDetails = (categoryKey?: string | null): boolean =>
  categoryKey === AGENCY_CATEGORY_KEY;

/** What the trade references are called: "Agency References" for a collection agency. */
export const referencesTitle = (categoryKey?: string | null): string =>
  categoryHasAgencyDetails(categoryKey) ? 'Agency References' : 'References';

/** References given by the agency: a required grid (at least one row, every column filled). */
export const AGENCY_REFERENCES_TITLE = 'Reference given by agency';
export const AGENCY_REFERENCE_LABELS = {
  name: 'Name of the reference',
  occupation: 'Occupation',
  company: 'Company name',
  phone: 'Phone no.',
  feedback: 'Feedback',
} as const;
export type AgencyReferenceField = keyof typeof AGENCY_REFERENCE_LABELS;
export const AGENCY_REFERENCE_FIELDS = Object.keys(
  AGENCY_REFERENCE_LABELS,
) as AgencyReferenceField[];
export type AgencyReference = Record<AgencyReferenceField, string>;
/** Longest value per column. */
export const AGENCY_REFERENCE_MAX: Record<AgencyReferenceField, number> = {
  name: 200,
  occupation: 200,
  company: 200,
  phone: 30,
  feedback: 1000,
};
export const AGENCY_REFERENCES_MIN = 1;
export const AGENCY_REFERENCES_MAX = 10;

/** Multi-select agency fields and the list each one draws from. */
export const AGENCY_MULTI_FIELDS = {
  agencyLoanProducts: 'loan_product',
  agencyBuckets: 'bucket',
  agencyProducts: 'agency_product',
} as const satisfies Record<string, DropdownList>;

/** Single-choice agency dropdowns and the list each one draws from. */
export const AGENCY_SINGLE_FIELDS = {
  agencyRelatedParty: 'related_party',
  agencyAppointedFor: 'appointed_for',
} as const satisfies Record<string, DropdownList>;

/** Free-text agency fields. */
export const AGENCY_TEXT_FIELDS = [
  'agencyOtherBusiness',
  'agencyReason',
  'agencyTargets',
  'agencyLocations',
] as const;

/** Every agency field, with the label the form and the detail views use. */
export const AGENCY_FIELD_LABELS = {
  agencyLoanProducts: 'Loan product',
  agencyBuckets: 'Bucket(s)',
  agencyRelatedParty: 'Is the agency related to Hero FinCorp or any group company of Hero?',
  agencyOtherBusiness: 'Any other business handled by the agency (details)',
  agencyAdditional: 'Is it an additional / replacement agency?',
  agencyAppointedFor: 'Agency appointed for',
  agencyReason: 'Comment: the reason for appointing the agency',
  agencyTargets: 'Plan / targets given to the agency',
  agencyLocations: 'Location(s) to be handled',
  agencyProducts: 'Products',
} as const;
export type AgencyField = keyof typeof AGENCY_FIELD_LABELS;

/** Infrastructure of the agency: whole-number counts, grouped as the form shows them. */
export const AGENCY_INFRA_GROUPS = [
  {
    label: 'A) Manpower in agency',
    fields: ['agencyManagers', 'agencyTelecallers', 'agencyCollectors', 'agencyBackOffice'],
  },
  { label: 'B) Computers', fields: ['agencyComputers'] },
  { label: 'C) No. of telephone lines', fields: ['agencyPhoneLines'] },
  { label: 'D) Fax', fields: ['agencyFax'] },
  { label: 'E) Vehicles for operation', fields: ['agencyVehicles'] },
] as const;
export const AGENCY_INFRA_LABELS = {
  agencyManagers: 'Managers',
  agencyTelecallers: 'Telecallers',
  agencyCollectors: 'Collectors',
  agencyBackOffice: 'Back office',
  agencyComputers: 'Computers',
  agencyPhoneLines: 'No. of telephone lines',
  agencyFax: 'Fax',
  agencyVehicles: 'Vehicles for operation',
} as const;
export type AgencyInfraCount = keyof typeof AGENCY_INFRA_LABELS;
export const AGENCY_INFRA_COUNTS = Object.keys(AGENCY_INFRA_LABELS) as AgencyInfraCount[];
export const AGENCY_INVEST_LABEL = 'F) Can the agency invest further in the systems we require?';
/** Highest count accepted for an infrastructure field. */
export const AGENCY_COUNT_MAX = 100_000;

/** DCA analysis: what the visit to the debt collection agency found (free text). */
export const AGENCY_DCA_LABELS = {
  agencyDcaPersonMet: 'A) Person met during the visit',
  agencyDcaStayingSince: 'B) Staying at the given address since',
  agencyDcaOwnership: 'C) Rented / self-owned',
  agencyDcaPermanentAddress: 'D) Permanent address',
  agencyDcaOrgProcess: "E) Describe the DCA's organisation structure and process for collection",
} as const;
export type AgencyDcaField = keyof typeof AGENCY_DCA_LABELS;
export const AGENCY_DCA_FIELDS = Object.keys(AGENCY_DCA_LABELS) as AgencyDcaField[];

/**
 * Product-wise DCA performance and deficiency indicators: one whole-number percentage per
 * indicator (row) and bucket (column). Field names are `agencyPerf<Row><Bucket>`.
 */
export const AGENCY_PERF_BUCKETS = [
  { key: '1to2', label: 'Bucket 1-2' },
  { key: '3to6', label: 'Bucket 3-6' },
  { key: '6to12', label: 'Bucket 6-12' },
  { key: '12plus', label: 'Bucket 12+' },
] as const;
export const AGENCY_PERF_ROWS = [
  { key: 'Efficiency', label: 'Efficiency rate' },
  { key: 'Settlement', label: 'Settlement rate' },
  { key: 'Turnover', label: 'Turnover % (collected / roll forward / roll back)' },
] as const;
export type AgencyPerfField =
  `agencyPerf${(typeof AGENCY_PERF_ROWS)[number]['key']}${(typeof AGENCY_PERF_BUCKETS)[number]['key']}`;
export const agencyPerfField = (
  row: (typeof AGENCY_PERF_ROWS)[number],
  bucket: (typeof AGENCY_PERF_BUCKETS)[number],
): AgencyPerfField => `agencyPerf${row.key}${bucket.key}`;
export const AGENCY_PERF_FIELDS: AgencyPerfField[] = AGENCY_PERF_ROWS.flatMap((r) =>
  AGENCY_PERF_BUCKETS.map((b) => agencyPerfField(r, b)),
);
export const AGENCY_PERF_LABELS = Object.fromEntries(
  AGENCY_PERF_ROWS.flatMap((r) =>
    AGENCY_PERF_BUCKETS.map((b) => [agencyPerfField(r, b), `${r.label}, ${b.label}`]),
  ),
) as Record<AgencyPerfField, string>;
export const AGENCY_PERF_TITLE = "Product-wise DCA's performance and deficiency indicators";
/** Every whole-number agency field (infrastructure counts and performance rates). */
export const AGENCY_NUMBER_FIELDS: (AgencyInfraCount | AgencyPerfField)[] = [
  ...AGENCY_INFRA_COUNTS,
  ...AGENCY_PERF_FIELDS,
];

/** Longest text a free-text agency field may hold. */
export const AGENCY_TEXT_MAX = 1000;
