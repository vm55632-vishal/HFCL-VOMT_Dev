/**
 * Field-level audit trail for a case: a flat "snapshot" of the case's details, and the list of
 * fields that changed between two snapshots (old value → new value). Pure functions, no I/O.
 *
 * Snapshots hold plaintext (they are stored encrypted). Changes are what goes into the audit log, so
 * every value that is encrypted at rest (PAN, bank account, personal identifiers) is masked there.
 */
import {
  AGENCY_FIELD_LABELS,
  AGENCY_INFRA_LABELS,
  AGENCY_INVEST_LABEL,
  AGENCY_DCA_LABELS,
  AGENCY_PERF_FIELDS,
  AGENCY_PERF_LABELS,
  AGENCY_PERF_TITLE,
  AGENCY_REFERENCE_LABELS,
  AGENCY_REFERENCES_TITLE,
  MANAGEMENT,
  PERSON_FIELD_LABELS,
  maskAccount,
  maskPan,
  maskPhone,
  type ManagementRole,
} from '@vop/shared';

const isManagementRole = (r: string): r is ManagementRole => r in MANAGEMENT;

/** Flat map of field key → display value. Empty values are left out. */
export type TrailSnapshot = Record<string, string>;

export interface TrailChange {
  /** Stable key, e.g. `g.legalName`, `p.director.1.pan`. */
  key: string;
  section: string;
  label: string;
  from: string;
  to: string;
}

type Mask = 'pan' | 'account' | 'phone' | 'hidden';

/** Vendor master fields (case_general), in the order the form asks them. */
const GENERAL: { field: string; section: string; label: string; mask?: Mask }[] = [
  { field: 'legalName', section: 'Vendor & tax', label: 'Legal name' },
  { field: 'tradeName', section: 'Vendor & tax', label: 'Trade name' },
  { field: 'pan', section: 'Vendor & tax', label: 'Vendor PAN', mask: 'pan' },
  { field: 'panHolderName', section: 'Vendor & tax', label: 'PAN holder name' },
  { field: 'panDob', section: 'Vendor & tax', label: 'PAN holder date', mask: 'hidden' },
  { field: 'gstin', section: 'Vendor & tax', label: 'GSTIN number' },
  { field: 'constitution', section: 'Vendor & tax', label: 'Type of constitution' },
  { field: 'natureOfService', section: 'Vendor & tax', label: 'Type of services' },
  { field: 'businessAddress', section: 'Vendor & tax', label: 'Business address' },
  { field: 'addressCountry', section: 'Vendor & tax', label: 'Country' },
  { field: 'addressState', section: 'Vendor & tax', label: 'State' },
  { field: 'addressCity', section: 'Vendor & tax', label: 'City' },
  { field: 'addressPostalCode', section: 'Vendor & tax', label: 'Pin / Zip code' },
  {
    field: 'incorporationDate',
    section: 'Vendor & tax',
    label: 'Date of incorporation / commencement of business',
  },
  {
    field: 'addressOwnership',
    section: 'Vendor & tax',
    label: 'Ownership status of the registered address',
  },
  { field: 'contactName', section: 'Vendor contact (SPOC)', label: 'SPOC contact name' },
  { field: 'contactEmail', section: 'Vendor contact (SPOC)', label: 'SPOC email' },
  { field: 'contactPhone', section: 'Vendor contact (SPOC)', label: 'SPOC contact number' },
  { field: 'signatoryName', section: 'Authorised signatory', label: 'Authorised signatory name' },
  { field: 'signatoryEmail', section: 'Authorised signatory', label: 'Authorised signatory email' },
  {
    field: 'signatoryMobile',
    section: 'Authorised signatory',
    label: 'Authorised signatory contact number',
  },
  {
    field: 'signatoryPan',
    section: 'Authorised signatory',
    label: 'Authorised signatory PAN',
    mask: 'pan',
  },
  { field: 'bankName', section: 'Bank details', label: 'Bank name' },
  { field: 'branch', section: 'Bank details', label: 'Branch' },
  { field: 'ifsc', section: 'Bank details', label: 'IFSC' },
  { field: 'swiftCode', section: 'Bank details', label: 'SWIFT code' },
  { field: 'bankHolderName', section: 'Bank details', label: 'Account holder name' },
  { field: 'bankAccount', section: 'Bank details', label: 'Bank account number', mask: 'account' },
  { field: 'businessUnit', section: 'Engagement', label: 'Business unit' },
  { field: 'costCentre', section: 'Engagement', label: 'Cost centre' },
  { field: 'spend', section: 'Engagement', label: 'Annual spend (INR)' },
  { field: 'contractMonths', section: 'Engagement', label: 'Contract duration (months)' },
  { field: 'justification', section: 'Engagement', label: 'Business justification' },
  { field: 'coiDeclared', section: 'Engagement', label: 'Conflict of interest declared' },
  { field: 'coiDetails', section: 'Engagement', label: 'Conflict of interest details' },
  { field: 'dataAccess', section: 'Questionnaire', label: 'Data access' },
  { field: 'systemAccess', section: 'Questionnaire', label: 'System access' },
  { field: 'subcontract', section: 'Questionnaire', label: 'Subcontracting' },
  { field: 'delivery', section: 'Questionnaire', label: 'Delivery' },
  { field: 'screening', section: 'Questionnaire', label: 'Screening' },
  { field: 'conflict', section: 'Questionnaire', label: 'Conflict' },
  { field: 'litigation', section: 'Questionnaire', label: 'Litigation' },
  { field: 'insurance', section: 'Questionnaire', label: 'Insurance' },
  { field: 'certifications', section: 'Questionnaire', label: 'Certifications' },
  { field: 'signAgreement', section: 'Questionnaire', label: 'Proceed with vendor agreement' },
  { field: 'kycMode', section: 'Questionnaire', label: 'KYC route' },
  { field: 'agreementMode', section: 'Questionnaire', label: 'Agreement signing' },
  ...(Object.keys(AGENCY_FIELD_LABELS) as (keyof typeof AGENCY_FIELD_LABELS)[]).map((field) => ({
    field,
    section: 'Agency details',
    label: AGENCY_FIELD_LABELS[field],
  })),
  ...(Object.keys(AGENCY_INFRA_LABELS) as (keyof typeof AGENCY_INFRA_LABELS)[]).map((field) => ({
    field,
    section: 'Infrastructure of agency',
    label: AGENCY_INFRA_LABELS[field],
  })),
  { field: 'agencyCanInvest', section: 'Infrastructure of agency', label: AGENCY_INVEST_LABEL },
  ...(Object.keys(AGENCY_DCA_LABELS) as (keyof typeof AGENCY_DCA_LABELS)[]).map((field) => ({
    field,
    section: 'DCA analysis',
    label: AGENCY_DCA_LABELS[field],
  })),
  ...AGENCY_PERF_FIELDS.map((field) => ({
    field,
    section: AGENCY_PERF_TITLE,
    label: `${AGENCY_PERF_LABELS[field]} (%)`,
  })),
  { field: 'isecItHardware', section: 'Information security', label: 'Supplies IT hardware' },
  { field: 'isecItSoftware', section: 'Information security', label: 'Supplies IT software' },
  { field: 'isecAccessSystem', section: 'Information security', label: 'Access to systems' },
  { field: 'isecAccessNetwork', section: 'Information security', label: 'Access to network' },
  { field: 'isecAccessApps', section: 'Information security', label: 'Access to applications' },
  { field: 'isecAccessPii', section: 'Information security', label: 'Access to personal data' },
];
const GENERAL_BY_FIELD = new Map(GENERAL.map((g) => [g.field, g]));

