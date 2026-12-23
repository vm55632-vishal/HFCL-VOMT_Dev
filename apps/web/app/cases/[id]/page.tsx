'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { DRAFT_AGREEMENT_DOC_TYPE, GATE_STAGES, isGateStage, vendorDisplayName } from '@vop/shared';
import { apiFetch, apiUpload, ApiError, API_BASE } from '../../../lib/api';
import { SkeletonLines } from '../../../components/Skeleton';
import ParallelReview from '../../../components/ParallelReview';
import VendorDetailsModal from '../../../components/VendorDetailsModal';
import CaseFiles, { type CaseFile } from '../../../components/CaseFiles';
import FcuAutomatedChecks from '../../../components/FcuAutomatedChecks';
import FcuFindings, {
  FileList,
  emptyFcuForm,
  fcuPayload as buildFcuPayload,
  fcuProgress,
  type FcuForm,
  type FcuPayload,
  type FcuReview,
} from '../../../components/FcuFindings';
import DocLink from '../../../components/DocLink';
import DraftAgreementTask from '../../../components/DraftAgreementTask';
import AgreementExecution, { type AgreementView } from '../../../components/AgreementExecution';
import { CaseHero, CaseSteps, caseStatus } from '../../../components/CaseOverview';
import CaseAuditTrail from '../../../components/CaseAuditTrail';
import DecisionDialog from '../../../components/DecisionDialog';
import { DeleteFileDialog } from '../../../components/ConfirmDialog';
import { markQuestion, revealInvalid, scrollToFirstInvalid } from '../../../lib/validation';
import {
  Card,
  Field,
  Group,
  initials,
  type VendorDetailsData,
} from '../../../components/DetailParts';
import { Dropzone, Meter, Question, Segmented, formatBytes } from '../../../components/ReviewForm';
import { Icon } from '../../../components/icons';
import SectionNav, { type NavSection } from '../../../components/SectionNav';

interface ChecklistItem {
  id: string;
  itemId: string;
  label: string;
  role: string | null;
  done: boolean;
}
interface Comment {
  id: string;
  authorId: string;
  body: string;
  at: string;
}
interface Activity {
  at: string;
  action: string;
  fromStage: string | null;
  toStage: string | null;
  note: string | null;
  actorName?: string | null;
}
type Doc = CaseFile;
interface CaseDetail {
  id: string;
  ref: string;
  createdById: string;
  onBehalfOfId?: string | null;
  proposerName?: string | null;
  createdAt?: string;
  dueAt?: string | null;
  legalName: string;
  tradeName: string | null;
  constitution?: string | null;
  businessAddress: string | null;
  stage: string;
  tier: string;
  onHold: boolean;
  infosecRequired: boolean;
  isecItHardware: boolean;
  isecItSoftware: boolean;
  isecAccessSystem: boolean;
  isecAccessNetwork: boolean;
  isecAccessApps: boolean;
  isecAccessPii: boolean;
  riskScore: number;
  categoryKey: string;
  /** The vendor sub-category's display name (null when the case has none). */
  subCategoryName?: string | null;
  /** KYC route the proposer chose: 'digital' (Digi KYC) or 'manual' (documents). */
  kycMode?: string | null;
  /** Questionnaire: sign the vendor agreement (yes / no; asked of foreign vendors only). */
  signAgreement?: string | null;
  /** Questionnaire: how the agreement will be signed (digital / manual). */
  agreementMode?: string | null;
  vendorCode: string | null;
  vendorStatus: string;
  pan: string | null;
  gstin: string | null;
  ifsc: string | null;
  bankAccount: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  spend: number;
  justification: string;
  checklist: ChecklistItem[];
  comments: Comment[];
  activity: Activity[];
  stages?: Record<string, StageRow | null>;
  reviewStages?: string[];
  /** A collection agency: the gates it passes before the reviews (Evaluation Card, then SCM). */
  gateStages?: string[];
  /** The steps the case runs one after another after its reviews (Operation). */
  sequentialStages?: string[];
}
interface StageRow {
  status: string;
  decision: string | null;
  remark: string | null;
  actionedById: string | null;
  actionedByName?: string | null;
  enteredAt: string | null;
  completedAt: string | null;
  data?: {
    agreement?: string;
    residentialAddressCheck?: boolean;
    officeAddressCheck?: boolean;
    overallFinding?: 'positive' | 'negative';
    comment?: string | null;
  } | null;
}

// The FCU reviewer's page is split into these sections; the sticky bar at the top scrolls to each.
const FCU_SECTIONS: readonly NavSection[] = [
  { id: 'vendor', label: 'Vendor details', icon: 'building' },
  { id: 'automated', label: 'FCU DD automated check', icon: 'shield' },
  { id: 'findings', label: 'Overall findings', icon: 'check' },
];

const NEEDS_NOTE = new Set(['return', 'reject', 'hold', 'reopen']);

// The proposer / full case view is organised into tabs.
type CaseTab = 'action' | 'overview' | 'files' | 'audit';
const CASE_TABS: { id: CaseTab; label: string; icon: string }[] = [
  { id: 'action', label: 'Action Required', icon: 'bolt' },
  { id: 'overview', label: 'Overview', icon: 'grid' },
  { id: 'files', label: 'Files', icon: 'doc' },
  { id: 'audit', label: 'Audit Trail', icon: 'clock' },
];

