'use client';

import { Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useCountries } from '../../../lib/countries';
import { apiFetch, apiUpload, ApiError } from '../../../lib/api';
import {
  validatePan,
  validateGstin,
  validateIfsc,
  validateSwift,
  validateContactNumber,
  rcLimitsFromVehicles,
  categoryHasRcLimits,
  categoryHasAgencyDetails,
  categoryHasEvaluation,
  isGateStage,
  STAGE_LABELS,
  type GateStage,
  referencesTitle,
  AGENCY_REFERENCE_FIELDS,
  AGENCY_REFERENCE_LABELS,
  AGENCY_REFERENCE_MAX,
  AGENCY_REFERENCES_MAX,
  AGENCY_REFERENCES_MIN,
  AGENCY_REFERENCES_TITLE,
  type AgencyReference,
  AGENCY_INFRA_COUNTS,
  AGENCY_NUMBER_FIELDS,
  AGENCY_PERF_BUCKETS,
  AGENCY_PERF_FIELDS,
  AGENCY_PERF_ROWS,
  AGENCY_PERF_TITLE,
  agencyPerfField,
  type AgencyPerfField,
  AGENCY_INFRA_GROUPS,
  AGENCY_INFRA_LABELS,
  AGENCY_INVEST_LABEL,
  AGENCY_DCA_FIELDS,
  AGENCY_DCA_LABELS,
  categoryIsForeign,
  PAN_CHECK_STATUS_LABELS,
  panDateLabel,
  type PanCheckStatus,
  MANUAL_KYC_DOC_TYPE,
  ADDRESS_OWNERSHIPS,
  ADDRESS_OWNERSHIP_LABELS,
  INDIAN_STATES,
  RC_LIMIT_PER_VEHICLE,
  CONSTITUTIONS,
  CONSTITUTION_LABELS,
  MANAGEMENT,
  managementRole,
  personPhotoDocType,
  constitutionFromGst,
  constitutionFromPan,
  isConstitution,
} from '@vop/shared';
import KycPanel from '../../../components/KycPanel';
import ManualKycDocs from '../../../components/ManualKycDocs';
import ManagementPeople, {
  EMPTY_PERSON,
  type PersonRow,
} from '../../../components/ManagementPeople';
import { lookupIfsc } from '../../../lib/ifsc';
import {
  TeamStructureEditor,
  type ProposerOption,
  type TeamInfo,
} from '../../../components/TeamStructureEditor';
import { explainValidation } from '../../../lib/validation-errors';
import { revealInvalid } from '../../../lib/validation';
import { Icon } from '../../../components/icons';
import MultiSelect from '../../../components/MultiSelect';
import { initials } from '../../../components/DetailParts';
import { GridToolbar, PickAllCell, PickCell, useRowPick } from '../../../components/GridSelect';
import { useModalBehavior } from '../../../components/useModalBehavior';

interface SubCategory {
  key: string;
  name: string;
}
interface Category {
  key: string;
  name: string;
  enhancedDueDiligence: boolean;
  subCategories: SubCategory[];
}
interface Duplicate {
  field: string;
  ref: string;
  legalName: string;
}
interface CreateResult {
  id: string;
  ref: string;
  tier: string;
  riskScore?: number;
  duplicates: Duplicate[];
}
interface PanFields {
  name?: string;
  panStatus?: string;
  aadhaarStatus?: string;
  dob?: string;
}
interface GstinEntry {
  gstin: string;
  authStatus?: string;
}
interface PanResult {
  /** The check's id; absent on a result restored from a saved draft. */
  id?: string;
  verified: boolean;
  name?: string;
  status?: string;
  message?: string;
  nameMatch?: boolean;
  dobMatch?: boolean;
  panValid?: boolean;
  fields?: PanFields;
  gstins?: GstinEntry[];
}
/** How often the form asks for the result of a running PAN check. */
const PAN_POLL_MS = 2000;
interface GstFiling {
  filingYear?: string;
  monthOfFiling?: string;
  methodOfFilling?: string;
  dateOfFiling?: string;
  gstType?: string;
  gstStatus?: string;
}
interface GstDetails {
  gstin: string;
  legalName?: string;
  tradeName?: string;
  constitutionOfBusiness?: string;
  taxPayerType?: string;
  gstStatus?: string;
  registrationDate?: string;
  principalAddress?: string;
  state?: string;
  city?: string;
  pincode?: string;
  latestFiling?: GstFiling;
  filings?: GstFiling[];
}
interface GstResult {
  verified: boolean;
  gstin: string;
  message?: string;
  details?: GstDetails;
}
interface BankNameMatch {
  score: number;
  matched: boolean;
  matchedAgainst?: string;
  bestName?: string;
}
interface BankDetails {
  accountNumber?: string;
  ifsc?: string;
  active?: boolean;
  activeStatus?: string;
  holderName?: string;
  bankRRN?: string;
  reason?: string;
  message?: string;
}
interface BankResult {
  verified: boolean;
  active?: boolean;
  details?: BankDetails;
  nameMatch?: BankNameMatch;
  message?: string;
}
interface MsmeDetails {
  udyamNumber?: string;
  registrationDate?: string;
  organizationType?: string;
  enterpriseType?: string;
  officialName?: string;
  majorActivity?: string;
}
interface MsmeResult {
  verified: boolean;
  pan: string;
  message?: string;
  details?: MsmeDetails;
}

type PartnerRow = PersonRow;

interface RefRow {
  contactName: string;
  businessName: string;
  registeredAddress: string;
  contactNumber: string;
  email: string;
}
const EMPTY_AGENCY_REF: AgencyReference = {
  name: '',
  occupation: '',
  company: '',
  phone: '',
  feedback: '',
};

const EMPTY_REF: RefRow = {
  contactName: '',
  businessName: '',
  registeredAddress: '',
  contactNumber: '',
  email: '',
};
const MIN_REFERENCES = 2;
interface RcRow {
  financerName: string;
  rcLimit: string;
  numberOfVehicles: string;
  remarks: string;
}
const EMPTY_RC: RcRow = { financerName: '', rcLimit: '', numberOfVehicles: '', remarks: '' };

// Always show at least the minimum number of reference rows.
const padRefs = (rows: RefRow[]): RefRow[] =>
  rows.length >= MIN_REFERENCES
    ? rows
    : [...rows, ...Array.from({ length: MIN_REFERENCES - rows.length }, () => ({ ...EMPTY_REF }))];

const today = () => new Date().toISOString().slice(0, 10);
const isIndia = (country: string) => !country.trim() || /^india$/i.test(country.trim());

const initial = {
  references: padRefs([]),
  rcLimits: [] as RcRow[],
  partners: [] as PartnerRow[],
  categoryKey: '',
  subCategoryKey: '',
  legalName: '',
  tradeName: '',
  businessAddress: '',
  addressCountry: 'India',
  addressState: '',
  addressCity: '',
  addressPostalCode: '',
  constitution: '',
  contactName: '',
  contactEmail: '',
  contactPhone: '',
  signatoryName: '',
  signatoryEmail: '',
  signatoryMobile: '',
  signatoryPan: '',
  pan: '',
  gstin: '',
  ifsc: '',
  swiftCode: '',
  bankHolderName: '',
  // Foreign vendor: proceed with signing the vendor agreement ('' = unanswered, 'yes' | 'no').
  signAgreement: '',
  // KYC route for a domestic vendor ('' = not chosen yet, 'digital' | 'manual').
  kycMode: '',
  // How the vendor agreement will be signed: 'digital' (e-sign) or 'manual' ('' = not chosen yet).
  agreementMode: '',
  // Registered address: 'owned' | 'leased' | 'rented' ('' = not answered yet).
  addressOwnership: '',
  // Date of incorporation / commencement of business (YYYY-MM-DD).
  incorporationDate: '',
  panHolderName: '',
  panDob: '',
  // Agency details (Vendor Collection only). Dropdown options come from the dropdown master.
  agencyLoanProducts: [] as string[],
  agencyBuckets: [] as string[],
  agencyProducts: [] as string[],
  agencyRelatedParty: '',
  agencyAppointedFor: '',
  agencyAdditional: '',
  agencyOtherBusiness: '',
  agencyReason: '',
  agencyTargets: '',
  agencyLocations: '',
  // References given by the agency (at least one row is shown).
  agencyReferences: [{ ...EMPTY_AGENCY_REF }] as AgencyReference[],
  // Infrastructure of the agency: whole-number counts kept as text while typing.
  agencyManagers: '',
  agencyTelecallers: '',
  agencyCollectors: '',
  agencyBackOffice: '',
  agencyComputers: '',
  agencyPhoneLines: '',
  agencyFax: '',
  agencyVehicles: '',
  agencyCanInvest: '',
  // DCA performance per bucket: whole-number percentages kept as text while typing.
  ...(Object.fromEntries(AGENCY_PERF_FIELDS.map((k) => [k, ''])) as Record<
    AgencyPerfField,
    string
  >),
  // DCA analysis (free text).
  agencyDcaPersonMet: '',
  agencyDcaStayingSince: '',
  agencyDcaOwnership: '',
  agencyDcaPermanentAddress: '',
  agencyDcaOrgProcess: '',
  bankAccount: '',
  bankName: '',
  branch: '',
  businessUnit: '',
  costCentre: '',
  spend: '',
  contractMonths: '',
  natureOfService: '',
  justification: '',
  coiDeclared: false,
  coiDetails: '',
  dataAccess: 'No firm or client data',
  systemAccess: 'None',
  subcontract: 'No',
  delivery: 'Onshore',
  screening: 'Clear',
  conflict: 'No',
  litigation: 'None',
  insurance: 'Adequate',
  certifications: 'None',
  // information security questionnaire ('yes' | 'no'); No unless the proposer says Yes
  isecItHardware: 'no',
  isecItSoftware: 'no',
  isecAccessSystem: 'no',
  isecAccessNetwork: 'no',
  isecAccessApps: 'no',
  isecAccessPii: 'no',
};

// The form is split into steps so no page is a long scroll. Add a step here (and a matching
// `<div hidden={step !== n}>` panel) when more questions are introduced.
const STEPS = [
  { title: 'Vendor & tax' },
  { title: 'Team structure' },
  { title: 'Questionnaire' },
  { title: 'KYC' },
  { title: 'Review & submit' },
];
/** The read-only review page: the proposer checks everything and acknowledges before submitting. */
const REVIEW_STEP = 4;
const DIGI_STEP = 3;

// InfoSec questionnaire — any "yes" routes the case to InfoSec review.
const INFOSEC_QUESTIONS: { key: string; label: string }[] = [
  { key: 'isecItHardware', label: 'Information Technology — Hardware' },
  { key: 'isecItSoftware', label: 'Information Technology — Software' },
  { key: 'isecAccessSystem', label: "Does the entity require access to HFCL's systems?" },
  { key: 'isecAccessNetwork', label: "Does the vendor require access to HFCL's IT network?" },
  { key: 'isecAccessApps', label: "Does the vendor require access to any of HFCL's applications?" },
  {
    key: 'isecAccessPii',
    label:
      "Does the entity require access to HFCL's customer, employee (on/off roll), partner, etc. Personally Identifiable Information (PII)?",
  },
];

export default function NewCase() {
  return (
    <Suspense fallback={<main className="wrap" />}>
      <NewCaseInner />
    </Suspense>
  );
}

/** The approvers who decide from this read-only page: the gates, and NCM (collection agencies). */
type DecisionView = GateStage | 'ncm';
const isDecisionView = (v: unknown): v is DecisionView => isGateStage(v) || v === 'ncm';