/** Person fields (partner_details) that are encrypted at rest, and how to mask them. */
const PERSON_MASK: Record<string, Mask> = {
  dob: 'hidden',
  pan: 'pan',
  address: 'hidden',
  mobile: 'phone',
  residencePhone: 'phone',
  contact: 'phone',
  officeAddress: 'hidden',
};
const PERSON_ORDER = [
  'name',
  'dob',
  'gender',
  'fatherName',
  'maritalStatus',
  'spouseName',
  'pan',
  'address',
  'pincode',
  'mobile',
  'residencePhone',
  'contact',
  'officeAddress',
] as const;

const REFERENCE_LABELS: Record<string, string> = {
  contactName: 'Contact name',
  businessName: 'Legal name of the business',
  contactNumber: 'Contact number',
  email: 'Email',
  registeredAddress: 'Registered address',
};
const RC_LABELS: Record<string, string> = {
  financerName: 'Name of the financer',
  rcLimit: 'RC limit (INR)',
  numberOfVehicles: 'Number of vehicles',
  remarks: 'Remarks',
};
// Same names as the Team structure form.
const TEAM_LABELS: Record<string, string> = {
  proposerName: 'Proposer Name',
  proposerEmail: 'Proposer Email',
  proposerDepartment: 'Proposer Department',
  hodName: 'Head Of Department (HOD) Name',
  hodEmail: 'HOD Contact Email',
  zonalManagerName: 'Zonal Manager / Regional Collection Manager Name',
  zonalManagerEmail: 'Zonal Manager / RCM Email',
  eyDdName: 'EY Due Diligence Member (EY DD)',
  eyDdEmail: 'EY DD Contact Email',
  signatoryAName: 'HFCL Authorized Signatory Group A Contact Name',
  signatoryAEmail: 'HFCL Authorized Signatory Group A Contact Email',
  signatoryBName: 'HFCL Authorized Signatory Group B Contact Name',
  signatoryBEmail: 'HFCL Authorized Signatory Group B Contact Email',
  sapTeamName: 'SAP Team Name',
  sapTeamEmail: 'SAP Team Email',
  sfdcTeamEmail: 'SFDC Team Email',
};