export default function CaseDetail() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [c, setC] = useState<CaseDetail | null>(null);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [perms, setPerms] = useState<string[]>([]);
  const [roles, setRoles] = useState<string[]>([]);
  const [meId, setMeId] = useState<string>('');
  // Legal's review of the agreement: fine, or needs correction (then a comment is required).
  const [legalReview, setLegalReview] = useState<'' | 'ok' | 'correction'>('');
  const [legalNote, setLegalNote] = useState('');
  const [legalBusy, setLegalBusy] = useState(false);
  const legalRef = useRef<HTMLElement>(null);
  // "View full details" popup + the FCU findings form.
  const [showDetails, setShowDetails] = useState(false);
  const [fcuForm, setFcuForm] = useState<FcuForm>(emptyFcuForm);
  const [fcuReview, setFcuReview] = useState<FcuReview | null>(null);
  const [meName, setMeName] = useState('');
  // The vendor agreement after Legal approves (SAP confirmation waits until it is signed).
  const [agreementState, setAgreementState] = useState<AgreementView | null>(null);
  const agreementReady =
    !agreementState || agreementState.status === null || agreementState.status === 'signed';
  const [uploading, setUploading] = useState(false);
  // The file waiting for the delete confirmation.
  const [deleting, setDeleting] = useState<Doc | null>(null);
  // Set when the reviewer tries to approve with items missing, so each one is flagged in place.
  const [fcuTried, setFcuTried] = useState(false);
  const [tab, setTab] = useState<CaseTab>('overview');
  // The send-back / reject dialog (a remark is required for both). "sap" = the SAP stage's reject.
  const [dialog, setDialog] = useState<{
    kind: 'sendback' | 'reject';
    scope: 'stage' | 'sap';
  } | null>(null);

  const load = useCallback(async () => {
    try {
      // Fire all three requests at once (they were awaited one after another, so the page waited
      // for the sum of three network round trips). Only the case itself is essential; the rest
      // degrade gracefully. Everything is applied together so the view never flashes the wrong
      // role's layout while the profile is still loading.
      const [caseRes, docsRes, me] = await Promise.all([
        apiFetch<CaseDetail>(`/cases/${id}`),
        apiFetch<Doc[]>(`/cases/${id}/documents`).catch(() => [] as Doc[]),
        apiFetch<{ id: string; name: string; permissions: string[]; roles: string[] }>(
          '/auth/me',
        ).catch(() => null),
      ]);
      if (me) {
        setPerms(me.permissions);
        setRoles(me.roles ?? []);
        setMeId(me.id);
        setMeName(me.name ?? '');
      }
      setDocs(docsRes);
      setC(caseRes);
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : 'Failed to load.');
    }
  }, [id]);

  /** Upload one or more files, one after another (each is checked and malware-scanned). */
  async function uploadDoc(files: File[], type: string, source: string) {
    setMsg(null);
    setUploading(true);
    let done = 0;
    const failed: string[] = [];
    for (const file of files) {
      const form = new FormData();
      form.append('file', file);
      form.append('docType', type);
      form.append('source', source);
      try {
        // apiUpload sends the sign-in token and the company header, like every other API call.
        await apiUpload(`/cases/${id}/documents`, form);
        done++;
      } catch (err) {
        failed.push(`${file.name}: ${err instanceof ApiError ? err.message : 'upload failed'}`);
      }
    }
    setMsg(
      failed.length
        ? `${done ? `${done} uploaded. ` : ''}Not uploaded: ${failed.join('; ')}`
        : `${done === 1 ? 'Document' : `${done} documents`} uploaded (scanned clean).`,
    );
    setUploading(false);
    await load();
  }
  /** Delete a file this user uploaded (the server re-checks; the removal is audited). */
  async function removeDoc(doc: Doc): Promise<string | null> {
    try {
      await apiFetch(`/cases/${id}/documents/remove`, {
        method: 'POST',
        body: JSON.stringify({ ids: [doc.id] }),
      });
    } catch (err) {
      return err instanceof ApiError ? err.message : 'Could not delete the file.';
    }
    await load();
    setDeleting(null);
    return null;
  }
  useEffect(() => {
    void load();
  }, [load]);

  // A proposer opening their own case that needs their changes (a fresh draft, or a stage sent back
  // to them) goes straight to the editable form pre-filled with what they entered.
  useEffect(() => {
    if (!c || !meId || meId !== c.createdById) return;
    const hasSentBack = [
      'evaluation',
      'scm',
      'rcm',
      ...(c.reviewStages ?? []),
      ...(c.sequentialStages ?? []),
    ].some((s) => c.stages?.[s]?.status === 'sent_back');
    if (c.stage === 'draft' || hasSentBack) {
      router.replace(`/cases/new?id=${c.id}`);
    }
  }, [c, meId, router]);

  // The Evaluation Card, SCM, RCM and NCM approvers decide on a collection agency request on the
  // read-only "Review & submit" page (SCM, RCM and NCM see the details only on request).
  useEffect(() => {
    if (!c || !(isGateStage(c.stage) || c.stage === 'ncm') || !roles.includes(c.stage)) return;
    if (c.stages?.[c.stage]?.status === 'pending') {
      router.replace(`/cases/new?id=${c.id}&view=${c.stage}`);
    }
  }, [c, roles, router]);

  async function act(action: string) {
    setMsg(null);
    let note: string | undefined;
    if (NEEDS_NOTE.has(action)) {
      note = window.prompt(`Reason for "${action}":`) ?? undefined;
      if (!note) return;
    }
    try {
      await apiFetch(`/cases/${id}/action`, {
        method: 'POST',
        body: JSON.stringify({ action, note }),
      });
      await load();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Action failed.');
    }
  }
  // Reviewer decisions. They return an error message (or null on success) instead of setting the
  // page alert, so the decision dialog can show a failure inside itself and stay open.
  async function stageDecision(
    stage: string,
    decision: 'approve' | 'reject' | 'sendback',
    opts: { note?: string; agreement?: string; fcu?: FcuPayload } = {},
  ): Promise<string | null> {
    try {
      await apiFetch(`/cases/${id}/stage/${stage}/decision`, {
        method: 'POST',
        body: JSON.stringify({ decision, ...opts }),
      });
      // Done with this case: back to the reviewer's queue, which says what just happened.
      router.push(`/stages/${stage}?done=${encodeURIComponent(c?.ref ?? '')}&decision=${decision}`);
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : 'Action failed.';
    }
  }
  async function sapDecision(
    decision: 'approve' | 'reject',
    note?: string,
  ): Promise<string | null> {
    try {
      await apiFetch(`/cases/${id}/sap-decision`, {
        method: 'POST',
        body: JSON.stringify({ decision, note }),
      });
      router.push(`/stages/sap?done=${encodeURIComponent(c?.ref ?? '')}&decision=${decision}`);
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : 'Action failed.';
    }
  }
  /** Legal: approve (comment optional), or send the agreement back for correction (comment required). */
  async function legalSubmit() {
    // The question (and, for a correction, the comment) are required fields: anything missing is
    // outlined in red and scrolled to (lib/validation.ts).
    if (!revealInvalid(legalRef.current)) {
      setMsg(null);
      return;
    }
    const note = legalNote.trim();
    if (legalReview === 'correction' && !note) {
      markQuestion(legalRef.current?.querySelector('.lgr-note') ?? null, 'This field is required.');
      return;
    }
    setLegalBusy(true);
    try {
      if (legalReview === 'ok') {
        setMsg(await stageDecision('legal', 'approve', { note: note || undefined }));
        return;
      }
      await apiFetch(`/cases/${id}/legal/correction`, {
        method: 'POST',
        body: JSON.stringify({ note }),
      });
      router.push(`/stages/legal?done=${encodeURIComponent(c?.ref ?? '')}&decision=sendback`);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setLegalBusy(false);
    }
  }
  /** Run an approve (no dialog): a failure goes to the page alert, success clears it. */
  async function approve(run: () => Promise<string | null>) {
    setMsg(await run());
  }
  function confirmSap() {
    if (!window.confirm('Confirm this vendor into SAP/ERP and activate it?')) return;
    void approve(() => sapDecision('approve'));
  }
  async function lifecycle(path: 'block' | 'reactivate') {
    const reason = window.prompt(`Reason to ${path}:`);
    if (!reason) return;
    try {
      await apiFetch(`/cases/${id}/${path}`, { method: 'POST', body: JSON.stringify({ reason }) });
      await load();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Action failed.');
    }
  }

  if (!c)
    return (
      <main className="wrap">
        {msg ? (
          <p className="error">{msg}</p>
        ) : (
          <div className="card">
            <SkeletonLines count={5} />
          </div>
        )}
      </main>
    );

  const STAGE_LABELS: Record<string, string> = {
    infosec: 'InfoSec',
    fcu: 'FCU',
    operation: 'Operation',
    legal: 'Legal',
    ey: 'EY DD',
    ncm: 'NCM Approval',
    sap: 'SAP confirmation',
  };
  const REVIEW_ROLES = ['infosec', 'fcu', 'operation', 'legal', 'ey', 'ncm'];
  const sequentialStages = c.sequentialStages ?? [];
  // The one stage this viewer owns and which is awaiting them: a parallel review, or the
  // sequential step (Operation) the case is currently on.
  const myStage = [...(c.reviewStages ?? []), ...sequentialStages].find(
    (s) =>
      REVIEW_ROLES.includes(s) &&
      roles.includes(s) &&
      c.stages?.[s]?.status === 'pending' &&
      (!sequentialStages.includes(s) || c.stage === s),
  );
  const isStepReviewer = !!myStage && sequentialStages.includes(myStage);
  const isSapReviewer = roles.includes('sap');
  const detail = c as unknown as VendorDetailsData;
  // Sole proprietorship: the trade name (unless "NA"); otherwise the legal name.
  const vendorName = vendorDisplayName(c);
  // Documents shaped for the Vendor Details modal (download URL resolved here).
  const docFiles = docs.map((d) => ({
    id: d.id,
    docType: d.docType,
    filename: d.filename,
    status: d.status,
    version: d.version,
    createdAt: d.createdAt,
    sizeBytes: d.sizeBytes,
    href: `${API_BASE}/cases/${id}/documents/${d.id}/download`,
  }));
  const vendorModal = showDetails && (
    <VendorDetailsModal
      data={detail}
      docs={docFiles}
      activity={c.activity}
      caseId={c.id}
      onClose={() => setShowDetails(false)}
    />
  );
  // Reviewers see the sub-category's name, not the internal category id.
  const categoryText =
    c.subCategoryName || c.categoryKey.replace(/_/g, ' ').replace(/^./, (x) => x.toUpperCase());
  const vendorCard = (
    <>
      <Card
        id="vendor"
        title="Vendor details"
        icon="building"
        aside={
          <div className="req__actions">
            {/* At the FCU stage the checks are shown read-only below; nothing is re-run from there. */}
            {roles.includes('fcu') && myStage !== 'fcu' && (
              <Link className="btn btn--sm btn--ghost" href={`/cases/${c.id}/kyc`}>
                Digi KYC & risk checks
              </Link>
            )}
            <button
              type="button"
              className="btn btn--sm btn--ghost"
              onClick={() => setShowDetails(true)}
            >
              View full details
            </button>
          </div>
        }
      >
        <Field label="Legal name" value={c.legalName} />
        <Field label="Trade name" value={c.tradeName} />
        <Field label="Business address" value={c.businessAddress} wide />
        <Field label="GSTIN" value={c.gstin || 'No GST registration'} mono={!!c.gstin} />
        <Field label="Contact" value={c.contactEmail} />
        <Field label="Vendor sub-category" value={categoryText} />
      </Card>
      {vendorModal}
    </>
  );

  // Shared look for the reviewer screens: avatar header with the decision buttons, and one alert box.
  const reviewHeader = (pill: ReactNode, actions: ReactNode) => (
    <div className="rv-head">
      <span className="vdm__avatar" aria-hidden="true">
        {initials(vendorName)}
      </span>
      <div className="rv-head__text">
        <h1>{vendorName}</h1>
        <div className="vdm__meta">
          <code>{c.ref}</code>
          {pill}
        </div>
      </div>
      {actions}
    </div>
  );
  const infoMsg = !!msg && /^(Document uploaded|Verification run)/.test(msg);
  const alertBox = msg ? (
    <div
      className={`rv-alert rv-alert--${infoMsg ? 'info' : 'warn'}`}
      role={infoMsg ? 'status' : 'alert'}
    >
      <Icon name={infoMsg ? 'check' : 'alert'} size={18} />
      <span>{msg}</span>
    </div>
  ) : null;

  // FCU: the findings form is complete once the set-up, the address checks (with proofs, or the
  // FCU vendor's answers), the overall finding and the report are in.
  const fcuPayload = (): FcuPayload | null => buildFcuPayload(fcuForm, fcuReview, docs);
  const fcuReady = fcuProgress(fcuForm, fcuReview, docs).items.report;
  function approveFcu() {
    setFcuTried(true); // highlight whatever is still missing, right next to the field
    const payload = fcuPayload();
    if (!payload || !fcuReady) {
      setMsg('Complete the highlighted items before approving.');
      scrollToFirstInvalid();
      return;
    }
    setMsg(null);
    void approve(() => stageDecision('fcu', 'approve', { fcu: payload }));
  }

  // Submit from the send-back / reject dialog. Resolves to an error to show in the dialog, or null.
  async function submitDialog(note: string): Promise<string | null> {
    if (!dialog) return null;
    const error =
      dialog.scope === 'sap'
        ? await sapDecision('reject', note)
        : await stageDecision(myStage!, dialog.kind, {
            note,
            // Keep whatever FCU findings were filled in alongside the decision.
            fcu: myStage === 'fcu' ? (fcuPayload() ?? undefined) : undefined,
          });
    if (!error) {
      setDialog(null);
      setMsg(null);
    }
    return error;
  }
  const deleteDialog = deleting ? (
    <DeleteFileDialog
      filename={deleting.filename}
      onCancel={() => setDeleting(null)}
      onConfirm={() => removeDoc(deleting)}
    />
  ) : null;
  const decisionDialog = dialog ? (
    <DecisionDialog
      kind={dialog.kind}
      vendor={vendorName}
      team={dialog.scope === 'stage' && myStage ? STAGE_LABELS[myStage] : undefined}
      onCancel={() => setDialog(null)}
      onSubmit={submitDialog}
    />
  ) : null;

  // A parallel reviewer (InfoSec/FCU/Operation/Legal) gets a clean, focused review screen.
  if (myStage) {
    const answers: [string, boolean][] = [
      ['Information Technology — Hardware', c.isecItHardware],
      ['Information Technology — Software', c.isecItSoftware],
      ["Access to HFCL's systems", c.isecAccessSystem],
      ["Access to HFCL's IT network", c.isecAccessNetwork],
      ["Access to HFCL's applications", c.isecAccessApps],
      ['Access to PII (customer / employee / partner)', c.isecAccessPii],
    ];
    return (
      <main className="wrap rv-page">
        <p className="crumbs">
          <Link href={`/stages/${myStage}`}>{STAGE_LABELS[myStage]} queue</Link>
        </p>
        {reviewHeader(
          <span className="pill pill--warn">
            {STAGE_LABELS[myStage]}
            {isStepReviewer ? '' : ' review'}
          </span>,
          <div className="rv-actions">
            <button
              className="btn"
              disabled={legalBusy}
              onClick={() =>
                myStage === 'fcu'
                  ? approveFcu()
                  : myStage === 'legal'
                    ? void legalSubmit()
                    : void approve(() => stageDecision(myStage, 'approve'))
              }
            >
              {myStage === 'legal' && legalReview === 'correction'
                ? 'Send back for correction'
                : 'Approve'}
            </button>
            <button
              className="btn btn--ghost"
              onClick={() => setDialog({ kind: 'sendback', scope: 'stage' })}
            >
              Send back
            </button>
            <button
              className="btn btn--ghost"
              onClick={() => setDialog({ kind: 'reject', scope: 'stage' })}
            >
              Reject
            </button>
          </div>,
        )}
        {alertBox}

        <div className="rv-stack">
          {myStage === 'fcu' && <SectionNav sections={FCU_SECTIONS} />}
          {vendorCard}

          {/* Operation reads this in the review workflow below. */}
          {!isStepReviewer &&
            (['scm', 'rcm'] as const).map((g) => {
              const row = c.stages?.[g];
              return row?.remark ? (
                <Card key={g} title={`${g.toUpperCase()} feedback`} icon="comment">
                  <Field
                    label={`Remark${row.actionedByName ? ` by ${row.actionedByName}` : ''}`}
                    value={row.remark}
                    wide
                  />
                </Card>
              ) : null;
            })}

          {isStepReviewer && (
            <ParallelReview
              stages={c.stages ?? {}}
              reviewStages={c.reviewStages ?? []}
              caseStage={c.stage}
              sequentialStages={sequentialStages}
              gates={c.gateStages}
            />
          )}

          {myStage === 'infosec' && (
            <Card title="Access requested" icon="lock">
              <Group>Why this case was routed to InfoSec</Group>
              {answers.map(([label, val]) => (
                <Field key={label} label={label} value={val ? 'Yes' : 'No'} badge invert />
              ))}
            </Card>
          )}

          {myStage === 'fcu' && (
            <>
              <section id="vd-automated" className="vdm__card rv-card--form">
                <h3 className="vdm__cardtitle">
                  <span className="vdm__ico">
                    <Icon name="shield" size={16} />
                  </span>
                  FCU DD automated check
                </h3>
                <FcuAutomatedChecks caseId={c.id} kycMode={c.kycMode} docs={docs} />
              </section>

              <section id="vd-findings" className="vdm__card rv-card--form">
                <h3 className="vdm__cardtitle">
                  <span className="vdm__ico">
                    <Icon name="check" size={16} />
                  </span>
                  Overall findings
                </h3>
                <FcuFindings
                  caseId={c.id}
                  meName={meName}
                  docs={docs}
                  form={fcuForm}
                  onChange={(patch) => setFcuForm((f) => ({ ...f, ...patch }))}
                  review={fcuReview}
                  onReview={setFcuReview}
                  tried={fcuTried}
                  uploading={uploading}
                  onUpload={(files, type) => void uploadDoc(files, type, 'fcu_review')}
                  onRemove={setDeleting}
                />
              </section>
            </>
          )}

          {myStage === 'ey' && (
            <section className="vdm__card rv-card--form">
              <h3 className="vdm__cardtitle">
                <span className="vdm__ico">
                  <Icon name="doc" size={16} />
                </span>
                EY due-diligence report
              </h3>
              <div className="rv-sub">
                <h4>EY report</h4>
                <span className="rv-tag rv-tag--req">Required to approve</span>
              </div>
              <FileList
                caseId={c.id}
                files={docs.filter((d) => d.docType === 'ey_dd_report' && d.status === 'CLEAN')}
                onRemove={setDeleting}
              />
              <Dropzone
                accept=".pdf,.jpg,.jpeg,.png"
                busy={uploading}
                hint="PDF, JPG or PNG · one or more files · malware-scanned on upload"
                onFiles={(files) => void uploadDoc(files, 'ey_dd_report', 'ey_review')}
              />
            </section>
          )}

          {myStage === 'legal' && (
            <section className="vdm__card rv-card--form">
              <h3 className="vdm__cardtitle">
                <span className="vdm__ico">
                  <Icon name="doc" size={16} />
                </span>
                Agreement
              </h3>
              {c.signAgreement && (
                <ReadOnlyChoice
                  name="ro-signAgreement"
                  question="Do you want to proceed with signing the vendor agreement?"
                  value={c.signAgreement}
                  options={[
                    ['yes', 'Yes'],
                    ['no', 'No'],
                  ]}
                />
              )}
              {c.signAgreement !== 'no' && (
                <ReadOnlyChoice
                  name="ro-agreementMode"
                  question="How will the vendor agreement be signed?"
                  value={c.agreementMode}
                  options={[
                    ['digital', 'Digitally (e-sign)'],
                    ['manual', 'Manually (physical signature)'],
                  ]}
                />
              )}
              {c.agreementMode === 'manual' && (
                <div className="qrow qrow--readonly">
                  <span className="qrow__label">Draft agreement</span>
                  <div className="fv-docs">
                    {docs
                      .filter((d) => d.docType === DRAFT_AGREEMENT_DOC_TYPE)
                      .map((d) => (
                        <DocLink
                          key={d.id}
                          className="fv-doc"
                          href={`${API_BASE}/cases/${c.id}/documents/${d.id}/download`}
                          filename={d.filename}
                          title={`Open ${d.filename}`}
                        >
                          <Icon name="doc" size={14} />
                          <span className="fv-doc__name">{d.filename}</span>
                        </DocLink>
                      ))}
                    {!docs.some((d) => d.docType === DRAFT_AGREEMENT_DOC_TYPE) && (
                      <span className="muted">Not uploaded</span>
                    )}
                  </div>
                </div>
              )}
            </section>
          )}

          {myStage === 'legal' && (
            <section ref={legalRef} className="vdm__card rv-card--form">
              <h3 className="vdm__cardtitle">
                <span className="vdm__ico">
                  <Icon name="check" size={16} />
                </span>
                Agreement review
              </h3>
              <div
                className="qrow"
                role="radiogroup"
                aria-label="Does the agreement need correction?"
              >
                <span className="qrow__label">
                  Have you reviewed the agreement? Does it need any correction?
                </span>
                <div className="qrow__opts">
                  <label className="radio">
                    <input
                      type="radio"
                      name="legalReview"
                      required
                      checked={legalReview === 'ok'}
                      onChange={() => setLegalReview('ok')}
                    />
                    No, it&apos;s fine
                  </label>
                  <label className="radio">
                    <input
                      type="radio"
                      name="legalReview"
                      required
                      checked={legalReview === 'correction'}
                      onChange={() => setLegalReview('correction')}
                    />
                    Yes, needs correction
                  </label>
                </div>
              </div>
              {legalReview && (
                <label className="lgr-note">
                  <span>
                    {legalReview === 'correction' ? 'What needs correcting?' : 'Comment'}
                    {legalReview === 'ok' && <span className="muted"> (optional)</span>}
                  </span>
                  <textarea
                    className="rv-text"
                    value={legalNote}
                    maxLength={2000}
                    rows={4}
                    required={legalReview === 'correction'}
                    placeholder={
                      legalReview === 'correction'
                        ? 'Clauses to change, missing terms, wrong details…'
                        : 'Anything the team should know (optional)'
                    }
                    onChange={(e) => setLegalNote(e.target.value)}
                  />
                </label>
              )}
              {legalReview && (
                <div className="lgr-actions">
                  <button
                    type="button"
                    className="btn"
                    disabled={legalBusy}
                    onClick={() => void legalSubmit()}
                  >
                    {legalBusy
                      ? 'Saving…'
                      : legalReview === 'correction'
                        ? 'Send back to proposer'
                        : 'Approve'}
                  </button>
                </div>
              )}
            </section>
          )}
        </div>
        {decisionDialog}
        {deleteDialog}
      </main>
    );
  }

  // SAP confirmation — final stage. Shows every parallel stage's completion, then confirms.
  if (isSapReviewer && (c.stage === 'sap' || c.stage === 'approved' || c.stage === 'rejected')) {
    const active = c.reviewStages ?? [];
    const allDone = [...active, ...sequentialStages].every(
      (s) => c.stages?.[s]?.status === 'approved',
    );
    const fcuData = c.stages?.fcu?.data;
    return (
      <main className="wrap rv-page">
        <p className="crumbs">
          <Link href="/stages/sap">SAP confirmation queue</Link>
        </p>
        {reviewHeader(
          <span
            className={`pill ${c.stage === 'approved' ? 'pill--ok' : c.stage === 'rejected' ? 'pill--danger' : 'pill--warn'}`}
          >
            {STAGE_LABELS.sap}: {c.stage}
          </span>,
          c.stage === 'sap' ? (
            <div className="rv-actions">
              <button className="btn" disabled={!allDone || !agreementReady} onClick={confirmSap}>
                Confirm &amp; activate
              </button>
              <button
                className="btn btn--ghost"
                onClick={() => setDialog({ kind: 'reject', scope: 'sap' })}
              >
                Reject
              </button>
            </div>
          ) : null,
        )}
        {alertBox}

        <div className="rv-stack">
          {vendorCard}

          <ParallelReview
            stages={c.stages ?? {}}
            reviewStages={active}
            caseStage={c.stage}
            sequentialStages={sequentialStages}
            gates={c.gateStages}
            canConfirmSap={agreementReady}
            onConfirmSap={confirmSap}
          />

          {!agreementReady && c.stage === 'sap' && (
            <div className="rv-alert rv-alert--warn" role="status">
              <Icon name="clock" size={18} />
              <span>SAP confirmation opens once the vendor agreement is signed.</span>
            </div>
          )}
          <AgreementExecution caseId={c.id} onState={setAgreementState} />

          {fcuData?.overallFinding && (
            <Card title="FCU findings" icon="search">
              <Field
                label="Residential address check conducted"
                value={fcuData.residentialAddressCheck ? 'Yes' : 'No'}
                badge
              />
              <Field
                label="Office address check conducted"
                value={fcuData.officeAddressCheck ? 'Yes' : 'No'}
                badge
              />
              <Field label="Overall finding" value={fcuData.overallFinding} badge />
              <Field label="Comment" value={fcuData.comment} wide />
            </Card>
          )}

          {c.stages?.legal?.data?.agreement && (
            <section className="vdm__card rv-card--form">
              <h3 className="vdm__cardtitle">
                <span className="vdm__ico">
                  <Icon name="doc" size={16} />
                </span>
                Legal agreement
              </h3>
              <pre style={{ whiteSpace: 'pre-wrap', margin: 0 }}>
                {c.stages.legal.data.agreement}
              </pre>
            </section>
          )}
        </div>
        {decisionDialog}
        {deleteDialog}
      </main>
    );
  }

  const terminal = c.stage === 'approved' || c.stage === 'rejected' || c.stage === 'cancelled';
  const reviewStages = c.reviewStages ?? [];
  // Every current stage is decided on its own review screen (Evaluation Card, SCM, the parallel
  // reviews, Operation, SAP), so the old workflow buttons (advance / return / reject / hold) only
  // belong to a case still on a stage of the old sequential workflow.
  const parallelPhase = ['review', 'sap', 'draft', ...GATE_STAGES, ...sequentialStages].includes(
    c.stage,
  );
  const actions = parallelPhase
    ? []
    : terminal
      ? c.stage === 'rejected'
        ? ['reopen']
        : []
      : c.onHold
        ? ['resume']
        : ['advance', 'return', 'reject', 'hold'];
  const isOwner = meId !== '' && (meId === c.createdById || meId === c.onBehalfOfId);
  // Agreement signed manually: Legal waits for the proposer to send the draft agreement.
  // Legal reviews in parallel (`review`), or as a step of its own for a collection agency.
  const draftAgreementDue =
    (c.stage === 'review' || c.stage === 'legal') && c.stages?.legal?.status === 'awaiting_draft';
  // Stages that a reviewer sent back to the proposer (they need to edit & resubmit those).
  const sentBackStages = [...GATE_STAGES, ...reviewStages, ...sequentialStages].filter(
    (s) => c.stages?.[s]?.status === 'sent_back',
  );
  const sentBack = sentBackStages.length > 0;
  const lastReturn = [...c.activity]
    .reverse()
    .find((a) => /_sendback$|^return$|infosec_returned/.test(a.action));
  const canEditDraft = isOwner && (c.stage === 'draft' || sentBack);

  // The one thing this proposer has to do next, if any. It lives on the Action Required tab, which
  // is highlighted while there is something to do and greyed out otherwise.
  const goTo = (elementId: string) => {
    setTab('overview');
    requestAnimationFrame(() =>
      document.getElementById(elementId)?.scrollIntoView({ behavior: 'smooth', block: 'center' }),
    );
  };
  const signedDue = isOwner && agreementState?.status === 'awaiting_upload';
  const linkDue = isOwner && !!agreementState?.canRetrigger;
  const task = canEditDraft
    ? {
        text: 'A reviewer asked for changes. Edit the case and submit it again.',
        button: 'Edit & Resubmit',
        icon: 'pencil',
        onClick: () => router.push(`/cases/new?id=${c.id}`),
      }
    : draftAgreementDue && isOwner
      ? {
          text:
            c.stages?.legal?.decision === 'correction'
              ? 'Legal asked for a correction. Upload the corrected draft and send it again.'
              : 'Upload the draft vendor agreement and send it to Legal.',
          button: 'Upload Agreement',
          icon: 'cloudUp',
          onClick: () => goTo('draft-agreement'),
        }
      : signedDue
        ? {
            text: 'Legal approved the agreement. Upload the signed copy.',
            button: 'Upload Signed Agreement',
            icon: 'cloudUp',
            onClick: () => goTo('agreement'),
          }
        : linkDue
          ? {
              text: 'The agreement was not signed by everyone. Send a new signing link.',
              button: 'Go to Agreement',
              icon: 'mail',
              onClick: () => goTo('agreement'),
            }
          : null;
  // Nothing to do any more (e.g. just done): leave the greyed-out tab.
  const shownTab: CaseTab = tab === 'action' && !task ? 'overview' : tab;

  return (
    <main className="wrap casev">
      <CaseHero
        name={vendorName}
        caseRef={c.ref}
        status={caseStatus({ stage: c.stage, onHold: c.onHold, sentBack })}
        vendorCode={c.vendorCode}
        createdAt={c.createdAt}
        proposer={c.proposerName}
        vendorType={categoryText}
        actions={
          <>
            {canEditDraft && (
              <Link className="btn btn--sm" href={`/cases/new?id=${c.id}`}>
                Edit &amp; resubmit
              </Link>
            )}
            {actions.map((a) => (
              <button
                key={a}
                className={`btn btn--sm${a === 'reject' ? ' btn--ghost' : ''}`}
                onClick={() => void act(a)}
              >
                {a}
              </button>
            ))}
            {c.stage === 'approved' && c.vendorStatus === 'ACTIVE' && (
              <button className="btn btn--sm btn--ghost" onClick={() => void lifecycle('block')}>
                block vendor
              </button>
            )}
            {c.stage === 'approved' && c.vendorStatus === 'BLOCKED' && (
              <button className="btn btn--sm" onClick={() => void lifecycle('reactivate')}>
                reactivate
              </button>
            )}
          </>
        }
      />
      {sentBack && (
        <div className="namematch namematch--warn">
          <strong>Changes requested</strong>
          <ul className="rv-remarks">
            {sentBackStages.map((st) => (
              <li key={st}>
                <strong>{STAGE_LABELS[st] ?? st}:</strong>{' '}
                {c.stages?.[st]?.remark || 'A reviewer asked for changes before this can proceed.'}
              </li>
            ))}
          </ul>
          {canEditDraft && (
            <>
              {' '}
              <Link href={`/cases/new?id=${c.id}`}>Edit the case</Link> and resubmit.
            </>
          )}
        </div>
      )}
      {c.stage === 'approved' && (
        <p className="note">
          Vendor status:{' '}
          <span className={`pill ${c.vendorStatus === 'ACTIVE' ? 'pill--ok' : 'tier--critical'}`}>
            {c.vendorStatus}
          </span>
        </p>
      )}
      {msg && (
        <p className="note" role="status">
          {msg}
        </p>
      )}

      <div className="casev__grid">
        <div className="casev__main">
          <CaseSteps
            stage={c.stage}
            stages={c.stages ?? {}}
            reviewStages={reviewStages}
            sequence={sequentialStages}
            gates={c.gateStages}
          />
          <div className="tabs" role="tablist" aria-label="Case sections">
            {CASE_TABS.map((t) => {
              const count = t.id === 'files' ? docs.length : undefined;
              const isAction = t.id === 'action';
              const idle = isAction && !task;
              return (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  id={`casetab-${t.id}`}
                  aria-selected={shownTab === t.id}
                  aria-controls={`casepanel-${t.id}`}
                  aria-disabled={idle || undefined}
                  disabled={idle}
                  className={`tab${shownTab === t.id ? ' is-active' : ''}${
                    isAction ? (idle ? ' tab--idle' : ' tab--due') : ''
                  }`}
                  onClick={() => setTab(t.id)}
                >
                  <Icon name={t.icon} size={16} />
                  {t.label}
                  {count != null && <span className="tab__count">{count}</span>}
                  {isAction && <span className="tab__count">{idle ? 'None' : '1'}</span>}
                </button>
              );
            })}
          </div>

          <div
            role="tabpanel"
            id="casepanel-action"
            aria-labelledby="casetab-action"
            hidden={shownTab !== 'action'}
          >
            {task && (
              <section className="card case-task">
                <span className="case-task__icon" aria-hidden="true">
                  <Icon name="bolt" size={22} />
                </span>
                <div className="case-task__body">
                  <h2>Action Required</h2>
                  <p>{task.text}</p>
                </div>
                <button type="button" className="btn" onClick={task.onClick}>
                  <Icon name={task.icon} size={18} />
                  {task.button}
                </button>
              </section>
            )}
          </div>

          <div
            role="tabpanel"
            id="casepanel-overview"
            aria-labelledby="casetab-overview"
            hidden={shownTab !== 'overview'}
          >
            {(c.stage === 'review' ||
              sequentialStages.includes(c.stage) ||
              c.stage === 'sap' ||
              c.stage === 'approved' ||
              c.stage === 'rejected' ||
              c.stage === 'cancelled') &&
              reviewStages.length > 0 && (
                <ParallelReview
                  stages={c.stages ?? {}}
                  reviewStages={reviewStages}
                  caseStage={c.stage}
                  sequentialStages={sequentialStages}
                  gates={c.gateStages}
                />
              )}

            {draftAgreementDue && isOwner && (
              <DraftAgreementTask
                caseId={c.id}
                correction={
                  c.stages?.legal?.decision === 'correction' && c.stages.legal.remark
                    ? { note: c.stages.legal.remark, by: c.stages.legal.actionedByName }
                    : null
                }
                onSent={async (ref) => {
                  setMsg(`${ref}: draft agreement sent to Legal.`);
                  await load();
                }}
              />
            )}

            <AgreementExecution caseId={c.id} onState={setAgreementState} />

            <Card
              title="Vendor details"
              icon="building"
              aside={
                <div className="req__actions">
                  {roles.includes('fcu') && (
                    <Link className="btn btn--sm btn--ghost" href={`/cases/${c.id}/kyc`}>
                      Digi KYC & risk checks
                    </Link>
                  )}
                  <button
                    type="button"
                    className="btn btn--sm btn--ghost"
                    onClick={() => setShowDetails(true)}
                  >
                    View full details
                  </button>
                </div>
              }
            >
              <Field label="Legal name" value={c.legalName} />
              <Field label="Trade name" value={c.tradeName} />
              <Field label="Vendor sub-category" value={categoryText} />
              <Field label="Business address" value={c.businessAddress} wide />
              <Field label="PAN" value={c.pan} mono />
              <Field label="GSTIN" value={c.gstin || 'No GST registration'} mono={!!c.gstin} />
              <Field label="Contact" value={c.contactEmail} />
              <Field label="Bank account" value={c.bankAccount} mono />
              <Field label="IFSC" value={c.ifsc} mono />
              {c.justification && <Field label="Justification" value={c.justification} wide />}
            </Card>
            {vendorModal}
          </div>

          <div
            role="tabpanel"
            id="casepanel-files"
            aria-labelledby="casetab-files"
            hidden={tab !== 'files'}
          >
            <CaseFiles
              caseId={c.id}
              files={docs}
              canUpload={perms.includes('document:upload')}
              onChanged={load}
            />
          </div>

          <div
            role="tabpanel"
            id="casepanel-audit"
            aria-labelledby="casetab-audit"
            hidden={tab !== 'audit'}
          >
            <CaseAuditTrail caseId={c.id} active={tab === 'audit'} />
          </div>
        </div>
      </div>
    </main>
  );
}

/** A questionnaire answer shown as on the proposer's form, read-only. */
function ReadOnlyChoice({
  name,
  question,
  value,
  options,
}: {
  name: string;
  question: string;
  value?: string | null;
  options: [string, string][];
}) {
  return (
    <div
      className="qrow qrow--readonly"
      role="radiogroup"
      aria-label={question}
      aria-readonly="true"
    >
      <span className="qrow__label">{question}</span>
      <div className="qrow__opts">
        {options.map(([v, label]) => (
          <label key={v} className={`radio${value === v ? ' is-chosen' : ''}`}>
            <input
              type="radio"
              name={name}
              checked={value === v}
              aria-readonly="true"
              tabIndex={value === v ? 0 : -1}
              onChange={() => undefined}
            />
            {label}
          </label>
        ))}
      </div>
    </div>
  );
}