function NewCaseInner() {
  const params = useSearchParams();
  const editId = params?.get('id') ?? '';
  // Evaluation Card, SCM and RCM: the approver sees the submitted request read-only, as on
  // "Review & submit", and gives their decision under it.
  const viewParam = params?.get('view');
  // NCM (a collection agency's step after EY DD) decides from the same short page as SCM and RCM.
  const gate: DecisionView = isDecisionView(viewParam) ? viewParam : 'evaluation';
  const viewMode = !!editId && isDecisionView(viewParam);
  const [viewCase, setViewCase] = useState<{ ref: string; awaiting: boolean } | null>(null);
  const [evalBusy, setEvalBusy] = useState<'approve' | 'sendback' | null>(null);
  // SCM and RCM decide from a short page; the full request stays hidden until they ask to see it.
  const [detailsOpen, setDetailsOpen] = useState(false);
  const scmView = viewMode && gate !== 'evaluation';
  const hideDetails = scmView && !detailsOpen;
  const [sendBackOpen, setSendBackOpen] = useState(false);
  const [evalRemark, setEvalRemark] = useState('');
  const [cats, setCats] = useState<Category[]>([]);
  // Dropdown master lists (agency details), by list key.
  const [lists, setLists] = useState<Record<string, string[]>>({});
  const [f, setF] = useState({ ...initial });
  const [result, setResult] = useState<CreateResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // When on, the SPOC details mirror the authorised signatory.
  const [spocSame, setSpocSame] = useState(false);
  // Edit mode (proposer amending a sent-back draft): the PAN was verified earlier, so the form is
  // unlocked without re-verifying, and masked identifiers are left untouched unless re-entered.
  const [panLocked, setPanLocked] = useState(false);
  // Why the case was sent back: one entry per team whose review is waiting on the proposer.
  const [remarks, setRemarks] = useState<{ team: string; note: string; by?: string }[]>([]);
  const editLoaded = useRef(false);

  // --- Draft autosave: the form is saved to the server as a draft case, so it shows up in the case
  // list and can be reopened from there with every detail intact. ---
  // new = blank form · draft = continuing a saved draft · resubmit = amending a sent-back case.
  const [kind, setKind] = useState<'loading' | 'new' | 'draft' | 'resubmit'>(
    editId ? 'loading' : 'new',
  );
  const [draftId, setDraftId] = useState<string | null>(null);
  const [draftSavedAt, setDraftSavedAt] = useState<Date | null>(null);
  const [draftSaving, setDraftSaving] = useState(false);
  const [draftError, setDraftError] = useState<string | null>(null);
  const draftIdRef = useRef<string | null>(null);
  const savingRef = useRef(false);
  const dirtyRef = useRef(false);
  // A Save draft click that arrived while another save was running: record the next save.
  const manualSaveRef = useRef(false);
  const submittedRef = useRef(false);
  // A reopened draft keeps its GSTIN: choosing a PAN normally clears the GST selection.
  const pendingGstinRef = useRef<string | null>(null);
  // Values whose registry results were restored from a saved draft. While a field still holds its
  // restored value, its lookup is not re-run and its result is not cleared.
  const restoredRef = useRef<{ pan?: string; gstin?: string; bank?: string }>({});
  // The PAN the current PAN result belongs to. MSME is only looked up for that exact PAN.
  const panResultFor = useRef<string | null>(null);
  const router = useRouter();

  const load = useCallback(async () => {
    try {
      const [c, lists] = await Promise.all([
        apiFetch<Category[]>('/categories'),
        // The dropdown master (agency details); the form still works without it.
        apiFetch<Record<string, string[]>>('/dropdowns').catch(() => ({})),
      ]);
      setCats(c);
      setLists(lists);
      setF((prev) => ({ ...prev, categoryKey: prev.categoryKey || (c[0]?.key ?? '') }));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load categories.');
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  // Edit mode: pre-fill the form from an existing (sent-back) draft and show the reviewer's remark.
  useEffect(() => {
    if (!editId || editLoaded.current) return;
    editLoaded.current = true;
    void apiFetch<Record<string, unknown>>(`/cases/${editId}`)
      .then((c) => {
        const str = (v: unknown) => (v == null ? '' : String(v));
        const strs = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
        const isDraft = c.stage === 'draft';
        // The InfoSec answers default to No, so a stored false is a No (drafts included).
        const bs = (b: boolean) => (b ? 'yes' : 'no');
        const changed = Array.isArray(c.teamOverriddenFields)
          ? (c.teamOverriddenFields as string[])
          : [];
        const savedTeam = (c.teamStructure ?? {}) as Record<string, string>;
        setTeamOv(Object.fromEntries(changed.map((k) => [k, savedTeam[k] ?? ''])));
        const forId = (c.onBehalfOfId as string | null) ?? (c.createdById as string | undefined);
        if (forId) setProposerId(forId);
        setF((prev) => ({
          ...prev,
          categoryKey: str(c.categoryKey),
          subCategoryKey: str(c.subCategoryKey),
          legalName: str(c.legalName),
          constitution: str(c.constitution),
          partners: Array.isArray(c.partners)
            ? (c.partners as Record<string, unknown>[]).map((p) => ({
                name: str(p.name),
                dob: str(p.dob),
                maritalStatus: str(p.maritalStatus),
                gender: str(p.gender),
                fatherName: str(p.fatherName),
                spouseName: str(p.spouseName),
                pan: str(p.pan),
                address: str(p.address),
                mobile: str(p.mobile),
                residencePhone: str(p.residencePhone),
                pincode: str(p.pincode),
                contact: str(p.contact),
                officeAddress: str(p.officeAddress),
              }))
            : [],
          references: padRefs(
            Array.isArray(c.references)
              ? (c.references as Record<string, unknown>[]).map((r) => ({
                  contactName: str(r.contactName),
                  businessName: str(r.businessName),
                  registeredAddress: str(r.registeredAddress),
                  contactNumber: str(r.contactNumber),
                  email: str(r.email),
                }))
              : [],
          ),
          rcLimits: Array.isArray(c.rcLimits)
            ? (c.rcLimits as Record<string, unknown>[]).map((r) => ({
                financerName: str(r.financerName),
                rcLimit: str(r.rcLimit),
                numberOfVehicles: str(r.numberOfVehicles),
                remarks: str(r.remarks),
              }))
            : [],
          tradeName: str(c.tradeName),
          businessAddress: str(c.businessAddress),
          addressCountry: str(c.addressCountry) || 'India',
          addressState: str(c.addressState),
          addressCity: str(c.addressCity),
          addressPostalCode: str(c.addressPostalCode),
          contactName: str(c.contactName),
          contactEmail: str(c.contactEmail),
          contactPhone: str(c.contactPhone),
          signatoryName: str(c.signatoryName),
          signatoryEmail: str(c.signatoryEmail),
          signatoryMobile: str(c.signatoryMobile),
          signatoryPan: str(c.signatoryPan),
          pan: str(c.pan),
          gstin: str(c.gstin),
          ifsc: str(c.ifsc),
          swiftCode: str(c.swiftCode),
          bankHolderName: str(c.bankHolderName),
          signAgreement: str(c.signAgreement),
          kycMode: str(c.kycMode),
          agreementMode: str(c.agreementMode),
          addressOwnership: str(c.addressOwnership),
          incorporationDate: str(c.incorporationDate).slice(0, 10),
          panHolderName: str(c.panHolderName),
          panDob: str(c.panDob),
          agencyLoanProducts: strs(c.agencyLoanProducts),
          agencyBuckets: strs(c.agencyBuckets),
          agencyProducts: strs(c.agencyProducts),
          agencyRelatedParty: str(c.agencyRelatedParty),
          agencyAppointedFor: str(c.agencyAppointedFor),
          agencyAdditional: str(c.agencyAdditional),
          agencyOtherBusiness: str(c.agencyOtherBusiness),
          agencyReason: str(c.agencyReason),
          agencyTargets: str(c.agencyTargets),
          agencyLocations: str(c.agencyLocations),
          agencyReferences: (Array.isArray(c.agencyReferences) && c.agencyReferences.length
            ? (c.agencyReferences as Record<string, unknown>[])
            : [{}]
          ).map(
            (r) =>
              Object.fromEntries(
                AGENCY_REFERENCE_FIELDS.map((k) => [k, str(r[k])]),
              ) as AgencyReference,
          ),
          ...Object.fromEntries(AGENCY_NUMBER_FIELDS.map((k) => [k, str(c[k])])),
          agencyCanInvest: str(c.agencyCanInvest),
          ...Object.fromEntries(AGENCY_DCA_FIELDS.map((k) => [k, str(c[k])])),
          bankAccount: str(c.bankAccount),
          bankName: str(c.bankName),
          branch: str(c.branch),
          businessUnit: str(c.businessUnit),
          costCentre: str(c.costCentre),
          spend: c.spend ? String(c.spend) : '',
          contractMonths: c.contractMonths ? String(c.contractMonths) : '',
          natureOfService: str(c.natureOfService),
          justification: str(c.justification),
          coiDeclared: Boolean(c.coiDeclared),
          coiDetails: str(c.coiDetails),
          isecItHardware: bs(Boolean(c.isecItHardware)),
          isecItSoftware: bs(Boolean(c.isecItSoftware)),
          isecAccessSystem: bs(Boolean(c.isecAccessSystem)),
          isecAccessNetwork: bs(Boolean(c.isecAccessNetwork)),
          isecAccessApps: bs(Boolean(c.isecAccessApps)),
          isecAccessPii: bs(Boolean(c.isecAccessPii)),
        }));
        if (viewMode) {
          setKind('resubmit');
          setPanLocked(true);
          // The team saved on the case (reviewers cannot load a proposer's team master).
          setTeamOv({});
          setTeamInfo({
            configured: true,
            recorded: true,
            team: (c.teamStructure ?? {}) as Record<string, string | null>,
            directory: {},
          });
          const row = (c.stages as Record<string, { status?: string } | null> | undefined)?.[gate];
          setViewCase({
            ref: str(c.ref),
            awaiting: c.stage === gate && row?.status === 'pending',
          });
          setStep(REVIEW_STEP);
          return;
        }
        if (isDraft) {
          setKind('draft');
          draftIdRef.current = editId;
          setDraftId(editId);
          pendingGstinRef.current = str(c.gstin);
          // Show the registry results saved with the draft instead of calling the registries again.
          // Only results captured for the numbers now on the draft are used.
          type Saved = Record<string, unknown> & { current?: boolean };
          const reg = (c.registry ?? {}) as Record<string, Saved | undefined>;
          const cur = (k: string): Saved | undefined => (reg[k]?.current ? reg[k] : undefined);
          const panNow = str(c.pan).trim().toUpperCase();
          const savedPan = cur('pan');
          let restoredPan = false;
          if (savedPan && validatePan(panNow).valid) {
            restoredPan = true;
            restoredRef.current.pan = [panNow, str(c.panHolderName), str(c.panDob)].join('|');
            panResultFor.current = panNow;
            pendingGstinRef.current = null; // the GSTIN on the draft stays selected
            setPanChk({ loading: false, result: savedPan as unknown as PanResult });
            const gstinNow = str(c.gstin);
            const listed = ((savedPan.gstins as { gstin?: string }[] | undefined) ?? []).some(
              (g) => g.gstin === gstinNow,
            );
            if (gstinNow && !listed) setGstOther(true);
            const savedMsme = cur('msme');
            if (savedMsme) {
              msmeFetchedFor.current = panNow; // restored: no need to ask again
              setMsmeChk({
                loading: false,
                result: { ...savedMsme, pan: panNow } as unknown as MsmeResult,
              });
            }
          }
          const savedGst = cur('gst');
          if (savedGst && c.gstin) {
            restoredRef.current.gstin = str(c.gstin);
            setGstChk({ loading: false, result: savedGst as unknown as GstResult });
          }
          const savedBank = cur('bank');
          const acctNow = str(c.bankAccount).replace(/\s+/g, '');
          const ifscNow = str(c.ifsc).trim().toUpperCase();
          if (savedBank && acctNow && ifscNow && !acctNow.includes('\u2022')) {
            restoredRef.current.bank = `${acctNow}|${ifscNow}`;
            setBankChk({ loading: false, result: savedBank as unknown as BankResult });
          }
          // Reopen on the page the proposer was on (later pages need the PAN to be verified).
          if (restoredPan) {
            try {
              const saved = Number(localStorage.getItem(`vop.draft-page.${editId}`));
              if (saved > 0 && saved < STEPS.length) setStep(saved);
            } catch {
              /* storage blocked: start on the first page */
            }
          }
          return;
        }
        setKind('resubmit');
        setPanLocked(true);
        // Each team that sent the case back leaves its remark on its own stage record.
        const TEAMS: [string, string][] = [
          ['evaluation', 'Evaluation Card'],
          ['scm', 'SCM'],
          ['rcm', 'RCM'],
          ['ey', 'EY DD'],
          ['ncm', 'NCM'],
          ['infosec', 'InfoSec'],
          ['fcu', 'FCU'],
          ['operation', 'Operation'],
          ['legal', 'Legal'],
        ];
        const stages = (c.stages ?? {}) as Record<
          string,
          { status?: string; remark?: string | null; actionedByName?: string | null } | null
        >;
        const found = TEAMS.flatMap(([key, team]) => {
          const st = stages[key];
          return st?.status === 'sent_back' && st.remark
            ? [{ team, note: st.remark, by: st.actionedByName ?? undefined }]
            : [];
        });
        // Cases sent back before per-team remarks existed: fall back to the activity log.
        const activity = (c.activity as { action: string; note: string | null }[]) ?? [];
        const legacy = [...activity]
          .reverse()
          .find((a) => a.action === 'return' || a.action === 'infosec_returned');
        setRemarks(
          found.length > 0 ? found : legacy?.note ? [{ team: 'Reviewer', note: legacy.note }] : [],
        );
      })
      .catch((err) => {
        setKind('new');
        setError(err instanceof ApiError ? err.message : 'Failed to load the case.');
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editId]);

  const set = (k: keyof typeof initial, v: string | boolean) =>
    setF((prev) => ({ ...prev, [k]: v }));

  // Changing the category resets the dependent sub-category.
  // Moving to a foreign category drops PAN / GST and the default country; moving back restores it.
  const setCategory = (key: string) =>
    setF((prev) => {
      const next = { ...prev, categoryKey: key, subCategoryKey: '' };
      if (categoryIsForeign(key)) {
        next.pan = '';
        next.panHolderName = '';
        next.panDob = '';
        next.gstin = '';
        next.ifsc = '';
        next.signatoryPan = '';
        if (!categoryIsForeign(prev.categoryKey)) next.constitution = '';
        if (/^india$/i.test(prev.addressCountry.trim())) next.addressCountry = '';
      } else if (categoryIsForeign(prev.categoryKey)) {
        if (!prev.addressCountry.trim()) next.addressCountry = 'India';
        next.constitution = '';
      }
      return next;
    });

  const selectedCat = cats.find((c) => c.key === f.categoryKey);
  const subs = selectedCat?.subCategories ?? [];

  // A category with a single sub-category (e.g. Vendor Foreign) has nothing to choose: select it.
  const onlySub = subs.length === 1 ? subs[0].key : '';
  useEffect(() => {
    if (onlySub)
      setF((prev) =>
        prev.subCategoryKey === onlySub ? prev : { ...prev, subCategoryKey: onlySub },
      );
  }, [onlySub]);

  // Masked values echoed back from the server in edit mode (contain bullets) are left as-is and
  // must not be treated as invalid input.
  const masked = (v: string) => v.includes('•');
  // --- statutory validation (shared validators; same rules run again server-side) ---
  const panErr =
    f.pan && !masked(f.pan) && !validatePan(f.pan).valid ? validatePan(f.pan).errors[0] : null;
  // In edit mode the PAN is masked (••••) for proposers — comparing against it would raise a
  // false "GSTIN does not belong to the vendor PAN" error, so only cross-check a real PAN.
  const gstRes =
    f.gstin && !masked(f.gstin)
      ? validateGstin(f.gstin, f.pan && !masked(f.pan) ? f.pan : undefined)
      : null;
  const gstErr = gstRes && !gstRes.valid ? gstRes.errors[0] : null;
  const ifscErr = f.ifsc && !validateIfsc(f.ifsc).valid ? validateIfsc(f.ifsc).errors[0] : null;
  const swiftErr =
    f.swiftCode && !validateSwift(f.swiftCode).valid ? validateSwift(f.swiftCode).errors[0] : null;
  // --- authorized signatory validation ---
  const sigPanErr =
    f.signatoryPan && !masked(f.signatoryPan) && !validatePan(f.signatoryPan).valid
      ? validatePan(f.signatoryPan).errors[0]
      : null;
  // A foreign signatory gives an international contact number; others a 10-digit Indian mobile.
  const sigMobileErr = f.signatoryMobile
    ? (validateContactNumber(f.signatoryMobile, categoryIsForeign(f.categoryKey)).error ?? null)
    : null;
  const sigEmailErr =
    f.signatoryEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.signatoryEmail.trim())
      ? 'Enter a valid email address.'
      : null;
  const spocEmailErr =
    f.contactEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.contactEmail.trim())
      ? 'Enter a valid email address.'
      : null;
  const spocPhoneErr = f.contactPhone
    ? (validateContactNumber(f.contactPhone, categoryIsForeign(f.categoryKey)).error ?? null)
    : null;
  // Keep SPOC in sync with the authorised signatory while "same as" is ticked.
  useEffect(() => {
    if (!spocSame) return;
    setF((prev) => ({
      ...prev,
      contactName: prev.signatoryName,
      contactEmail: prev.signatoryEmail,
      contactPhone: prev.signatoryMobile,
    }));
  }, [spocSame, f.signatoryName, f.signatoryEmail, f.signatoryMobile]);

  // --- InfoSec questionnaire ---
  const isecAnswered = INFOSEC_QUESTIONS.every(
    (q) => (f as unknown as Record<string, string>)[q.key] !== '',
  );

  // --- IFSC -> bank/branch via Razorpay, when the IFSC is well-formed ---
  const [ifscBusy, setIfscBusy] = useState(false);
  const [ifscNote, setIfscNote] = useState<string | null>(null);
  useEffect(() => {
    // Approver's view: show what was submitted; no registry lookups.
    if (viewMode) return;
    const code = f.ifsc.trim().toUpperCase();
    if (!validateIfsc(code).valid) {
      setIfscNote(null);
      return;
    }
    let cancelled = false;
    setIfscBusy(true);
    setIfscNote(null);
    void lookupIfsc(code).then((d) => {
      if (cancelled) return;
      setIfscBusy(false);
      if (d) {
        setF((prev) => ({ ...prev, bankName: d.bank, branch: d.branch }));
        setIfscNote(`Bank details fetched from Razorpay for ${code}.`);
      } else {
        setIfscNote('No bank found for this IFSC. Enter the bank and branch manually.');
      }
    });
    return () => {
      cancelled = true;
    };
  }, [f.ifsc]);

  // --- PAN + holder name + date -> IDfy, only on the Verify PAN button ---
  const [panChk, setPanChk] = useState<{ loading: boolean; result: PanResult | null }>({
    loading: false,
    result: null,
  });
  const [gstOther, setGstOther] = useState(false); // "Other" chosen -> manual GST entry
  const gstList = panChk.result?.gstins ?? [];
  // The PAN gates the rest of the form: nothing below it shows until the PAN is verified. In edit
  // mode the PAN was already verified when the case was raised, so the form is unlocked.
  const panVerified = panChk.result?.verified === true || panLocked;
  const panStatus: PanCheckStatus = panLocked
    ? 'verified'
    : panChk.loading
      ? 'in_progress'
      : !panChk.result
        ? 'not_initiated'
        : panChk.result.verified
          ? 'verified'
          : panChk.result.status === 'partially_matched'
            ? 'partially_matched'
            : 'failed';
  // A foreign vendor has no PAN or GST: the form is not gated on a PAN, and the legal name and
  // address are entered directly.
  const isForeign = categoryIsForeign(f.categoryKey);
  const unlocked = panVerified || isForeign;
  // PIN code for an Indian address; a foreign vendor without a country yet is asked a zip code.
  const pinIndia = f.addressCountry.trim() ? isIndia(f.addressCountry) : !isForeign;
  // Address dropdowns: every country, and the states of the chosen one (India keeps its own list).
  const countries = useCountries();
  const stateOptions: readonly string[] = !f.addressCountry.trim()
    ? []
    : /^india$/i.test(f.addressCountry.trim())
      ? INDIAN_STATES
      : (countries?.find((c) => c.name === f.addressCountry)?.regions ?? []);
  // The PAN has no GST registration: the address can't come from the GST registry, so ask for it.
  const noGst =
    panVerified &&
    !panChk.loading &&
    !gstOther &&
    (panLocked ? !f.gstin.trim() : gstList.length === 0);
  // --- GST -> full registry profile (EY serviceTypeId 30), on an explicit "Verify" click ---
  const [gstChk, setGstChk] = useState<{ loading: boolean; result: GstResult | null }>({
    loading: false,
    result: null,
  });
  // Drop any fetched profile when the selected GSTIN changes.
  useEffect(() => {
    // Approver's view: show what was submitted; no registry lookups.
    if (viewMode) return;
    if (restoredRef.current.gstin !== undefined) {
      if (restoredRef.current.gstin === f.gstin) return; // restored result, still current
      restoredRef.current.gstin = undefined;
    }
    setGstChk({ loading: false, result: null });
  }, [f.gstin]);

  const verifyGst = useCallback(() => {
    const g = f.gstin.trim().toUpperCase();
    if (!/^[0-9A-Z]{15}$/.test(g)) {
      setGstChk({
        loading: false,
        result: {
          verified: false,
          gstin: g,
          message: 'Select or enter a valid 15-character GSTIN.',
        },
      });
      return;
    }
    setGstChk({ loading: true, result: null });
    void apiFetch<GstResult>('/verification/gst', {
      method: 'POST',
      body: JSON.stringify({ gstin: g }),
    })
      .then((r) => {
        setGstChk({ loading: false, result: r });
        // The legal/trade name fields are not shown; take the authoritative names from the GST
        // registry so the case carries the correct vendor identity.
        if (r.verified && r.details) {
          // The address exactly as GST gives it; city, state and PIN have fields of their own.
          const addr = r.details.principalAddress?.trim() ?? '';
          setF((prev) => ({
            ...prev,
            legalName: r.details?.legalName || prev.legalName,
            tradeName: r.details?.tradeName || prev.tradeName,
            businessAddress: addr || prev.businessAddress,
            addressCountry: 'India',
            addressState: r.details?.state || prev.addressState,
            addressCity: r.details?.city || prev.addressCity,
            addressPostalCode: r.details?.pincode || prev.addressPostalCode,
          }));
        }
      })
      .catch((e) =>
        setGstChk({
          loading: false,
          result: {
            verified: false,
            gstin: g,
            message: e instanceof Error ? e.message : 'Failed.',
          },
        }),
      );
  }, [f.gstin]);

  // --- MSME / Udyam lookup against the PAN (EY serviceTypeId 92), on an explicit "Verify" click ---
  const [msmeChk, setMsmeChk] = useState<{ loading: boolean; result: MsmeResult | null }>({
    loading: false,
    result: null,
  });
  // Tracks the PAN we've already auto-fetched MSME for, so a re-render never re-fetches (which
  // would briefly clear the panel) or clobbers a good result if a retry fails.
  const msmeFetchedFor = useRef<string | null>(null);
  // Drop any fetched MSME profile when the PAN changes.
  useEffect(() => {
    if (
      restoredRef.current.pan !== undefined &&
      restoredRef.current.pan.split('|')[0] === f.pan.trim().toUpperCase()
    ) {
      return; // restored result, still current
    }
    setMsmeChk({ loading: false, result: null });
    msmeFetchedFor.current = null;
  }, [f.pan]);

  const verifyMsme = useCallback(() => {
    const p = f.pan.trim().toUpperCase();
    if (!validatePan(p).valid) {
      setMsmeChk({
        loading: false,
        result: { verified: false, pan: p, message: 'Enter a valid PAN first.' },
      });
      return;
    }
    setMsmeChk({ loading: true, result: null });
    void apiFetch<MsmeResult>('/verification/msme', {
      method: 'POST',
      body: JSON.stringify({ pan: p }),
    })
      .then((r) => setMsmeChk({ loading: false, result: r }))
      .catch((e) =>
        setMsmeChk({
          loading: false,
          result: { verified: false, pan: p, message: e instanceof Error ? e.message : 'Failed.' },
        }),
      );
  }, [f.pan]);

  // Fetch MSME automatically ONLY after the PAN is successfully verified — one less button for the
  // user to find. If the PAN lookup is still running, errored, or returned no record, the MSME API
  // (and the PAN→GST list, which the server gates the same way) is never called. The ref guard
  // ensures exactly one fetch per verified PAN, so later re-renders never clear or re-request it.
  useEffect(() => {
    const p = f.pan.trim().toUpperCase();
    if (!panVerified || panChk.loading || panErr) return;
    // In edit mode the PAN comes back masked — don't auto-fetch MSME against a masked value.
    if (!validatePan(p).valid) return;
    if (msmeFetchedFor.current === p) return;
    // The verified result on screen may still be for the previous PAN while the new one is checked.
    if (panResultFor.current !== p) return;
    msmeFetchedFor.current = p;
    verifyMsme();
  }, [panVerified, panChk.loading, panErr, f.pan, verifyMsme]);

  // --- Bank account -> penny-less verification (EY serviceTypeId 27) + holder-name match ---
  const [bankChk, setBankChk] = useState<{ loading: boolean; result: BankResult | null }>({
    loading: false,
    result: null,
  });
  // Drop any fetched profile when the account or IFSC changes.
  useEffect(() => {
    // Approver's view: show what was submitted; no registry lookups.
    if (viewMode) return;
    const key = `${f.bankAccount.replace(/\s+/g, '')}|${f.ifsc.trim().toUpperCase()}`;
    if (restoredRef.current.bank !== undefined) {
      if (restoredRef.current.bank === key) return; // restored result, still current
      restoredRef.current.bank = undefined;
    }
    setBankChk({ loading: false, result: null });
  }, [f.bankAccount, f.ifsc]);

  const verifyBank = useCallback(() => {
    const acct = f.bankAccount.replace(/\s+/g, '');
    const ifsc = f.ifsc.trim().toUpperCase();
    if (!/^\d{5,20}$/.test(acct) || !validateIfsc(ifsc).valid) {
      setBankChk({
        loading: false,
        result: { verified: false, message: 'Enter a valid account number and IFSC first.' },
      });
      return;
    }
    setBankChk({ loading: true, result: null });
    void apiFetch<BankResult>('/verification/bank', {
      method: 'POST',
      body: JSON.stringify({
        accountNumber: acct,
        ifsc,
        // Names the holder is matched against (≥80% required).
        panName: panChk.result?.fields?.name,
        legalName: gstChk.result?.details?.legalName ?? f.legalName,
        tradeName: gstChk.result?.details?.tradeName ?? f.tradeName,
      }),
    })
      .then((r) => setBankChk({ loading: false, result: r }))
      .catch((e) =>
        setBankChk({
          loading: false,
          result: { verified: false, message: e instanceof Error ? e.message : 'Failed.' },
        }),
      );
  }, [
    f.bankAccount,
    f.ifsc,
    f.legalName,
    f.tradeName,
    panChk.result?.fields?.name,
    gstChk.result?.details?.legalName,
    gstChk.result?.details?.tradeName,
  ]);
  // A result stands only for the exact PAN, name and date it was given for: changing any of them
  // returns the check to "Not Initiated". Nothing is sent to IDfy from here.
  const panRunRef = useRef(0);
  const panBusyRef = useRef(false);
  const panKey = [f.pan.trim().toUpperCase(), f.panHolderName, f.panDob].join('|');
  useEffect(() => {
    if (viewMode) return;
    if (restoredRef.current.pan !== undefined) {
      if (restoredRef.current.pan === panKey) return; // restored from the draft, still current
      restoredRef.current.pan = undefined;
    }
    panRunRef.current += 1;
    panBusyRef.current = false;
    setPanChk({ loading: false, result: null });
  }, [panKey, viewMode]);
  // A different PAN has different GSTINs, so the earlier choice no longer applies.
  const gstPanRef = useRef<string | null>(null);
  useEffect(() => {
    const p = f.pan.trim().toUpperCase();
    if (viewMode || p.includes('•')) return;
    const before = gstPanRef.current;
    gstPanRef.current = p;
    if (before === null || before === p) return;
    if (pendingGstinRef.current !== null) {
      pendingGstinRef.current = null; // the draft has just loaded: keep its GSTIN
      return;
    }
    if (restoredRef.current.pan !== undefined) return;
    setGstOther(false);
    setF((prev) => (prev.gstin ? { ...prev, gstin: '' } : prev));
  }, [f.pan, viewMode]);
  // Leaving the page stops asking for the result; the check itself goes on at the server.
  useEffect(
    () => () => {
      panRunRef.current += 1;
    },
    [],
  );

  const panReady =
    validatePan(f.pan).valid && !!f.panHolderName.trim() && !!f.panDob && f.panDob <= today();
  const verifyPan = useCallback(async () => {
    // The ref stops a second click before the disabled button is drawn; the server refuses
    // duplicates as well.
    if (panBusyRef.current) return;
    panBusyRef.current = true;
    const run = ++panRunRef.current;
    const current = () => panRunRef.current === run;
    const p = f.pan.trim().toUpperCase();
    setPanChk({ loading: true, result: null });
    try {
      let r = await apiFetch<PanResult>('/verification/pan', {
        method: 'POST',
        body: JSON.stringify({ pan: p, name: f.panHolderName.trim(), dob: f.panDob }),
      });
      while (r.status === 'in_progress') {
        await new Promise((done) => setTimeout(done, PAN_POLL_MS));
        if (!current()) return;
        r = await apiFetch<PanResult>(`/verification/pan/${r.id}`);
      }
      if (!current()) return;
      if (r.verified) {
        panResultFor.current = p;
        // The verified holder is the vendor's legal name unless the proposer typed another.
        const name = r.name ?? f.panHolderName.trim();
        setF((prev) => (prev.legalName ? prev : { ...prev, legalName: name }));
      }
      setPanChk({ loading: false, result: r });
    } catch (e) {
      if (!current()) return;
      setPanChk({
        loading: false,
        result: {
          verified: false,
          message: e instanceof Error ? e.message : 'PAN verification failed. Try again.',
        },
      });
    } finally {
      if (current()) panBusyRef.current = false;
    }
  }, [f.pan, f.panHolderName, f.panDob]);

  // Changes the proposer made to their team structure for this case (field -> value).
  const [teamOv, setTeamOv] = useState<Record<string, string>>({});
  const teamOvRef = useRef(teamOv);
  teamOvRef.current = teamOv;

  // Team structure comes from a master table, looked up for the signed-in proposer.
  const [teamInfo, setTeamInfo] = useState<TeamInfo | null>(null);
  // Who the case is for. Empty = the signed-in person; another proposer = raising on their behalf.
  const [proposerId, setProposerId] = useState('');
  const proposerIdRef = useRef(proposerId);
  proposerIdRef.current = proposerId;
  const [proposers, setProposers] = useState<ProposerOption[]>([]);
  useEffect(() => {
    if (viewMode) return;
    let cancelled = false;
    void apiFetch<ProposerOption[]>('/team-structure/proposers')
      .then((r) => {
        if (!cancelled) setProposers(r);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [viewMode]);
  useEffect(() => {
    if (viewMode) return;
    let cancelled = false;
    setTeamInfo(null);
    const q = proposerId ? `?proposerId=${encodeURIComponent(proposerId)}` : '';
    void apiFetch<TeamInfo>(`/team-structure/me${q}`)
      .then((r) => {
        if (cancelled) return;
        setTeamInfo(r);
        // Show the proposer's real id in the dropdown, even for "me".
        if (!proposerId && r.proposer) setProposerId(r.proposer.id);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [proposerId, viewMode]);

  const fRef = useRef(f);
  fRef.current = f;

  const draftBody = useCallback(() => {
    const cur = fRef.current as unknown as Record<string, unknown>;
    const body: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(cur)) {
      if (k === 'partners' || k.startsWith('isec')) continue;
      if (
        k === 'spend' ||
        k === 'contractMonths' ||
        (AGENCY_NUMBER_FIELDS as string[]).includes(k)
      ) {
        if (v) body[k] = Number(v);
        continue;
      }
      // A masked value (••••) is display-only; leaving it out keeps the stored value untouched.
      if (typeof v === 'string' && v.includes('•')) continue;
      body[k] = v;
    }
    for (const q of INFOSEC_QUESTIONS) body[q.key] = cur[q.key] === 'yes';
    body.partners = cur.partners;
    body.references = cur.references;
    body.teamOverrides = teamOvRef.current;
    if (proposerIdRef.current) body.proposerId = proposerIdRef.current;
    body.rcLimits = (cur.rcLimits as RcRow[]).map((r) => ({
      financerName: r.financerName,
      rcLimit: r.rcLimit === '' ? null : Number(r.rcLimit),
      numberOfVehicles: r.numberOfVehicles === '' ? null : Number(r.numberOfVehicles),
      remarks: r.remarks,
    }));
    return body;
  }, []);

  // Single-flight save: edits made while a save is running are sent right after it, in order.
  // `manual` = the Save draft button: that save is recorded in the audit trail (autosaves are not).
  const flushDraft = useCallback(
    async (manual = false): Promise<boolean> => {
      if (submittedRef.current || !fRef.current.categoryKey) return false;
      if (savingRef.current) {
        dirtyRef.current = true;
        if (manual) manualSaveRef.current = true;
        return true;
      }
      savingRef.current = true;
      setDraftSaving(true);
      if (manual) manualSaveRef.current = true;
      try {
        do {
          dirtyRef.current = false;
          const body = JSON.stringify(draftBody());
          const q = manualSaveRef.current ? '?trigger=save' : '';
          manualSaveRef.current = false;
          if (!draftIdRef.current) {
            const r = await apiFetch<{ id: string }>(`/cases/drafts${q}`, { method: 'POST', body });
            draftIdRef.current = r.id;
            setDraftId(r.id);
          } else {
            await apiFetch(`/cases/${draftIdRef.current}/draft${q}`, { method: 'PUT', body });
          }
          setDraftSavedAt(new Date());
          setDraftError(null);
        } while (dirtyRef.current && !submittedRef.current);
        return true;
      } catch (err) {
        setDraftError(err instanceof Error ? err.message : 'Could not save the draft.');
        return false;
      } finally {
        savingRef.current = false;
        setDraftSaving(false);
      }
    },
    [draftBody],
  );

  // Autosave about a second after the proposer stops typing, once there is something to keep.
  useEffect(() => {
    if (kind === 'loading' || kind === 'resubmit' || result || submittedRef.current) return;
    if (!f.categoryKey) return;
    const initialMap = initial as Record<string, unknown>;
    const hasContent = Object.entries(f).some(([k, v]) =>
      k === 'categoryKey'
        ? false
        : Array.isArray(v)
          ? v.some((row) =>
              Object.values(row as unknown as Record<string, string>).some((x) => String(x).trim()),
            )
          : v !== initialMap[k],
    );
    if (!hasContent && !draftIdRef.current) return;
    const t = setTimeout(() => void flushDraft(), 1000);
    return () => clearTimeout(t);
    // A new PAN result is saved with the draft as well.
  }, [kind, f, panChk.result, spocSame, teamOv, proposerId, result, flushDraft]);

  async function discardDraft() {
    const id = draftIdRef.current;
    if (!id) {
      router.push('/cases');
      return;
    }
    if (!window.confirm('Discard this draft? It will be removed from your cases.')) return;
    submittedRef.current = true; // stop autosave from recreating it
    try {
      await apiFetch(`/cases/${id}/draft`, { method: 'DELETE' });
      router.push('/cases');
    } catch (err) {
      submittedRef.current = false;
      setError(err instanceof Error ? err.message : 'Could not discard the draft.');
    }
  }

  // --- Management structure: proprietor / partners / directors / Karta, by constitution ---
  const mgmtRole = managementRole(f.constitution);
  const photoDocType = mgmtRole && MANAGEMENT[mgmtRole].photo ? personPhotoDocType(mgmtRole) : null;
  // Type of constitution: taken from the GST registration when the vendor has one (not editable);
  // otherwise the proposer selects it on page 1, pre-selected from the PAN's holder category.
  const gstConstitution = gstChk.result?.details?.constitutionOfBusiness;
  const hasGst = !!f.gstin.trim() && !noGst;
  const gstFetchFailed = !!gstChk.result && !gstChk.result.verified;
  const constitutionEditable =
    !isForeign && panVerified && !gstConstitution && (!hasGst || gstFetchFailed);
  const panSuggestion = constitutionFromPan(f.pan);
  // The PAN the last pre-selection was made for, and the value it picked.
  const lastAuto = useRef<{ pan?: string; value?: string }>({});
  useEffect(() => {
    if (gstConstitution) {
      const v = constitutionFromGst(gstConstitution);
      if (f.constitution !== v) setConstitution(v);
      return;
    }
    if (!panVerified || lastAuto.current.pan === f.pan) return;
    const prevAuto = lastAuto.current.value;
    lastAuto.current = { pan: f.pan, value: panSuggestion?.value };
    // Keep a choice the proposer made (or a restored draft's); replace only an earlier pre-selection.
    if (panSuggestion && (!f.constitution || f.constitution === prevAuto)) {
      setConstitution(panSuggestion.value);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gstConstitution, panVerified, f.pan, f.constitution, panSuggestion?.value]);
  function setConstitution(value: string) {
    setF((prev) => {
      const role = managementRole(value);
      // A proprietor or Karta is one person: keep the first row (or start one).
      const partners = !role
        ? []
        : MANAGEMENT[role].single
          ? [prev.partners[0] ?? { ...EMPTY_PERSON }]
          : prev.partners;
      return { ...prev, constitution: value, partners };
    });
  }
  // A sole proprietor is the PAN holder: fill the proprietor's name, date of birth and PAN from the
  // verified PAN. Only empty fields are filled, so anything typed or restored is kept.
  const panName = panChk.result?.verified ? f.panHolderName.trim() : '';
  const panDate = panChk.result?.verified ? f.panDob : '';
  useEffect(() => {
    if (mgmtRole !== 'proprietor' || !panChk.result?.verified) return;
    const pan = f.pan.includes('•') ? '' : f.pan.trim().toUpperCase();
    const fromPan: Partial<PartnerRow> = {
      name: panName,
      dob: panDate,
      pan,
    };
    setF((prev) => {
      const row = prev.partners[0] ?? { ...EMPTY_PERSON };
      const patch: Partial<PartnerRow> = {};
      for (const [k, v] of Object.entries(fromPan) as [keyof PartnerRow, string][]) {
        if (v && !row[k].trim()) patch[k] = v;
      }
      if (Object.keys(patch).length === 0) return prev;
      return { ...prev, partners: [{ ...row, ...patch }, ...prev.partners.slice(1)] };
    });
  }, [mgmtRole, panChk.result, panName, panDate, f.pan]);

  // For a company, firm, trust or HUF the PAN's date is its date of incorporation / formation, so it
  // fills the date when empty. A proprietor's PAN date is the person's birth date, so it is not used.
  const panIncorporation =
    !isForeign && f.constitution && f.constitution !== 'sole_proprietorship' ? panDate : '';
  useEffect(() => {
    if (!panIncorporation) return;
    setF((prev) =>
      prev.incorporationDate ? prev : { ...prev, incorporationDate: panIncorporation },
    );
  }, [panIncorporation]);

  // The photograph (Karta of an HUF) is uploaded to the draft and malware-scanned by the API.
  const [photo, setPhoto] = useState<{ name?: string; busy: boolean; error?: string }>({
    busy: false,
  });
  useEffect(() => {
    if (!draftId || !photoDocType) return;
    let cancelled = false;
    void apiFetch<{ docType: string; filename: string }[]>(`/cases/${draftId}/documents`)
      .then((docs) => {
        const d = docs.filter((x) => x.docType === photoDocType).pop();
        if (!cancelled && d) setPhoto((p) => ({ ...p, name: d.filename }));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [draftId, photoDocType]);
  async function uploadPhoto(file: File) {
    if (!photoDocType) return;
    setPhoto((p) => ({ ...p, busy: true, error: undefined }));
    try {
      // The photo belongs to the case, so the draft is saved first.
      if (!draftIdRef.current) await flushDraft();
      const id = draftIdRef.current;
      if (!id) throw new Error('Save the draft first (choose a vendor category).');
      const form = new FormData();
      form.append('file', file);
      form.append('docType', photoDocType);
      form.append('source', 'vendor_form');
      await apiUpload(`/cases/${id}/documents`, form);
      setPhoto({ name: file.name, busy: false });
    } catch (err) {
      setPhoto((p) => ({
        ...p,
        busy: false,
        error: err instanceof Error ? err.message : 'Upload failed.',
      }));
    }
  }

  function addPartner() {
    setF((prev) => ({ ...prev, partners: [...prev.partners, { ...EMPTY_PERSON }] }));
  }
  function removePartner(rows: number[]) {
    setF((prev) => {
      const partners = prev.partners.filter((_, j) => !rows.includes(j));
      // The grid keeps at least one person.
      return partners.length ? { ...prev, partners } : prev;
    });
  }
  function setPartner(i: number, patch: Partial<PartnerRow>) {
    setF((prev) => {
      // The single proprietor / Karta form shows an empty person before any row exists.
      const rows =
        i < prev.partners.length ? prev.partners : [...prev.partners, { ...EMPTY_PERSON }];
      return { ...prev, partners: rows.map((p, j) => (j === i ? { ...p, ...patch } : p)) };
    });
  }

  // --- References (at least two) ---
  function addAgencyRef() {
    setF((prev) => ({
      ...prev,
      agencyReferences: [...prev.agencyReferences, { ...EMPTY_AGENCY_REF }],
    }));
  }
  function removeAgencyRefs(rows: number[]) {
    setF((prev) => {
      const agencyReferences = prev.agencyReferences.filter((_, j) => !rows.includes(j));
      return agencyReferences.length < AGENCY_REFERENCES_MIN ? prev : { ...prev, agencyReferences };
    });
  }
  function setAgencyRef(i: number, patch: Partial<AgencyReference>) {
    setF((prev) => ({
      ...prev,
      agencyReferences: prev.agencyReferences.map((r, j) => (j === i ? { ...r, ...patch } : r)),
    }));
  }
  function addReference() {
    setF((prev) => ({ ...prev, references: [...prev.references, { ...EMPTY_REF }] }));
  }
  function removeReferences(rows: number[]) {
    setF((prev) => {
      const references = prev.references.filter((_, j) => !rows.includes(j));
      return references.length < MIN_REFERENCES ? prev : { ...prev, references };
    });
  }
  function setReference(i: number, patch: Partial<RefRow>) {
    setF((prev) => ({
      ...prev,
      references: prev.references.map((r, j) => (j === i ? { ...r, ...patch } : r)),
    }));
  }

  // --- RC limits (optional) ---
  function addRcLimit() {
    setF((prev) => ({ ...prev, rcLimits: [...prev.rcLimits, { ...EMPTY_RC }] }));
  }
  function removeRcLimits(rows: number[]) {
    setF((prev) => ({ ...prev, rcLimits: prev.rcLimits.filter((_, j) => !rows.includes(j)) }));
  }
  function setRcLimit(i: number, patch: Partial<RcRow>) {
    setF((prev) => ({
      ...prev,
      rcLimits: prev.rcLimits.map((r, j) => (j === i ? { ...r, ...patch } : r)),
    }));
  }

  // --- Multi-step form ---
  const [step, setStep] = useState(0);
  // The pages this vendor goes through, in order. Digi KYC (and the FCU checks) do not apply to a
  // foreign vendor; every vendor ends on the read-only review page, which submits the case.
  // The agreement question applies to every vendor, except a foreign one not signing an agreement.
  const agreementAsked = !isForeign || f.signAgreement === 'yes';
  const agencyAsked = categoryHasAgencyDetails(f.categoryKey);
  const opts = (list: string) => lists[list] ?? [];
  const setList = (k: 'agencyLoanProducts' | 'agencyBuckets' | 'agencyProducts', v: string[]) =>
    setF((prev) => ({ ...prev, [k]: v }));
  const stepOrder = isForeign ? [0, 1, 2, REVIEW_STEP] : [0, 1, 2, DIGI_STEP, REVIEW_STEP];
  const stepPos = Math.max(0, stepOrder.indexOf(step));
  const nextStep = (n: number) => stepOrder[stepOrder.indexOf(n) + 1] ?? n;
  const prevStep = (n: number) => stepOrder[stepOrder.indexOf(n) - 1] ?? n;
  // The proposer's acknowledgement on the review page; asked again whenever they come back to it.
  const [ack, setAck] = useState(false);
  const refPick = useRowPick(f.references.length);
  const agencyRefPick = useRowPick(f.agencyReferences.length);
  const rcPick = useRowPick(f.rcLimits.length);
  // Digi KYC (last step) runs on the saved case: the draft, or the case being amended.
  const kycCaseId = editId || draftId;
  const [digiStatus, setDigiStatus] = useState<string | null>(null);
  const [manualKycDocs, setManualKycDocs] = useState(0);
  // KYC is done when Digi KYC passed, or (manual route) supporting documents are uploaded.
  const kycDone =
    kind === 'resubmit' ||
    (f.kycMode === 'manual'
      ? manualKycDocs > 0
      : f.kycMode !== 'manual' && digiStatus === 'passed');
  // On the review page, read the KYC state from the case (a draft may reopen straight on it, before
  // the KYC page has loaded it).
  useEffect(() => {
    if (step !== REVIEW_STEP || !kycCaseId || isForeign) return;
    if (f.kycMode === 'manual') {
      void apiFetch<{ docType: string; status: string }[]>(`/cases/${kycCaseId}/documents`)
        .then((d) =>
          setManualKycDocs(
            d.filter((x) => x.docType === MANUAL_KYC_DOC_TYPE && x.status === 'CLEAN').length,
          ),
        )
        .catch(() => undefined);
    } else {
      void apiFetch<{ digi: { status: string } }>(`/cases/${kycCaseId}/kyc`)
        .then((k) => setDigiStatus(k.digi.status))
        .catch(() => undefined);
    }
  }, [step, kycCaseId, isForeign, f.kycMode]);
  useEffect(() => {
    if (!stepOrder.includes(step)) setStep(prevStep(REVIEW_STEP));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, isForeign]);
  useEffect(() => {
    if (step !== REVIEW_STEP) setAck(false);
  }, [step]);
  useEffect(() => {
    if (step === DIGI_STEP && !kycCaseId && kind !== 'resubmit') void flushDraft();
  }, [step, kycCaseId, kind, flushDraft]);

  // Remember the page per draft, so reopening a draft returns to it.
  useEffect(() => {
    if (!draftId) return;
    try {
      localStorage.setItem(`vop.draft-page.${draftId}`, String(step));
    } catch {
      /* storage blocked: the draft reopens on the first page */
    }
  }, [draftId, step]);
  const formRef = useRef<HTMLFormElement>(null);

  // Problems that must be fixed before leaving a step (beyond the browser's own required checks).
  function stepProblem(n: number): string | null {
    if (n === 0) {
      if (!unlocked) {
        return panStatus === 'in_progress'
          ? 'PAN verification is in progress. Wait for the result before continuing.'
          : panStatus === 'partially_matched'
            ? 'The PAN is only partially matched. Correct the name or date and verify it again.'
            : "Verify the vendor's PAN, holder name and date before continuing.";
      }
      if (panErr || gstErr || ifscErr || swiftErr) {
        return 'Fix the highlighted PAN / GST / IFSC / SWIFT fields before continuing.';
      }
      if (gstList.length > 0 && !f.gstin.trim()) {
        return "Select the vendor's GSTIN, or choose Other to enter one.";
      }
      if (!f.incorporationDate) {
        return 'Enter the date of incorporation / commencement of business.';
      }
      if (!f.addressOwnership) {
        return 'Choose whether the registered address is owned, leased or rented.';
      }
      if (!f.constitution) {
        return hasGst && !constitutionEditable
          ? 'Fetch the GST details to fill in the type of constitution.'
          : 'Select the type of constitution.';
      }
      if (sigPanErr || sigMobileErr || sigEmailErr || spocEmailErr || spocPhoneErr) {
        return 'Fix the highlighted signatory and SPOC fields before continuing.';
      }
    }
    if (n === DIGI_STEP && !kycDone) {
      return !f.kycMode
        ? 'Choose how to complete KYC: Digi KYC or manual.'
        : f.kycMode === 'manual'
          ? 'Upload the KYC supporting documents before continuing.'
          : 'Complete Digi KYC before continuing.';
    }
    if (n === 2) {
      if (isForeign && !f.signAgreement) {
        return 'Answer whether to proceed with signing the vendor agreement.';
      }
      if (agreementAsked && !f.agreementMode) {
        return 'Choose how the vendor agreement will be signed.';
      }
      if (!isecAnswered) return 'Answer all Information security questions before continuing.';
      if (agencyAsked && !f.agencyRelatedParty) {
        return 'Answer whether the agency is related to Hero FinCorp or any Hero group company.';
      }
    }
    return null;
  }

  // Moving forward validates the step being left, so errors surface where the field is.
  function goTo(target: number) {
    if (target > step) {
      // Every required field on this page first: each one missing is outlined in red and the page
      // scrolls to the first (lib/validation.ts). Then the rules that live in code.
      if (!revealInvalid(formRef.current?.querySelector(`[data-step="${step}"]`))) {
        setError('Fill in the highlighted fields to continue.');
        return;
      }
      const problem = stepProblem(step);
      if (problem) {
        setError(problem);
        return;
      }
    }
    setError(null);
    setStep(target);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // Approve, or send back with a remark. SCM and RCM give a remark for both.
  async function decideGate(decision: 'approve' | 'sendback') {
    const note = evalRemark.trim();
    if (!note && (gate !== 'evaluation' || decision === 'sendback')) {
      setError(
        gate !== 'evaluation'
          ? 'Give a remark before you approve or send back.'
          : 'Give a remark saying what needs correcting.',
      );
      return;
    }
    setError(null);
    setEvalBusy(decision);
    try {
      await apiFetch(`/cases/${editId}/stage/${gate}/decision`, {
        method: 'POST',
        body: JSON.stringify(
          decision === 'approve' && gate === 'evaluation' ? { decision } : { decision, note },
        ),
      });
      router.push(
        `/stages/${gate}?done=${encodeURIComponent(viewCase?.ref ?? '')}&decision=${decision}`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The decision could not be saved.');
      setEvalBusy(null);
    }
  }

  const draftControls = kind !== 'resubmit' && (
    <>
      <button
        className="btn btn--ghost"
        type="button"
        disabled={busy || draftSaving}
        onClick={() => void flushDraft(true)}
      >
        {draftSaving ? 'Saving…' : 'Save draft'}
      </button>
      {draftId && (
        <button
          className="btn btn--ghost"
          type="button"
          disabled={busy}
          onClick={() => void discardDraft()}
        >
          Discard draft
        </button>
      )}
      <span className={draftError ? 'error tiny' : 'muted tiny'} role="status" aria-live="polite">
        {draftError
          ? `Couldn't save the draft: ${draftError}`
          : draftSavedAt
            ? `Draft saved ${draftSavedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · find it in Cases · autosaves as you type`
            : 'Autosaves as you type and appears in your case list'}
      </span>
    </>
  );

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    // A case is submitted only from the review page, once the proposer has acknowledged the
    // details, and (except for a foreign vendor or a resubmission) after Digi KYC is completed.
    if (step !== REVIEW_STEP) return;
    if (!ack) {
      setError('Tick the confirmation that the documents are uploaded and the details match them.');
      return;
    }
    if (!isForeign && !kycDone) {
      setError(
        f.kycMode === 'manual'
          ? 'Upload the KYC supporting documents before submitting the case.'
          : 'Complete Digi KYC before submitting the case.',
      );
      return;
    }
    if (
      panErr ||
      gstErr ||
      ifscErr ||
      sigPanErr ||
      sigMobileErr ||
      sigEmailErr ||
      spocEmailErr ||
      spocPhoneErr
    ) {
      setError('Fix the highlighted PAN / GST / IFSC / signatory fields before submitting.');
      return;
    }
    if (!isecAnswered) {
      setError('Answer all Information security questions before submitting.');
      return;
    }
    // A collection agency gives its references in "Reference given by agency" instead.
    if (!agencyAsked && f.references.length < MIN_REFERENCES) {
      setError(
        `Add at least two ${referencesTitle(f.categoryKey).toLowerCase()} before submitting.`,
      );
      return;
    }
    if (!f.constitution) {
      setError('Select the type of constitution on the Vendor & tax page.');
      setStep(0);
      return;
    }
    if (mgmtRole && photoDocType && !photo.name) {
      setError(`Upload the photograph of the ${MANAGEMENT[mgmtRole].noun}.`);
      setStep(3);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const payload: Record<string, unknown> = { ...f };
      // Only the fields asked for this constitution are sent (e.g. no mobile for a proprietor).
      const asked = mgmtRole ? MANAGEMENT[mgmtRole].fields : [];
      payload.partners = (mgmtRole ? f.partners : []).map((p) => {
        const row: Record<string, string> = {};
        for (const k of asked) {
          const v = k === 'pan' ? p.pan.trim().toUpperCase() : p[k].trim();
          if (k === 'spouseName' && p.maritalStatus !== 'Married') continue;
          if (v) row[k] = v;
        }
        return row;
      });
      payload.teamOverrides = teamOv;
      if (proposerId) payload.proposerId = proposerId;
      // A collection agency gives its references in "Reference given by agency" only.
      payload.references = (agencyAsked ? [] : f.references).map((r) => ({
        contactName: r.contactName.trim(),
        businessName: r.businessName.trim(),
        registeredAddress: r.registeredAddress.trim(),
        contactNumber: r.contactNumber.trim(),
        email: r.email.trim(),
      }));
      payload.rcLimits = (categoryHasRcLimits(f.categoryKey) ? f.rcLimits : []).map((r) => ({
        financerName: r.financerName.trim(),
        rcLimit: Number(r.rcLimit),
        numberOfVehicles: Number(r.numberOfVehicles),
        ...(r.remarks.trim() ? { remarks: r.remarks.trim() } : {}),
      }));
      payload.spend = f.spend ? Number(f.spend) : undefined;
      for (const k of AGENCY_NUMBER_FIELDS) payload[k] = f[k] === '' ? undefined : Number(f[k]);
      payload.contractMonths = f.contractMonths ? Number(f.contractMonths) : undefined;
      for (const k of [
        'tradeName',
        'businessAddress',
        'addressState',
        'addressCity',
        'addressPostalCode',
        'contactName',
        'contactEmail',
        'contactPhone',
        'signatoryName',
        'signatoryEmail',
        'signatoryMobile',
        'signatoryPan',
        'pan',
        'gstin',
        'ifsc',
        'swiftCode',
        'bankHolderName',
        'signAgreement',
        'kycMode',
        'agreementMode',
        'addressOwnership',
        'incorporationDate',
        'agencyRelatedParty',
        'agencyAppointedFor',
        'agencyAdditional',
        'agencyOtherBusiness',
        'agencyReason',
        'agencyTargets',
        'agencyLocations',
        'agencyCanInvest',
        'agencyDcaPersonMet',
        'agencyDcaStayingSince',
        'agencyDcaOwnership',
        'agencyDcaPermanentAddress',
        'agencyDcaOrgProcess',
        'bankAccount',
        'bankName',
        'branch',
        'businessUnit',
        'costCentre',
        'natureOfService',
        'coiDetails',
        'subCategoryKey',
      ])
        if (!payload[k]) delete payload[k];
      // Masked values (••••) are display-only. Sending them back would be rejected as an invalid
      // PAN; leaving them out keeps the stored encrypted value untouched.
      for (const k of ['pan', 'bankAccount', 'signatoryPan']) {
        const v = payload[k];
        if (typeof v === 'string' && v.includes('•')) delete payload[k];
      }
      // Convert the InfoSec questionnaire answers to booleans the API expects.
      for (const q of INFOSEC_QUESTIONS)
        payload[q.key] = (f as unknown as Record<string, string>)[q.key] === 'yes';
      // A case is submitted from its saved draft: make sure one exists.
      if (!editId && !draftIdRef.current) await flushDraft();
      // Stop autosave and let any save in flight finish, so a stale save cannot land after submit.
      submittedRef.current = true;
      for (let i = 0; i < 100 && savingRef.current; i++)
        await new Promise((r) => setTimeout(r, 50));
      const target = editId || draftIdRef.current;
      const res = target
        ? await apiFetch<CreateResult>(`/cases/${target}`, {
            method: 'PATCH',
            body: JSON.stringify(payload),
          })
        : await apiFetch<CreateResult>('/cases', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
      setResult({ ...res, duplicates: res.duplicates ?? [] });
    } catch (err) {
      submittedRef.current = false; // let autosave resume so edits are not lost
      // Field errors from the server are shown as plain lines, on the page that holds the problem.
      const friendly =
        err instanceof ApiError && err.status === 400 ? explainValidation(err.message) : null;
      if (friendly) {
        setError(friendly.text);
        setStep(friendly.step);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        setError(err instanceof Error ? err.message : 'Submit failed.');
      }
    } finally {
      setBusy(false);
    }
  }

  // Submitted: a confirmation popup, then on to the case's details page.
  if (result) {
    return (
      <main className="wrap">
        <SubmittedDialog
          caseRef={result.ref}
          resubmitted={kind === 'resubmit'}
          evaluation={categoryHasEvaluation(f.categoryKey)}
          onOpen={() => router.push(`/cases/${result.id}`)}
          onList={() => router.push('/cases')}
        />
      </main>
    );
  }

  // Asked with the address: when the business started, and whether the premises are its own.
  const incorporationField = (
    <label>
      <span>
        Date of incorporation / commencement of business
        <span className="req-star" aria-hidden="true">
          *
        </span>
      </span>
      <input
        type="date"
        required
        max={new Date().toISOString().slice(0, 10)}
        value={f.incorporationDate}
        onChange={(e) => set('incorporationDate', e.target.value)}
      />
      {panIncorporation && f.incorporationDate === panIncorporation && (
        <span className="field-hint">From the PAN. Change it if needed.</span>
      )}
    </label>
  );
  // Asked right where the vendor's address is shown (GST details) or entered (no GST / foreign).
  const ownershipField = (
    <div className="own-q" role="radiogroup" aria-labelledby="own-q-label" aria-required="true">
      <span id="own-q-label" className="own-q__label">
        Ownership status of the registered address?
        <span className="req-star" aria-hidden="true">
          *
        </span>
      </span>
      <div className="own-q__opts">
        {ADDRESS_OWNERSHIPS.map((o) => (
          <label key={o} className={`own-q__opt${f.addressOwnership === o ? ' is-on' : ''}`}>
            <input
              type="radio"
              name="addressOwnership"
              value={o}
              required
              checked={f.addressOwnership === o}
              onChange={() => set('addressOwnership', o)}
            />
            {ADDRESS_OWNERSHIP_LABELS[o]}
          </label>
        ))}
      </div>
    </div>
  );

  return (
    <main className="wrap caseform">
      {viewMode && (
        <p className="crumbs">
          <Link href={`/stages/${gate}`}>{STAGE_LABELS[gate]} queue</Link>
          {viewCase?.ref ? ` · ${viewCase.ref}` : ''}
        </p>
      )}
      {!viewMode && (
        <ol className="csteps fsteps" aria-label="Steps to raise the case">
          {stepOrder.map((n, i) => {
            const state = i < stepPos ? 'done' : i === stepPos ? 'current' : 'todo';
            return (
              <li
                key={n}
                className={`csteps__item is-${state}`}
                aria-current={state === 'current' ? 'step' : undefined}
              >
                <span className="csteps__dot" aria-hidden="true">
                  {state === 'done' ? <Icon name="tick" size={16} /> : i + 1}
                </span>
                <span className="csteps__label">{i === 0 ? 'Draft request' : STEPS[n].title}</span>
                <span className="csteps__state">
                  {state === 'done' ? 'Completed' : state === 'current' ? 'In Progress' : 'Pending'}
                </span>
              </li>
            );
          })}
        </ol>
      )}
      {remarks.length > 0 && (
        <div className="rv-alert rv-alert--warn" role="status">
          <Icon name="undo" size={18} />
          <div>
            <strong>Sent back for changes</strong>
            <ul className="rv-remarks">
              {remarks.map((r) => (
                <li key={r.team}>
                  <strong>
                    {r.team}
                    {r.by ? ` (${r.by})` : ''}:
                  </strong>{' '}
                  {r.note}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
      {error && (
        <p className="error" role="alert" style={{ whiteSpace: 'pre-line' }}>
          {error}
        </p>
      )}

      <p className="sr-only" aria-live="polite">
        Step {stepPos + 1} of {stepOrder.length}: {STEPS[step].title}
      </p>

      <form
        ref={formRef}
        onSubmit={submit}
        onKeyDown={(e) => {
          // Enter in a text box must advance the step, not submit a half-filled case.
          if (
            e.key === 'Enter' &&
            step !== REVIEW_STEP &&
            (e.target as HTMLElement).tagName === 'INPUT'
          ) {
            e.preventDefault();
            goTo(nextStep(step));
          }
        }}
      >
        {unlocked && step === REVIEW_STEP && (
          <ReviewHero
            viewFor={viewMode ? gate : undefined}
            // Evaluation Card decides from the top of the card, so a long request need not be scrolled.
            actions={
              viewMode && gate === 'evaluation' && viewCase?.awaiting ? (
                <>
                  <button
                    type="button"
                    className="btn"
                    disabled={!!evalBusy}
                    onClick={() => void decideGate('approve')}
                  >
                    {evalBusy === 'approve' ? 'Approving…' : 'Approve'}
                  </button>
                  <button
                    type="button"
                    className="btn btn--ghost"
                    disabled={!!evalBusy}
                    onClick={() => {
                      setSendBackOpen(true);
                      // The remark box is with the decision at the end of the page.
                      requestAnimationFrame(() =>
                        document
                          .querySelector('.evd')
                          ?.scrollIntoView({ behavior: 'smooth', block: 'center' }),
                      );
                    }}
                  >
                    Send back for correction
                  </button>
                </>
              ) : undefined
            }
            name={f.legalName}
            sub={[
              selectedCat?.name,
              subs.find((x) => x.key === f.subCategoryKey)?.name,
              isConstitution(f.constitution) ? CONSTITUTION_LABELS[f.constitution] : undefined,
            ]
              .filter(Boolean)
              .join(' · ')}
            badges={[
              ...(isForeign ? [{ label: 'Foreign vendor', tone: 'info' as const }] : []),
              ...(!isForeign && panVerified
                ? [{ label: 'PAN verified', tone: 'ok' as const }]
                : []),
              ...(gstChk.result?.verified ? [{ label: 'GST verified', tone: 'ok' as const }] : []),
              ...(!isForeign && bankChk.result?.verified
                ? [
                    bankChk.result.details?.active
                      ? { label: 'Bank account active', tone: 'ok' as const }
                      : { label: 'Bank account inactive', tone: 'warn' as const },
                  ]
                : []),
              ...(!isForeign
                ? [
                    f.kycMode === 'manual'
                      ? manualKycDocs > 0
                        ? {
                            label: `Manual KYC · ${manualKycDocs} document${manualKycDocs === 1 ? '' : 's'}`,
                            tone: 'ok' as const,
                          }
                        : { label: 'Manual KYC · no documents', tone: 'warn' as const }
                      : digiStatus === 'passed' || kind === 'resubmit'
                        ? { label: 'Digi KYC completed', tone: 'ok' as const }
                        : { label: 'Digi KYC pending', tone: 'warn' as const },
                  ]
                : []),
              ...(agreementAsked && f.agreementMode
                ? [
                    f.agreementMode === 'digital'
                      ? { label: 'Agreement: digital signature', tone: 'info' as const }
                      : { label: 'Agreement: manual signature', tone: 'info' as const },
                  ]
                : []),
            ]}
          />
        )}
        {scmView && step === REVIEW_STEP && (
          <>
            <ScmDecision
              gate={gate}
              awaiting={!!viewCase?.awaiting}
              busy={evalBusy}
              remark={evalRemark}
              onRemark={setEvalRemark}
              onDecide={decideGate}
            />
            <button
              type="button"
              className="btn btn--ghost"
              aria-expanded={detailsOpen}
              aria-controls="request-details"
              onClick={() => setDetailsOpen((o) => !o)}
            >
              {detailsOpen ? 'Hide case details' : 'View case details'}
            </button>
          </>
        )}
        <div id="request-details" hidden={hideDetails}>
          <div data-step="0" hidden={step !== 0 && step !== REVIEW_STEP}>
            {step === REVIEW_STEP && (
              <ReviewBar
                title="Vendor & tax details"
                onEdit={viewMode ? undefined : () => goTo(0)}
              />
            )}
            <fieldset className="formstep" disabled={step === REVIEW_STEP}>
              <section className="card">
                <SectionTitle icon="building">Vendor</SectionTitle>
                <div className="grid2">
                  <label>
                    Vendor category
                    <select
                      value={f.categoryKey}
                      onChange={(e) => setCategory(e.target.value)}
                      required
                    >
                      {cats.map((c) => (
                        <option key={c.key} value={c.key}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Sub vendor category
                    <select
                      value={f.subCategoryKey}
                      onChange={(e) => set('subCategoryKey', e.target.value)}
                      disabled={subs.length === 0}
                      required={subs.length > 0}
                    >
                      <option value="">
                        {subs.length === 0 ? 'None for this category' : 'Select a sub-category…'}
                      </option>
                      {subs.map((s) => (
                        <option key={s.key} value={s.key}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </section>

              <section className="card">
                <SectionTitle icon="receipt">
                  {isForeign ? 'Vendor details' : 'Tax identifiers'}
                </SectionTitle>
                <div className="grid2">
                  {!isForeign && (
                    <label>
                      PAN No.
                      <input
                        value={f.pan}
                        onChange={(e) => set('pan', e.target.value.toUpperCase())}
                        placeholder="ABCDE1234F"
                        maxLength={10}
                        readOnly={panLocked || panChk.loading}
                        className={panErr ? 'is-invalid' : ''}
                      />
                      {panErr ? <span className="field-err">{panErr}</span> : null}
                    </label>
                  )}
                  {!isForeign && (!panLocked || f.panHolderName) && (
                    <label>
                      PAN holder name (as per PAN)
                      <input
                        value={f.panHolderName}
                        onChange={(e) => set('panHolderName', e.target.value)}
                        placeholder="Exactly as printed on the PAN card"
                        maxLength={200}
                        readOnly={panLocked || panChk.loading}
                      />
                    </label>
                  )}
                  {!isForeign && (!panLocked || f.panDob) && (
                    <label>
                      {panDateLabel(f.pan)}
                      <input
                        type={masked(f.panDob) ? 'text' : 'date'}
                        max={today()}
                        value={f.panDob}
                        onChange={(e) => set('panDob', e.target.value)}
                        readOnly={panLocked || panChk.loading}
                      />
                    </label>
                  )}
                  {!isForeign && (
                    <div className="span2 pan-verify">
                      {!panLocked && (
                        <button
                          type="button"
                          className="btn btn--sm"
                          onClick={() => void verifyPan()}
                          disabled={!panReady || panChk.loading || panVerified}
                        >
                          {panChk.loading
                            ? 'Verifying…'
                            : panStatus === 'failed' || panStatus === 'partially_matched'
                              ? 'Verify again'
                              : 'Verify PAN'}
                        </button>
                      )}
                      <span className="pan-verify__state" role="status">
                        <span className={`pill pill--${PAN_STATUS_TONE[panStatus]}`}>
                          {PAN_CHECK_STATUS_LABELS[panStatus]}
                        </span>
                        <span
                          className={
                            panStatus === 'failed' || panStatus === 'partially_matched'
                              ? 'field-err'
                              : 'field-cap'
                          }
                        >
                          {panLocked
                            ? 'PAN verified when this case was raised.'
                            : panStatus === 'not_initiated'
                              ? 'Enter the PAN, holder name and date, then verify. The rest of the form opens once they all match.'
                              : panStatus === 'in_progress'
                                ? 'Checking with the income-tax records. This can take up to two minutes.'
                                : panStatus === 'verified'
                                  ? 'PAN, name and date all match.'
                                  : panChk.result?.message}
                        </span>
                      </span>
                      {panVerified && msmeChk.loading ? (
                        <span className="field-cap">Checking MSME / Udyam registration…</span>
                      ) : panVerified && msmeChk.result && !msmeChk.result.verified ? (
                        <span className="field-cap">
                          {msmeChk.result.message ?? 'No MSME / Udyam registration for this PAN.'}
                        </span>
                      ) : null}
                    </div>
                  )}
                  {panVerified && panLocked && (
                    <label>
                      GST No.
                      <div className="field-action">
                        <div className="field-action__input">
                          <input
                            value={f.gstin}
                            onChange={(e) => set('gstin', e.target.value.toUpperCase())}
                            placeholder="27ABCDE1234F1Z5"
                            maxLength={15}
                            className={gstErr ? 'is-invalid' : ''}
                          />
                        </div>
                        <button
                          type="button"
                          className="btn btn--sm"
                          onClick={verifyGst}
                          disabled={
                            gstChk.loading || !/^[0-9A-Z]{15}$/.test(f.gstin.trim().toUpperCase())
                          }
                        >
                          {gstChk.loading ? 'Fetching GST details…' : 'Fetch GST details'}
                        </button>
                      </div>
                      {gstErr ? <span className="field-err">{gstErr}</span> : null}
                      {gstChk.result && !gstChk.result.verified && gstChk.result.message ? (
                        <span className="field-hint">{gstChk.result.message}</span>
                      ) : null}
                    </label>
                  )}
                  {panVerified && !panLocked && (
                    <label>
                      GST No.
                      <div className="field-action">
                        <div className="field-action__input">
                          <select
                            value={gstOther ? '__other__' : f.gstin}
                            onChange={(e) => {
                              const v = e.target.value;
                              if (v === '__other__') {
                                setGstOther(true);
                                set('gstin', '');
                              } else {
                                setGstOther(false);
                                set('gstin', v);
                              }
                            }}
                          >
                            <option value="">
                              {panChk.loading
                                ? 'Fetching GSTINs…'
                                : gstList.length
                                  ? 'Select GSTIN…'
                                  : 'No GSTINs found for this PAN'}
                            </option>
                            {gstList.map((g) => (
                              <option key={g.gstin} value={g.gstin}>
                                {g.gstin}
                                {g.authStatus ? ` (${g.authStatus})` : ''}
                              </option>
                            ))}
                            <option value="__other__">Other (enter manually)</option>
                          </select>
                          {gstOther && (
                            <input
                              value={f.gstin}
                              onChange={(e) => set('gstin', e.target.value.toUpperCase())}
                              placeholder="27ABCDE1234F1Z5"
                              maxLength={15}
                              className={gstErr ? 'is-invalid' : ''}
                              style={{ marginTop: 6 }}
                            />
                          )}
                        </div>
                        <button
                          type="button"
                          className="btn btn--sm"
                          onClick={verifyGst}
                          disabled={
                            gstChk.loading || !/^[0-9A-Z]{15}$/.test(f.gstin.trim().toUpperCase())
                          }
                        >
                          {gstChk.loading ? 'Fetching GST details…' : 'Fetch GST details'}
                        </button>
                      </div>
                      {gstErr ? (
                        <span className="field-err">{gstErr}</span>
                      ) : gstRes?.valid && f.pan ? (
                        <span className="field-ok">GSTIN valid and matches PAN.</span>
                      ) : null}
                      {gstChk.result && !gstChk.result.verified && gstChk.result.message ? (
                        <span className="field-hint">{gstChk.result.message}</span>
                      ) : null}
                    </label>
                  )}

                  {/* With a GST registration the type comes from the GST details below; only a vendor
                  without one (or whose GST lookup failed) has it selected here. */}
                  {constitutionEditable && (
                    <label className="span2">
                      Type of constitution
                      <select
                        value={f.constitution}
                        required
                        onChange={(e) => setConstitution(e.target.value)}
                      >
                        <option value="">Select</option>
                        {CONSTITUTIONS.map((c) => (
                          <option key={c} value={c}>
                            {CONSTITUTION_LABELS[c]}
                          </option>
                        ))}
                      </select>
                      {panSuggestion && f.constitution === panSuggestion.value && (
                        <span className="field-hint">
                          {(panSuggestion.note ?? 'Selected from the PAN.') +
                            ' Change it if needed.'}
                        </span>
                      )}
                    </label>
                  )}

                  {(noGst || isForeign) && (
                    <fieldset className="span2 noGst">
                      <legend>Vendor address</legend>
                      <div className="grid2">
                        <label className="span2">
                          Legal name
                          <input
                            required
                            maxLength={200}
                            value={f.legalName}
                            onChange={(e) => set('legalName', e.target.value)}
                            autoComplete="organization"
                          />
                        </label>
                        <label className="span2">
                          Full address
                          <textarea
                            required
                            maxLength={500}
                            rows={2}
                            value={f.businessAddress}
                            onChange={(e) => set('businessAddress', e.target.value)}
                            placeholder="Building, street, area"
                            autoComplete="street-address"
                          />
                        </label>
                        <label>
                          Country
                          <select
                            required
                            value={f.addressCountry}
                            onChange={(e) =>
                              setF((prev) => ({
                                ...prev,
                                addressCountry: e.target.value,
                                // The state belongs to the previous country.
                                addressState: '',
                              }))
                            }
                            autoComplete="country-name"
                          >
                            <option value="">{countries ? 'Select country…' : 'Loading…'}</option>
                            {f.addressCountry &&
                              !countries?.some((c) => c.name === f.addressCountry) && (
                                <option value={f.addressCountry}>{f.addressCountry}</option>
                              )}
                            {countries?.map((c) => (
                              <option key={c.code} value={c.name}>
                                {c.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          State
                          <select
                            required
                            value={f.addressState}
                            onChange={(e) => set('addressState', e.target.value)}
                            disabled={!f.addressCountry.trim()}
                            autoComplete="address-level1"
                          >
                            <option value="">
                              {f.addressCountry.trim()
                                ? 'Select state…'
                                : 'Select the country first'}
                            </option>
                            {f.addressState && !stateOptions.includes(f.addressState) && (
                              <option value={f.addressState}>{f.addressState}</option>
                            )}
                            {stateOptions.map((st) => (
                              <option key={st} value={st}>
                                {st}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          City
                          <input
                            required
                            maxLength={100}
                            value={f.addressCity}
                            onChange={(e) => set('addressCity', e.target.value)}
                            autoComplete="address-level2"
                          />
                        </label>
                        <label>
                          {pinIndia ? 'PIN code' : 'Zip code'}
                          <input
                            required
                            value={f.addressPostalCode}
                            onChange={(e) =>
                              set(
                                'addressPostalCode',
                                pinIndia
                                  ? e.target.value.replace(/\D/g, '').slice(0, 6)
                                  : e.target.value.slice(0, 12),
                              )
                            }
                            {...(pinIndia
                              ? {
                                  inputMode: 'numeric' as const,
                                  pattern: '[1-9][0-9]{5}',
                                  title: 'PIN code must be 6 digits.',
                                }
                              : { pattern: '[A-Za-z0-9][A-Za-z0-9 \\-]{1,10}' })}
                            autoComplete="postal-code"
                          />
                        </label>
                        {incorporationField}
                        {ownershipField}
                      </div>
                    </fieldset>
                  )}

                  {/* A foreign vendor: the type of constitution and the services, after the address. */}
                  {isForeign && (
                    <>
                      <label>
                        Type of constitution
                        <select
                          value={f.constitution}
                          required
                          onChange={(e) => setConstitution(e.target.value)}
                        >
                          <option value="">Select</option>
                          {CONSTITUTIONS.map((c) => (
                            <option key={c} value={c}>
                              {CONSTITUTION_LABELS[c]}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Type of services
                        <input
                          required
                          maxLength={500}
                          value={f.natureOfService}
                          onChange={(e) => set('natureOfService', e.target.value)}
                          placeholder="e.g. Software licences, consulting, logistics"
                        />
                      </label>
                    </>
                  )}

                  {panChk.result?.verified && panChk.result.fields && (
                    <div className="span2 panbox">
                      <div className="panbox__head">
                        <strong className="panbox__title">PAN details</strong>
                        <span className="pill pill--ok">Verified</span>
                        <span className="muted">income-tax registry</span>
                      </div>
                      <dl className="panbox__grid">
                        <Detail label="Name" value={panChk.result.fields.name} />
                        <Detail label="PAN status" value={panChk.result.fields.panStatus} />
                        <Detail
                          label="Aadhaar link status"
                          value={panChk.result.fields.aadhaarStatus ?? 'Not available'}
                        />
                      </dl>
                    </div>
                  )}

                  {gstChk.result?.verified && gstChk.result.details && (
                    <div className="span2 panbox">
                      <div className="panbox__head">
                        <strong className="panbox__title">GST registration</strong>
                        <span
                          className={`pill ${
                            /active/i.test(gstChk.result.details.gstStatus ?? '')
                              ? 'pill--ok'
                              : 'pill--warn'
                          }`}
                        >
                          {gstChk.result.details.gstStatus ?? 'status unknown'}
                        </span>
                        <span className="muted">{gstChk.result.details.gstin}</span>
                      </div>
                      <dl className="panbox__grid">
                        <Detail label="Legal name" value={gstChk.result.details.legalName} />
                        <Detail label="Trade name" value={gstChk.result.details.tradeName} />
                        <Detail
                          label="Constitution of business"
                          value={gstChk.result.details.constitutionOfBusiness}
                        />
                        <Detail label="Taxpayer type" value={gstChk.result.details.taxPayerType} />
                        <Detail label="GST status" value={gstChk.result.details.gstStatus} />
                        <Detail
                          label="Registration date"
                          value={gstChk.result.details.registrationDate}
                        />
                        <Detail
                          label="Principal place of business"
                          value={gstChk.result.details.principalAddress}
                        />
                        <Detail label="State" value={gstChk.result.details.state} />
                        <Detail label="City" value={gstChk.result.details.city} />
                        <Detail label="Pincode" value={gstChk.result.details.pincode} />
                      </dl>
                      {gstChk.result.details.latestFiling && (
                        <div className="panbox__sub">
                          <h3>Latest filing</h3>
                          <dl className="panbox__grid">
                            <Detail
                              label="Filing year"
                              value={gstChk.result.details.latestFiling.filingYear}
                            />
                            <Detail
                              label="Period"
                              value={gstChk.result.details.latestFiling.monthOfFiling}
                            />
                            <Detail
                              label="Return type"
                              value={gstChk.result.details.latestFiling.gstType}
                            />
                            <Detail
                              label="Mode"
                              value={gstChk.result.details.latestFiling.methodOfFilling}
                            />
                            <Detail
                              label="Filed on"
                              value={gstChk.result.details.latestFiling.dateOfFiling}
                            />
                            <Detail
                              label="Status"
                              value={gstChk.result.details.latestFiling.gstStatus}
                            />
                          </dl>
                        </div>
                      )}
                    </div>
                  )}

                  {unlocked && !(noGst || isForeign) && (
                    <>
                      {incorporationField}
                      {ownershipField}
                    </>
                  )}

                  {msmeChk.result?.verified && msmeChk.result.details && (
                    <div className="span2 panbox">
                      <div className="panbox__head">
                        <strong className="panbox__title">MSME / Udyam registration</strong>
                        <span className="pill pill--ok">
                          {msmeChk.result.details.enterpriseType ?? 'Registered'}
                        </span>
                        <span className="muted">{msmeChk.result.pan}</span>
                      </div>
                      <dl className="panbox__grid">
                        <Detail
                          label="Udyam / MSME number"
                          value={msmeChk.result.details.udyamNumber}
                        />
                        <Detail
                          label="Registration date"
                          value={msmeChk.result.details.registrationDate}
                        />
                        <Detail
                          label="Organization type"
                          value={msmeChk.result.details.organizationType}
                        />
                        <Detail
                          label="Enterprise type"
                          value={msmeChk.result.details.enterpriseType}
                        />
                        <Detail
                          label="Enterprise name"
                          value={msmeChk.result.details.officialName}
                        />
                        <Detail
                          label="Major activity"
                          value={msmeChk.result.details.majorActivity}
                        />
                      </dl>
                    </div>
                  )}
                </div>
              </section>

              {unlocked && (
                <>
                  <section className="card">
                    <SectionTitle icon="bank">Bank details</SectionTitle>
                    <div className="grid2">
                      {isForeign && (
                        <label className="span2">
                          Account holder name
                          <input
                            required
                            maxLength={200}
                            value={f.bankHolderName}
                            onChange={(e) => set('bankHolderName', e.target.value)}
                            placeholder="As registered with the bank"
                          />
                        </label>
                      )}
                      <label>
                        Bank account no.
                        <input
                          required={isForeign}
                          maxLength={isForeign ? 34 : undefined}
                          value={f.bankAccount}
                          onChange={(e) => set('bankAccount', e.target.value)}
                          placeholder={isForeign ? 'Account number or IBAN' : undefined}
                        />
                      </label>
                      {isForeign ? (
                        <label>
                          SWIFT code
                          <input
                            required
                            value={f.swiftCode}
                            onChange={(e) =>
                              set('swiftCode', e.target.value.toUpperCase().replace(/\s+/g, ''))
                            }
                            placeholder="DEUTDEFF500"
                            maxLength={11}
                            className={swiftErr ? 'is-invalid' : ''}
                          />
                          {swiftErr && <span className="field-err">{swiftErr}</span>}
                        </label>
                      ) : (
                        <label>
                          IFSC code
                          <input
                            value={f.ifsc}
                            onChange={(e) => set('ifsc', e.target.value.toUpperCase())}
                            placeholder="HDFC0001234"
                            maxLength={11}
                            className={ifscErr ? 'is-invalid' : ''}
                          />
                          {ifscErr ? (
                            <span className="field-err">{ifscErr}</span>
                          ) : ifscBusy ? (
                            <span className="field-hint">Looking up bank…</span>
                          ) : ifscNote ? (
                            <span className="field-hint">{ifscNote}</span>
                          ) : null}
                        </label>
                      )}
                      <label>
                        Bank name
                        <input
                          value={f.bankName}
                          onChange={(e) => set('bankName', e.target.value)}
                          placeholder={isForeign ? undefined : 'Auto-filled from IFSC'}
                        />
                      </label>
                      <label>
                        Branch
                        <input
                          value={f.branch}
                          onChange={(e) => set('branch', e.target.value)}
                          placeholder={isForeign ? undefined : 'Auto-filled from IFSC'}
                        />
                      </label>

                      {/* Penny-less verification works only for Indian accounts (IFSC). */}
                      {!isForeign && (
                        <>
                          <div className="span2 row-actions">
                            <button
                              type="button"
                              className="btn btn--sm"
                              onClick={verifyBank}
                              disabled={
                                bankChk.loading ||
                                !/^\d{5,20}$/.test(f.bankAccount.replace(/\s+/g, '')) ||
                                !validateIfsc(f.ifsc.trim().toUpperCase()).valid
                              }
                            >
                              {bankChk.loading ? 'Verifying account…' : 'Verify account'}
                            </button>
                          </div>

                          {bankChk.result && !bankChk.result.verified && bankChk.result.message ? (
                            <div className="span2 namematch namematch--warn">
                              {bankChk.result.message}
                            </div>
                          ) : null}

                          {bankChk.result?.verified && bankChk.result.details && (
                            <div className="span2 panbox">
                              <div className="panbox__head">
                                <span
                                  className={`pill ${bankChk.result.details.active ? 'pill--ok' : 'pill--warn'}`}
                                >
                                  Account {bankChk.result.details.active ? 'active' : 'inactive'}
                                </span>
                                <span className="muted">
                                  {bankChk.result.details.ifsc} · penny-less verification
                                </span>
                              </div>
                              <dl className="panbox__grid">
                                <Detail
                                  label="Account holder name"
                                  value={bankChk.result.details.holderName}
                                />
                                <Detail
                                  label="Account number"
                                  value={
                                    bankChk.result.details.accountNumber?.includes('\u2022')
                                      ? f.bankAccount
                                      : bankChk.result.details.accountNumber
                                  }
                                />
                                <Detail label="IFSC" value={bankChk.result.details.ifsc} />
                                <Detail
                                  label="Active status"
                                  value={
                                    bankChk.result.details.active === true
                                      ? 'Active'
                                      : bankChk.result.details.active === false
                                        ? 'Inactive'
                                        : (bankChk.result.details.activeStatus ?? 'Unknown')
                                  }
                                />
                              </dl>
                              {bankChk.result.nameMatch && (
                                <div
                                  className={`namematch ${bankChk.result.nameMatch.matched ? 'namematch--ok' : 'namematch--warn'}`}
                                >
                                  {bankChk.result.nameMatch.matched ? (
                                    <>
                                      Holder name matches the{' '}
                                      {bankChk.result.nameMatch.matchedAgainst} (
                                      {bankChk.result.nameMatch.score}%).
                                    </>
                                  ) : (
                                    <>
                                      Holder name does <strong>not</strong> match (best{' '}
                                      {bankChk.result.nameMatch.score}% vs{' '}
                                      {bankChk.result.nameMatch.matchedAgainst ??
                                        'PAN/legal/trade name'}
                                      ). At least 80% is required — confirm the account belongs to
                                      the vendor.
                                    </>
                                  )}
                                </div>
                              )}
                              {bankChk.result.nameMatch === undefined && (
                                <div className="namematch namematch--warn">
                                  Verify the PAN or GST first so the holder name can be matched
                                  against the vendor&apos;s name.
                                </div>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </section>

                  <section className="card">
                    <SectionTitle icon="pencil">Authorized signatory</SectionTitle>
                    <div className="grid2">
                      <label>
                        {isForeign ? 'Name' : 'Name (as per Aadhaar)'}
                        <input
                          required
                          value={f.signatoryName}
                          onChange={(e) => set('signatoryName', e.target.value)}
                          placeholder={isForeign ? 'Full name' : 'Full name as on Aadhaar'}
                        />
                      </label>
                      {!isForeign && (
                        <label>
                          PAN No.
                          <input
                            required
                            value={f.signatoryPan}
                            onChange={(e) => set('signatoryPan', e.target.value.toUpperCase())}
                            placeholder="ABCDE1234F"
                            maxLength={10}
                            className={sigPanErr ? 'is-invalid' : ''}
                          />
                          {sigPanErr ? <span className="field-err">{sigPanErr}</span> : null}
                        </label>
                      )}
                      <label>
                        {isForeign ? 'Contact No.' : 'Mobile No.'}
                        <input
                          required
                          value={f.signatoryMobile}
                          onChange={(e) =>
                            set(
                              'signatoryMobile',
                              isForeign
                                ? e.target.value.replace(/[^\d+ -]/g, '').slice(0, 20)
                                : e.target.value.replace(/\D/g, '').slice(0, 10),
                            )
                          }
                          placeholder={isForeign ? '+44 20 7946 0958' : '9876543210'}
                          inputMode="tel"
                          maxLength={isForeign ? 20 : 10}
                          className={sigMobileErr ? 'is-invalid' : ''}
                        />
                        {sigMobileErr ? <span className="field-err">{sigMobileErr}</span> : null}
                      </label>
                      <label>
                        Email ID
                        <input
                          type="email"
                          required
                          value={f.signatoryEmail}
                          onChange={(e) => set('signatoryEmail', e.target.value)}
                          placeholder="name@company.com"
                          className={sigEmailErr ? 'is-invalid' : ''}
                        />
                        {sigEmailErr ? <span className="field-err">{sigEmailErr}</span> : null}
                      </label>
                    </div>
                  </section>

                  <section className="card">
                    <SectionTitle icon="user">Business SPOC</SectionTitle>
                    <label className="checkbox" style={{ marginBottom: 12 }}>
                      <input
                        type="checkbox"
                        checked={spocSame}
                        onChange={(e) => setSpocSame(e.target.checked)}
                      />
                      Same as authorised signatory
                    </label>
                    <div className="grid2">
                      <label>
                        SPOC name
                        <input
                          required
                          value={f.contactName}
                          disabled={spocSame}
                          onChange={(e) => set('contactName', e.target.value)}
                          placeholder="Full name"
                        />
                      </label>
                      <label>
                        SPOC email
                        <input
                          type="email"
                          required
                          value={f.contactEmail}
                          disabled={spocSame}
                          onChange={(e) => set('contactEmail', e.target.value)}
                          placeholder="name@company.com"
                          className={spocEmailErr ? 'is-invalid' : ''}
                        />
                        {spocEmailErr && !spocSame ? (
                          <span className="field-err">{spocEmailErr}</span>
                        ) : null}
                      </label>
                      <label>
                        SPOC phone
                        <input
                          required
                          value={f.contactPhone}
                          disabled={spocSame}
                          onChange={(e) =>
                            set(
                              'contactPhone',
                              isForeign
                                ? e.target.value.replace(/[^\d+ -]/g, '').slice(0, 20)
                                : e.target.value.replace(/\D/g, '').slice(0, 10),
                            )
                          }
                          placeholder={isForeign ? '+44 20 7946 0958' : '9876543210'}
                          inputMode="tel"
                          maxLength={isForeign ? 20 : 10}
                          className={spocPhoneErr ? 'is-invalid' : ''}
                        />
                        {spocPhoneErr && !spocSame ? (
                          <span className="field-err">{spocPhoneErr}</span>
                        ) : null}
                      </label>
                    </div>
                  </section>

                  <div className="req__actions">
                    <button className="btn" type="button" onClick={() => goTo(1)}>
                      Next
                    </button>
                    {draftControls}
                  </div>
                </>
              )}
            </fieldset>
          </div>

          <div data-step="1" hidden={step !== 1 && step !== REVIEW_STEP}>
            {step === REVIEW_STEP && (
              <ReviewBar title="Team structure" onEdit={viewMode ? undefined : () => goTo(1)} />
            )}
            <fieldset className="formstep" disabled={step === REVIEW_STEP}>
              {unlocked && (
                <>
                  <section className="card">
                    <SectionTitle icon="users">Team structure</SectionTitle>
                    <TeamStructureEditor
                      info={teamInfo}
                      overrides={teamOv}
                      onChange={setTeamOv}
                      proposers={kind === 'resubmit' ? undefined : proposers}
                      proposerId={proposerId}
                      onProposerChange={(id) => {
                        // A different proposer has a different team, so earlier changes no longer apply.
                        setTeamOv({});
                        setProposerId(id);
                      }}
                    />
                  </section>

                  <div className="req__actions">
                    <button className="btn btn--ghost" type="button" onClick={() => goTo(0)}>
                      Back
                    </button>
                    <button className="btn" type="button" onClick={() => goTo(2)}>
                      Next
                    </button>
                    {draftControls}
                  </div>
                </>
              )}
            </fieldset>
          </div>
          <div data-step="2" hidden={step !== 2 && step !== REVIEW_STEP}>
            {step === REVIEW_STEP && (
              <ReviewBar title="Questionnaire" onEdit={viewMode ? undefined : () => goTo(2)} />
            )}
            <fieldset className="formstep" disabled={step === REVIEW_STEP}>
              {unlocked && (
                <>
                  <section className="card">
                    <SectionTitle icon="shield">Information security</SectionTitle>
                    <div className="qlist">
                      {INFOSEC_QUESTIONS.map((q) => {
                        const val = (f as unknown as Record<string, string>)[q.key];
                        return (
                          <div key={q.key} className="qrow">
                            <span className="qrow__label">{q.label}</span>
                            <div className="qrow__opts">
                              <label className="radio">
                                <input
                                  type="radio"
                                  name={q.key}
                                  checked={val === 'yes'}
                                  onChange={() => set(q.key as keyof typeof f, 'yes')}
                                />
                                Yes
                              </label>
                              <label className="radio">
                                <input
                                  type="radio"
                                  name={q.key}
                                  checked={val === 'no'}
                                  onChange={() => set(q.key as keyof typeof f, 'no')}
                                />
                                No
                              </label>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>

                  <section className="card">
                    <SectionTitle icon="doc">Vendor agreement</SectionTitle>
                    <div className="qlist">
                      {isForeign && (
                        <div className="qrow">
                          <span className="qrow__label">
                            Do you want to proceed with signing the vendor agreement?
                          </span>
                          <div className="qrow__opts">
                            <label className="radio">
                              <input
                                type="radio"
                                name="signAgreement"
                                required
                                checked={f.signAgreement === 'yes'}
                                onChange={() => set('signAgreement', 'yes')}
                              />
                              Yes
                            </label>
                            <label className="radio">
                              <input
                                type="radio"
                                name="signAgreement"
                                required
                                checked={f.signAgreement === 'no'}
                                onChange={() =>
                                  // Not signing: how it would be executed no longer applies.
                                  setF((prev) => ({
                                    ...prev,
                                    signAgreement: 'no',
                                    agreementMode: '',
                                  }))
                                }
                              />
                              No
                            </label>
                          </div>
                        </div>
                      )}
                      {agreementAsked && (
                        <div className="qrow">
                          <span className="qrow__label">
                            How will the vendor agreement be signed?
                          </span>
                          <div className="qrow__opts">
                            <label className="radio">
                              <input
                                type="radio"
                                name="agreementMode"
                                required
                                checked={f.agreementMode === 'digital'}
                                onChange={() => set('agreementMode', 'digital')}
                              />
                              Digitally (e-sign)
                            </label>
                            <label className="radio">
                              <input
                                type="radio"
                                name="agreementMode"
                                required
                                checked={f.agreementMode === 'manual'}
                                onChange={() => set('agreementMode', 'manual')}
                              />
                              Manually (physical signature)
                            </label>
                          </div>
                        </div>
                      )}
                    </div>
                  </section>

                  {agencyAsked && (
                    <section className="card">
                      <SectionTitle icon="briefcase">Agency details</SectionTitle>
                      <div className="grid2 grid2--even">
                        <MultiSelect
                          label="Loan product"
                          options={opts('loan_product')}
                          value={f.agencyLoanProducts}
                          onChange={(v) => setList('agencyLoanProducts', v)}
                        />
                        <MultiSelect
                          label="Bucket(s)"
                          options={opts('bucket')}
                          value={f.agencyBuckets}
                          onChange={(v) => setList('agencyBuckets', v)}
                        />
                        <MultiSelect
                          label="Products"
                          options={opts('agency_product')}
                          value={f.agencyProducts}
                          onChange={(v) => setList('agencyProducts', v)}
                        />
                        <label>
                          <span>
                            Is the agency related to Hero FinCorp or any group company of Hero?
                            <span className="req-star" aria-hidden="true">
                              {' '}
                              *
                            </span>
                          </span>
                          <select
                            required
                            value={f.agencyRelatedParty}
                            onChange={(e) => set('agencyRelatedParty', e.target.value)}
                          >
                            <option value="">Select…</option>
                            {[
                              ...opts('related_party'),
                              ...(f.agencyRelatedParty &&
                              !opts('related_party').includes(f.agencyRelatedParty)
                                ? [f.agencyRelatedParty]
                                : []),
                            ].map((o) => (
                              <option key={o}>{o}</option>
                            ))}
                          </select>
                        </label>
                        <label>
                          Agency appointed for
                          <select
                            value={f.agencyAppointedFor}
                            onChange={(e) => set('agencyAppointedFor', e.target.value)}
                          >
                            <option value="">Select…</option>
                            {[
                              ...opts('appointed_for'),
                              ...(f.agencyAppointedFor &&
                              !opts('appointed_for').includes(f.agencyAppointedFor)
                                ? [f.agencyAppointedFor]
                                : []),
                            ].map((o) => (
                              <option key={o}>{o}</option>
                            ))}
                          </select>
                        </label>
                        <div
                          className="pick"
                          role="radiogroup"
                          aria-label="Is it an additional / replacement agency?"
                        >
                          <span className="pick__label">
                            Is it an additional / replacement agency?
                          </span>
                          <div className="pick__opts">
                            {(['yes', 'no'] as const).map((v) => (
                              <label
                                key={v}
                                className={`pick__opt${f.agencyAdditional === v ? ' is-on' : ''}`}
                              >
                                <input
                                  type="radio"
                                  name="agencyAdditional"
                                  checked={f.agencyAdditional === v}
                                  onChange={() => set('agencyAdditional', v)}
                                />
                                {v === 'yes' ? 'Yes' : 'No'}
                              </label>
                            ))}
                          </div>
                        </div>
                        <label>
                          Any other business handled by the agency (details)
                          <input
                            maxLength={1000}
                            value={f.agencyOtherBusiness}
                            onChange={(e) => set('agencyOtherBusiness', e.target.value)}
                          />
                        </label>
                        <label>
                          Plan / targets given to the agency
                          <input
                            maxLength={1000}
                            value={f.agencyTargets}
                            onChange={(e) => set('agencyTargets', e.target.value)}
                          />
                        </label>
                        <label>
                          Location(s) to be handled
                          <input
                            maxLength={1000}
                            value={f.agencyLocations}
                            onChange={(e) => set('agencyLocations', e.target.value)}
                          />
                        </label>
                        <label className="span2">
                          Comment: the reason for appointing the agency
                          <input
                            maxLength={1000}
                            value={f.agencyReason}
                            onChange={(e) => set('agencyReason', e.target.value)}
                          />
                        </label>
                      </div>
                    </section>
                  )}

                  {agencyAsked && (
                    <section className="card">
                      <SectionTitle icon="comment">{AGENCY_REFERENCES_TITLE}</SectionTitle>
                      <GridToolbar
                        noun="reference"
                        count={f.agencyReferences.length}
                        min={AGENCY_REFERENCES_MIN}
                        max={AGENCY_REFERENCES_MAX}
                        pick={agencyRefPick}
                        onAdd={addAgencyRef}
                        onRemove={removeAgencyRefs}
                      >
                        {f.agencyReferences.length} added · minimum {AGENCY_REFERENCES_MIN}
                      </GridToolbar>
                      <div className="partners__scroll">
                        <table className="partners__tbl partners__tbl--refs">
                          <thead>
                            <tr>
                              <PickAllCell pick={agencyRefPick} noun="reference" />
                              {AGENCY_REFERENCE_FIELDS.map((k) => (
                                <th key={k}>
                                  {AGENCY_REFERENCE_LABELS[k]}
                                  <span className="req-star" aria-hidden="true">
                                    *
                                  </span>
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {f.agencyReferences.map((r, i) => (
                              <tr
                                key={i}
                                className={agencyRefPick.has(i) ? 'is-picked' : undefined}
                              >
                                <PickCell pick={agencyRefPick} i={i} noun="reference" />
                                {AGENCY_REFERENCE_FIELDS.map((k) => (
                                  <td key={k}>
                                    {k === 'feedback' ? (
                                      <textarea
                                        required
                                        rows={2}
                                        aria-label={`Reference given by agency ${i + 1}: ${AGENCY_REFERENCE_LABELS[k]}`}
                                        value={r[k]}
                                        maxLength={AGENCY_REFERENCE_MAX[k]}
                                        onChange={(e) => setAgencyRef(i, { [k]: e.target.value })}
                                      />
                                    ) : (
                                      <input
                                        required
                                        aria-label={`Reference given by agency ${i + 1}: ${AGENCY_REFERENCE_LABELS[k]}`}
                                        value={r[k]}
                                        maxLength={AGENCY_REFERENCE_MAX[k]}
                                        onChange={(e) => setAgencyRef(i, { [k]: e.target.value })}
                                      />
                                    )}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  )}

                  {agencyAsked && (
                    <section className="card">
                      <SectionTitle icon="layers">Infrastructure of agency</SectionTitle>
                      {AGENCY_INFRA_GROUPS.map((g) => (
                        <fieldset key={g.label} className="infra-grp">
                          <legend>{g.label}</legend>
                          <div className="infra-grp__fields">
                            {g.fields.map((k) => (
                              <label key={k}>
                                {g.fields.length > 1 ? (
                                  AGENCY_INFRA_LABELS[k]
                                ) : (
                                  <span className="sr-only">{AGENCY_INFRA_LABELS[k]}</span>
                                )}
                                <input
                                  type="number"
                                  inputMode="numeric"
                                  min={0}
                                  max={100000}
                                  step={1}
                                  value={f[k]}
                                  onChange={(e) => set(k, e.target.value.replace(/[^0-9]/g, ''))}
                                />
                              </label>
                            ))}
                          </div>
                        </fieldset>
                      ))}
                      <label className="infra-grp infra-grp--wide">
                        {AGENCY_INVEST_LABEL}
                        <input
                          maxLength={1000}
                          value={f.agencyCanInvest}
                          onChange={(e) => set('agencyCanInvest', e.target.value)}
                        />
                      </label>
                    </section>
                  )}

                  {agencyAsked && (
                    <section className="card">
                      <SectionTitle icon="search">DCA analysis</SectionTitle>
                      <div className="grid2 grid2--even">
                        {AGENCY_DCA_FIELDS.map((k) =>
                          k === 'agencyDcaOrgProcess' ? (
                            <label key={k} className="span2">
                              {AGENCY_DCA_LABELS[k]}
                              <textarea
                                rows={3}
                                maxLength={1000}
                                value={f[k]}
                                onChange={(e) => set(k, e.target.value)}
                              />
                            </label>
                          ) : (
                            <label
                              key={k}
                              className={k === 'agencyDcaPermanentAddress' ? 'span2' : undefined}
                            >
                              {AGENCY_DCA_LABELS[k]}
                              <input
                                maxLength={1000}
                                value={f[k]}
                                onChange={(e) => set(k, e.target.value)}
                              />
                            </label>
                          ),
                        )}
                      </div>
                    </section>
                  )}

                  {agencyAsked && (
                    <section className="card">
                      <SectionTitle icon="chart">{AGENCY_PERF_TITLE}</SectionTitle>
                      <div className="scroll-area">
                        <table className="perf-grid">
                          <thead>
                            <tr>
                              <th scope="col">
                                <span className="sr-only">Indicator</span>
                              </th>
                              {AGENCY_PERF_BUCKETS.map((b) => (
                                <th key={b.key} scope="col">
                                  {b.label}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody>
                            {AGENCY_PERF_ROWS.map((r) => (
                              <tr key={r.key}>
                                <th scope="row">{r.label}</th>
                                {AGENCY_PERF_BUCKETS.map((b) => {
                                  const k = agencyPerfField(r, b);
                                  return (
                                    <td key={k}>
                                      <span className="perf-grid__cell">
                                        <input
                                          type="number"
                                          inputMode="numeric"
                                          min={0}
                                          max={100}
                                          step={1}
                                          aria-label={`${r.label}, ${b.label} (%)`}
                                          value={f[k]}
                                          onChange={(e) =>
                                            set(k, e.target.value.replace(/[^0-9]/g, ''))
                                          }
                                        />
                                        <span aria-hidden="true">%</span>
                                      </span>
                                    </td>
                                  );
                                })}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  )}

                  {/* Only when the constitution asks for people (or none is chosen yet). */}
                  {(!f.constitution || mgmtRole) && (
                    <section className="card">
                      <SectionTitle icon="flow">Management structure</SectionTitle>
                      {mgmtRole && (
                        <>
                          <h3>{MANAGEMENT[mgmtRole].noun} details</h3>
                          <ManagementPeople
                            role={mgmtRole}
                            rows={f.partners}
                            onChange={setPartner}
                            onAdd={addPartner}
                            onRemove={removePartner}
                            photo={
                              photoDocType && (
                                <label className="span2">
                                  Photograph of the {MANAGEMENT[mgmtRole].noun} (JPG or PNG)
                                  <input
                                    type="file"
                                    accept="image/jpeg,image/png"
                                    disabled={photo.busy}
                                    onChange={(e) => {
                                      const file = e.target.files?.[0];
                                      if (file) void uploadPhoto(file);
                                      e.target.value = '';
                                    }}
                                  />
                                  {photo.busy ? (
                                    <span className="muted">Uploading and scanning…</span>
                                  ) : photo.name ? (
                                    <span className="muted">Uploaded: {photo.name}</span>
                                  ) : null}
                                  {photo.error ? (
                                    <span className="field-err">{photo.error}</span>
                                  ) : null}
                                </label>
                              )
                            }
                          />
                        </>
                      )}
                    </section>
                  )}

                  {!agencyAsked && (
                    <section className="card">
                      <SectionTitle icon="userplus">{referencesTitle(f.categoryKey)}</SectionTitle>
                      <GridToolbar
                        noun="reference"
                        count={f.references.length}
                        min={MIN_REFERENCES}
                        max={10}
                        pick={refPick}
                        onAdd={addReference}
                        onRemove={removeReferences}
                      >
                        {f.references.length} added · minimum {MIN_REFERENCES}
                      </GridToolbar>
                      <div className="partners__scroll">
                        <table className="partners__tbl partners__tbl--refs">
                          <thead>
                            <tr>
                              <PickAllCell pick={refPick} noun="reference" />
                              <th>
                                Contact name
                                <span className="req-star" aria-hidden="true">
                                  *
                                </span>
                              </th>
                              <th>
                                Legal name of the business
                                <span className="req-star" aria-hidden="true">
                                  *
                                </span>
                              </th>
                              <th>
                                Contact number
                                <span className="req-star" aria-hidden="true">
                                  *
                                </span>
                              </th>
                              <th>Email ID</th>
                              <th>Registered address</th>
                            </tr>
                          </thead>
                          <tbody>
                            {f.references.map((r, i) => (
                              <tr key={i} className={refPick.has(i) ? 'is-picked' : undefined}>
                                <PickCell pick={refPick} i={i} noun="reference" />
                                <td>
                                  <input
                                    aria-label={`Reference ${i + 1} contact name`}
                                    value={r.contactName}
                                    maxLength={200}
                                    required
                                    onChange={(e) =>
                                      setReference(i, { contactName: e.target.value })
                                    }
                                  />
                                </td>
                                <td>
                                  <input
                                    required
                                    aria-label={`Reference ${i + 1} legal name of the business`}
                                    value={r.businessName}
                                    maxLength={200}
                                    onChange={(e) =>
                                      setReference(i, { businessName: e.target.value })
                                    }
                                  />
                                </td>
                                <td>
                                  <input
                                    type="tel"
                                    aria-label={`Reference ${i + 1} contact number`}
                                    value={r.contactNumber}
                                    maxLength={20}
                                    pattern="[0-9+\-\s()]{7,20}"
                                    title="Enter a valid contact number, with the country code for a foreign number"
                                    placeholder={isForeign ? '+44 20 7946 0958' : undefined}
                                    required
                                    onChange={(e) =>
                                      setReference(i, {
                                        contactNumber: e.target.value.replace(/[^0-9+\-\s()]/g, ''),
                                      })
                                    }
                                  />
                                </td>
                                <td>
                                  <input
                                    type="email"
                                    aria-label={`Reference ${i + 1} email ID`}
                                    value={r.email}
                                    maxLength={200}
                                    onChange={(e) => setReference(i, { email: e.target.value })}
                                  />
                                </td>
                                <td>
                                  <textarea
                                    aria-label={`Reference ${i + 1} registered address`}
                                    value={r.registeredAddress}
                                    rows={2}
                                    maxLength={500}
                                    onChange={(e) =>
                                      setReference(i, { registeredAddress: e.target.value })
                                    }
                                  />
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  )}
                  {/* RC limits are only asked for a used-car-loan dealer (Vendor Dealer UCL). */}
                  {categoryHasRcLimits(f.categoryKey) && (
                    <section className="card">
                      <SectionTitle icon="scales">RC limit</SectionTitle>
                      <GridToolbar
                        noun="RC limit"
                        count={f.rcLimits.length}
                        max={20}
                        pick={rcPick}
                        onAdd={addRcLimit}
                        onRemove={removeRcLimits}
                      >
                        {f.rcLimits.length > 0 && (
                          <>
                            Total RC limit: {'\u20B9'}
                            {f.rcLimits
                              .reduce((n, r) => n + (Number(r.rcLimit) || 0), 0)
                              .toLocaleString('en-IN')}
                          </>
                        )}
                      </GridToolbar>
                      {f.rcLimits.length > 0 && (
                        <div className="partners__scroll">
                          <table className="partners__tbl partners__tbl--rc">
                            <thead>
                              <tr>
                                <PickAllCell pick={rcPick} noun="RC limit" />
                                <th>Name of the financer</th>
                                <th>RC limit (INR)</th>
                                <th>Number of vehicles</th>
                                <th>Sanction loan limit amount</th>
                                <th>Credit limit amount (figures)</th>
                                <th>Credit limit amount (words)</th>
                                <th>Remarks</th>
                              </tr>
                            </thead>
                            <tbody>
                              {f.rcLimits.map((r, i) => {
                                const d = rcLimitsFromVehicles(
                                  r.numberOfVehicles === '' ? null : Number(r.numberOfVehicles),
                                );
                                const inr = (n: number | null) =>
                                  n == null ? '\u2014' : `\u20B9 ${n.toLocaleString('en-IN')}`;
                                return (
                                  <tr key={i} className={rcPick.has(i) ? 'is-picked' : undefined}>
                                    <PickCell pick={rcPick} i={i} noun="RC limit" />
                                    <td>
                                      <input
                                        aria-label={`RC limit ${i + 1} name of the financer`}
                                        value={r.financerName}
                                        maxLength={200}
                                        required
                                        onChange={(e) =>
                                          setRcLimit(i, { financerName: e.target.value })
                                        }
                                      />
                                    </td>
                                    <td>
                                      <input
                                        inputMode="decimal"
                                        aria-label={`RC limit ${i + 1} amount in rupees`}
                                        value={r.rcLimit}
                                        maxLength={16}
                                        pattern="[0-9]{1,13}(\.[0-9]{1,2})?"
                                        title="Amount in rupees, up to two decimal places"
                                        required
                                        onChange={(e) =>
                                          setRcLimit(i, {
                                            rcLimit: e.target.value.replace(/[^0-9.]/g, ''),
                                          })
                                        }
                                      />
                                    </td>
                                    <td>
                                      <input
                                        inputMode="numeric"
                                        aria-label={`RC limit ${i + 1} number of vehicles`}
                                        value={r.numberOfVehicles}
                                        maxLength={6}
                                        pattern="[1-9][0-9]{0,5}"
                                        title="Whole number of vehicles, 1 or more"
                                        required
                                        onChange={(e) =>
                                          setRcLimit(i, {
                                            numberOfVehicles: e.target.value.replace(/\D/g, ''),
                                          })
                                        }
                                      />
                                    </td>
                                    <td className="partners__calc" aria-live="polite">
                                      {inr(d.sanctionLoanLimit)}
                                    </td>
                                    <td className="partners__calc" aria-live="polite">
                                      {inr(d.creditLimitFigures)}
                                    </td>
                                    <td className="partners__words" aria-live="polite">
                                      {d.creditLimitWords ?? '\u2014'}
                                    </td>
                                    <td>
                                      <textarea
                                        aria-label={`RC limit ${i + 1} remarks`}
                                        value={r.remarks}
                                        rows={2}
                                        maxLength={500}
                                        onChange={(e) => setRcLimit(i, { remarks: e.target.value })}
                                      />
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                      {f.rcLimits.length === 0 && <p className="muted">No RC limits added yet.</p>}
                    </section>
                  )}

                  <div className="req__actions">
                    <button className="btn btn--ghost" type="button" onClick={() => goTo(1)}>
                      Back
                    </button>
                    <button className="btn" type="button" onClick={() => goTo(nextStep(2))}>
                      Next
                    </button>
                    {draftControls}
                  </div>
                </>
              )}
            </fieldset>
          </div>

          <div data-step={DIGI_STEP} hidden={step !== DIGI_STEP}>
            {unlocked && step === DIGI_STEP && (
              <>
                <div className="dk-step-head">
                  <h2>KYC</h2>
                </div>
                <section className="card">
                  <div className="qlist">
                    <div className="qrow">
                      <span className="qrow__label">
                        Would you like to complete KYC digitally (Digi KYC) or through the manual
                        KYC process?
                      </span>
                      <div className="qrow__opts">
                        <label className="radio">
                          <input
                            type="radio"
                            name="kycMode"
                            required
                            checked={f.kycMode === 'digital'}
                            onChange={() => set('kycMode', 'digital')}
                          />
                          Digi KYC
                        </label>
                        <label className="radio">
                          <input
                            type="radio"
                            name="kycMode"
                            required
                            checked={f.kycMode === 'manual'}
                            onChange={() => set('kycMode', 'manual')}
                          />
                          Manual KYC
                        </label>
                      </div>
                    </div>
                  </div>
                </section>
                {f.kycMode === 'manual' && (
                  <section className="card">
                    <SectionTitle icon="folder">KYC supporting documents</SectionTitle>
                    {kycCaseId ? (
                      <ManualKycDocs
                        caseId={kycCaseId}
                        onCount={setManualKycDocs}
                        beforeUpload={
                          kind === 'resubmit'
                            ? undefined
                            : async () => {
                                await flushDraft();
                              }
                        }
                      />
                    ) : (
                      <p className="muted">{draftError ?? 'Saving the draft…'}</p>
                    )}
                  </section>
                )}
                {f.kycMode === 'digital' &&
                  (kycCaseId ? (
                    <KycPanel
                      caseId={kycCaseId}
                      embedded
                      onDigiStatus={setDigiStatus}
                      beforeInitiate={
                        kind === 'resubmit'
                          ? undefined
                          : async () => {
                              await flushDraft();
                            }
                      }
                    />
                  ) : (
                    <p className="muted">{draftError ?? 'Saving the draft…'}</p>
                  ))}

                <div className="req__actions">
                  <button className="btn btn--ghost" type="button" onClick={() => goTo(2)}>
                    Back
                  </button>
                  {/* The review page follows once KYC is done (Digi KYC passed, or documents uploaded). */}
                  {kycDone && (
                    <button className="btn" type="button" onClick={() => goTo(REVIEW_STEP)}>
                      Next
                    </button>
                  )}
                  {draftControls}
                </div>
              </>
            )}
          </div>
        </div>
        <div data-step={REVIEW_STEP} hidden={step !== REVIEW_STEP}>
          {viewMode && gate === 'evaluation' && step === REVIEW_STEP && (
            <EvaluationDecision
              awaiting={!!viewCase?.awaiting}
              busy={evalBusy}
              sendBackOpen={sendBackOpen}
              remark={evalRemark}
              onRemark={setEvalRemark}
              onOpenSendBack={setSendBackOpen}
              onDecide={decideGate}
            />
          )}
          {!viewMode && unlocked && step === REVIEW_STEP && (
            <>
              <label className="rvw-ack">
                <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
                <span>
                  I confirm that the valid documents have been uploaded and that the required
                  details have been accurately updated based on the uploaded documents.
                </span>
              </label>

              <div className="req__actions">
                <button
                  className="btn btn--ghost"
                  type="button"
                  onClick={() => goTo(prevStep(REVIEW_STEP))}
                >
                  Back
                </button>
                <button className="btn" type="submit" disabled={busy || !ack}>
                  {busy ? 'Submitting…' : kind === 'resubmit' ? 'Resubmit case' : 'Submit'}
                </button>
                {draftControls}
              </div>
            </>
          )}
        </div>
      </form>
    </main>
  );
}

/** Shown once the case is submitted: confirms it and opens the case details. */
function SubmittedDialog({
  caseRef,
  resubmitted,
  evaluation = false,
  onOpen,
  onList,
}: {
  caseRef: string;
  resubmitted: boolean;
  /** A collection agency: the request goes to Evaluation Card first. */
  evaluation?: boolean;
  onOpen: () => void;
  onList: () => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const openRef = useRef<HTMLButtonElement>(null);
  // Closing the popup (Esc) also goes to the case, so the proposer is never left on a blank page.
  useModalBehavior({ panelRef, initialFocusRef: openRef, onClose: onOpen });
  return (
    <div className="vdm">
      <div
        ref={panelRef}
        className="vdm__panel dlg"
        role="dialog"
        aria-modal="true"
        aria-labelledby="submitted-title"
      >
        <div className="dlg__body sub-dlg">
          <span className="sub-dlg__icon" aria-hidden="true">
            <Icon name="check" size={30} />
          </span>
          <h2 id="submitted-title">{resubmitted ? 'Request resubmitted' : 'Request submitted'}</h2>
          <p>
            Your vendor onboarding request <strong className="sub-dlg__ref">{caseRef}</strong> has
            been {resubmitted ? 'resubmitted' : 'submitted'} for review.
          </p>
          <p className="muted">
            {evaluation
              ? 'It is now with Evaluation Card, then SCM and RCM; the other reviews start once all three approve.'
              : 'It is now with the review teams.'}{' '}
            You can follow its progress on the case page.
          </p>
        </div>
        <div className="dlg__foot">
          <button type="button" className="btn btn--ghost" onClick={onList}>
            My cases
          </button>
          <button ref={openRef} type="button" className="btn" onClick={onOpen}>
            Open case
          </button>
        </div>
      </div>
    </div>
  );
}

/** The review step's summary card: the vendor, its category and where it stands. */
function ReviewHero({
  name,
  sub,
  badges,
  viewFor,
  actions,
}: {
  name: string;
  sub: string;
  badges: { label: string; tone: 'ok' | 'warn' | 'info' }[];
  /** Decision buttons, on the right of the card. */
  actions?: ReactNode;
  /** Evaluation Card or SCM: the approver reads the request; nothing can be edited. */
  viewFor?: DecisionView;
}) {
  return (
    <>
      <div className="rv2-hero">
        <span className="rv2-hero__avatar" aria-hidden="true">
          {initials(name) || '?'}
        </span>
        <div className="rv2-hero__main">
          <span className="rv2-hero__eyebrow">
            {viewFor ? `${STAGE_LABELS[viewFor]}: review` : 'Review before you submit'}
          </span>
          <strong className="rv2-hero__name">{name || 'Vendor'}</strong>
          <span className="rv2-hero__sub">{sub}</span>
          <div className="rv2-badges">
            {badges.map((b) => (
              <span key={b.label} className={`rv2-badge rv2-badge--${b.tone}`}>
                <Icon
                  name={b.tone === 'ok' ? 'check' : b.tone === 'warn' ? 'alert' : 'tag'}
                  size={14}
                />
                {b.label}
              </span>
            ))}
          </div>
        </div>
        {actions && (
          <div className="rv2-hero__actions" aria-label="Decision">
            {actions}
          </div>
        )}
      </div>
      <p className="rv2-note">
        {viewFor && viewFor !== 'evaluation' ? (
          <>
            {viewFor === 'ncm' ? 'EY DD' : viewFor === 'rcm' ? 'SCM' : 'Evaluation Card'} has
            approved this request. Give a remark, then approve it or send it back to the proposer.
            Open the case details if you want to read the full request.
          </>
        ) : viewFor ? (
          <>
            Below is the request exactly as the proposer submitted it, read-only. Approve it to pass
            it to SCM, or send it back for correction with a remark.
          </>
        ) : (
          <>
            Below is the case exactly as filled in, read-only. Use <strong>Edit</strong> on a page
            to go back and correct it.
          </>
        )}
      </p>
    </>
  );
}

/** SCM's or RCM's decision: a remark, then approve or send back. The request opens on demand. */
function ScmDecision({
  gate,
  awaiting,
  busy,
  remark,
  onRemark,
  onDecide,
}: {
  gate: DecisionView;
  awaiting: boolean;
  busy: 'approve' | 'sendback' | null;
  remark: string;
  onRemark: (v: string) => void;
  onDecide: (d: 'approve' | 'sendback') => void;
}) {
  const title =
    gate === 'ncm' ? 'NCM Approval' : gate === 'rcm' ? 'RCM Approval' : 'SCM Approval and Feedback';
  if (!awaiting) {
    return (
      <p className="note" role="status">
        This request is not awaiting {gate.toUpperCase()}, so there is nothing to decide.
      </p>
    );
  }
  const ready = !!remark.trim();
  return (
    <section className="card evd" aria-label={title}>
      <SectionTitle icon="comment">{title}</SectionTitle>
      <label>
        <span>
          Remark / feedback
          <span className="req-star" aria-hidden="true">
            {' '}
            *
          </span>
        </span>
        <textarea
          required
          rows={4}
          maxLength={2000}
          value={remark}
          readOnly={!!busy}
          aria-describedby="scm-remark-hint"
          onChange={(e) => onRemark(e.target.value)}
        />
      </label>
      <p id="scm-remark-hint" className="field-cap">
        Required to approve or send back. The proposer and the other reviewers can read it.
      </p>
      <div className="req__actions">
        <button
          type="button"
          className="btn"
          disabled={!!busy || !ready}
          onClick={() => onDecide('approve')}
        >
          {busy === 'approve' ? 'Approving…' : 'Approve'}
        </button>
        <button
          type="button"
          className="btn btn--ghost"
          disabled={!!busy || !ready}
          onClick={() => onDecide('sendback')}
        >
          {busy === 'sendback' ? 'Sending back…' : 'Send back'}
        </button>
      </div>
    </section>
  );
}

/** Evaluation Card's decision under the read-only request: approve, or send back with a remark. */
function EvaluationDecision({
  awaiting,
  busy,
  sendBackOpen,
  remark,
  onRemark,
  onOpenSendBack,
  onDecide,
}: {
  awaiting: boolean;
  busy: 'approve' | 'sendback' | null;
  sendBackOpen: boolean;
  remark: string;
  onRemark: (v: string) => void;
  onOpenSendBack: (open: boolean) => void;
  onDecide: (d: 'approve' | 'sendback') => void;
}) {
  if (!awaiting) {
    return (
      <p className="note" role="status">
        This request is not awaiting Evaluation Card, so there is nothing to decide.
      </p>
    );
  }
  return (
    <section className="card evd" aria-label="Evaluation Card decision">
      <SectionTitle icon="check">Evaluation Card decision</SectionTitle>
      {sendBackOpen ? (
        <>
          <label>
            <span>
              Remark for the proposer: what needs correcting
              <span className="req-star" aria-hidden="true">
                {' '}
                *
              </span>
            </span>
            <textarea
              required
              rows={3}
              maxLength={2000}
              value={remark}
              autoFocus
              onChange={(e) => onRemark(e.target.value)}
            />
          </label>
          <div className="req__actions">
            <button
              type="button"
              className="btn btn--ghost"
              disabled={!!busy}
              onClick={() => onOpenSendBack(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn"
              disabled={!!busy || !remark.trim()}
              onClick={() => onDecide('sendback')}
            >
              {busy === 'sendback' ? 'Sending…' : 'Send back for correction'}
            </button>
          </div>
        </>
      ) : (
        <div className="req__actions">
          <button
            type="button"
            className="btn"
            disabled={!!busy}
            onClick={() => onDecide('approve')}
          >
            {busy === 'approve' ? 'Approving…' : 'Approve'}
          </button>
          <button
            type="button"
            className="btn btn--ghost"
            disabled={!!busy}
            onClick={() => onOpenSendBack(true)}
          >
            Send back for correction
          </button>
        </div>
      )}
    </section>
  );
}

const PAN_STATUS_TONE: Record<PanCheckStatus, string> = {
  not_initiated: 'draft',
  in_progress: 'info',
  verified: 'ok',
  partially_matched: 'warn',
  failed: 'danger',
};

/** Heading of a form section: its icon lights up while the user works in that section. */
function SectionTitle({ icon, children }: { icon: string; children: ReactNode }) {
  return (
    <h2 className="sec-title">
      <span className="sec-title__icon" aria-hidden="true">
        <Icon name={icon} size={17} />
      </span>
      {children}
    </h2>
  );
}

/** Heading of one form page on the review step, with Edit to return to that page. */
function ReviewBar({ title, onEdit }: { title: string; onEdit?: () => void }) {
  return (
    <div className="rv2-bar">
      <h2>{title}</h2>
      {onEdit && (
        <button type="button" className="rv2-edit" onClick={onEdit}>
          <Icon name="undo" size={14} /> Edit
        </button>
      )}
    </div>
  );
}

function Detail({ label, value }: { label: string; value?: string }) {
  if (!value) return null;
  return (
    <div className="panbox__item">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