/** The case's details as read for a snapshot, with encrypted values already decrypted. */
export interface TrailSource {
  category?: string | null;
  subCategory?: string | null;
  general?: Record<string, unknown> | null;
  partners?: { role: string; values: Record<string, unknown> }[];
  references?: Record<string, unknown>[];
  rcLimits?: Record<string, unknown>[];
  /** References given by a collection agency (case_agency_reference). */
  agencyReferences?: Record<string, unknown>[];
  team?: Record<string, unknown> | null;
}

function display(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (Array.isArray(v))
    return v
      .map((x) => display(x))
      .filter(Boolean)
      .join(', ');
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object' && 'toString' in v) return String(v).trim(); // Prisma Decimal
  return String(v).trim();
}

/** Build the flat snapshot of a case's details. */
export function buildTrailSnapshot(src: TrailSource): TrailSnapshot {
  const out: TrailSnapshot = {};
  const put = (key: string, v: unknown) => {
    const s = display(v);
    if (s) out[key] = s;
  };
  put('c.category', src.category);
  put('c.subCategory', src.subCategory);
  for (const g of GENERAL) put(`g.${g.field}`, src.general?.[g.field]);
  // Rows are numbered per role (Director 1, Director 2, …).
  const seen: Record<string, number> = {};
  for (const p of src.partners ?? []) {
    const n = (seen[p.role] = (seen[p.role] ?? 0) + 1);
    for (const f of PERSON_ORDER) put(`p.${p.role}.${n}.${f}`, p.values[f]);
  }
  (src.references ?? []).forEach((r, i) => {
    for (const f of Object.keys(REFERENCE_LABELS)) put(`r.${i + 1}.${f}`, r[f]);
  });
  (src.agencyReferences ?? []).forEach((r, i) => {
    for (const f of Object.keys(AGENCY_REFERENCE_LABELS)) put(`ar.${i + 1}.${f}`, r[f]);
  });
  (src.rcLimits ?? []).forEach((r, i) => {
    for (const f of Object.keys(RC_LABELS)) put(`rc.${i + 1}.${f}`, r[f]);
  });
  for (const f of Object.keys(TEAM_LABELS)) put(`t.${f}`, src.team?.[f]);
  return out;
}

/** Section, label and masking of a snapshot key. */
export function describeTrailKey(key: string): { section: string; label: string; mask?: Mask } {
  const [kind = '', a = '', b = '', c = ''] = key.split('.');
  switch (kind) {
    case 'c':
      return {
        section: 'Category',
        label: a === 'subCategory' ? 'Sub-category' : 'Vendor category',
      };
    case 'g': {
      const g = GENERAL_BY_FIELD.get(a);
      return g
        ? { section: g.section, label: g.label, mask: g.mask }
        : { section: 'Details', label: a };
    }
    case 'p': {
      const [role, n, field] = [a, b, c];
      const noun = isManagementRole(role) ? MANAGEMENT[role].noun : 'Person';
      const fieldLabel = PERSON_FIELD_LABELS[field as keyof typeof PERSON_FIELD_LABELS] ?? field;
      return {
        section: 'Management',
        label: `${noun} ${n} · ${fieldLabel}`,
        mask: PERSON_MASK[field],
      };
    }
    case 'r':
      return {
        section: 'References',
        label: `Reference ${a} · ${REFERENCE_LABELS[b] ?? b}`,
      };
    case 'ar':
      return {
        section: AGENCY_REFERENCES_TITLE,
        label: `Reference ${a} · ${AGENCY_REFERENCE_LABELS[b as keyof typeof AGENCY_REFERENCE_LABELS] ?? b}`,
      };
    case 'rc':
      return {
        section: 'RC limit',
        label: `RC limit ${a} · ${RC_LABELS[b] ?? b}`,
      };
    case 't':
      return { section: 'Team structure', label: TEAM_LABELS[a] ?? a };
    default:
      return { section: 'Details', label: key };
  }
}

function masked(v: string, mask?: Mask): string {
  if (!v || !mask) return v;
  if (mask === 'pan') return maskPan(v);
  if (mask === 'account') return maskAccount(v);
  if (mask === 'phone') return maskPhone(v);
  return '•••••• (hidden)';
}

/** Most changes kept in one audit entry (a whole form is far below this). */
export const MAX_TRAIL_CHANGES = 400;

/**
 * Fields whose value differs between two snapshots, in form order, with sensitive values masked.
 * A masked value that looks the same on both sides (e.g. same last 4 digits) still counts as a change.
 */
export function diffTrailSnapshots(prev: TrailSnapshot, next: TrailSnapshot): TrailChange[] {
  const keys = [...Object.keys(next), ...Object.keys(prev).filter((k) => !(k in next))];
  const changes: TrailChange[] = [];
  for (const key of keys) {
    const a = prev[key] ?? '';
    const b = next[key] ?? '';
    if (a === b) continue;
    const { section, label, mask } = describeTrailKey(key);
    let from = masked(a, mask);
    let to = masked(b, mask);
    if (from === to && from) {
      from = `${from} (previous)`;
      to = `${to} (changed)`;
    }
    changes.push({ key, section, label, from, to });
    if (changes.length >= MAX_TRAIL_CHANGES) break;
  }
  return changes;
}
