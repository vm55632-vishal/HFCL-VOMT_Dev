'use client';

import { useEffect, useState } from 'react';
import {
  FCU_OFFICE_PROOF_DOC_TYPE,
  FCU_RESIDENTIAL_PROOF_DOC_TYPE,
  INDIAN_STATES,
} from '@vop/shared';
import { apiFetch, ApiError, API_BASE } from '../lib/api';
import { Icon } from './icons';
import DocLink from './DocLink';
import type { CaseFile } from './CaseFiles';
import { Dropzone, Meter, Question, Segmented, formatBytes } from './ReviewForm';

interface Agency {
  id: string;
  name: string;
  state: string | null;
  contactEmail: string | null;
}

/** What the FCU fills in on the review screen. */
export interface FcuForm {
  initiatedOn: string;
  conductedBy: '' | 'inhouse' | 'agency';
  residential: '' | 'yes' | 'no';
  office: '' | 'yes' | 'no';
  finding: '' | 'positive' | 'negative';
  comment: string;
}

/** The FCU review's stored set-up (process owner, hand-off to an agency and its answers). */
export interface FcuReview {
  processOwnerName: string | null;
  /** The vendor's state (from the proposer's form or the GSTIN), or the one handed off for. */
  vendorState: string | null;
  initiatedOn: string | null;
  conductedBy: 'inhouse' | 'agency' | null;
  agency: { id: string; name: string; state: string | null; contactEmail: string | null } | null;
  handoffOn: string | null;
  agencyStatus: 'assigned' | 'submitted' | null;
  residentialCheck: boolean | null;
  officeCheck: boolean | null;
  agencySubmittedAt: string | null;
  agencySubmittedByName: string | null;
}

export interface FcuPayload {
  initiatedOn: string;
  conductedBy: 'inhouse' | 'agency';
  residentialAddressCheck: boolean;
  officeAddressCheck: boolean;
  overallFinding: 'positive' | 'negative';
  comment?: string;
}

export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const emptyFcuForm = (): FcuForm => ({
  initiatedOn: today(),
  conductedBy: '',
  residential: '',
  office: '',
  finding: '',
  comment: '',
});

const clean = (docs: CaseFile[], type: string) =>
  docs.filter((d) => d.docType === type && d.status === 'CLEAN');

/** Which required items are done, for the meter, the highlights and the approve check. */
export function fcuProgress(form: FcuForm, review: FcuReview | null, docs: CaseFile[]) {
  const proofOk = (answer: string, type: string) =>
    answer !== 'yes' || clean(docs, type).length > 0;
  const checks =
    form.conductedBy === 'agency'
      ? review?.conductedBy === 'agency' && review.agencyStatus === 'submitted'
      : form.conductedBy === 'inhouse' &&
        !!form.residential &&
        !!form.office &&
        proofOk(form.residential, FCU_RESIDENTIAL_PROOF_DOC_TYPE) &&
        proofOk(form.office, FCU_OFFICE_PROOF_DOC_TYPE);
  const items = {
    initiatedOn: !!form.initiatedOn,
    conductedBy: !!form.conductedBy,
    checks: !!checks,
    finding: !!form.finding,
    report: clean(docs, 'fcu_dd_report').length > 0,
  };
  return { items, done: Object.values(items).filter(Boolean).length, total: 5 };
}

/** The decision payload, or null when something required is missing. */
export function fcuPayload(
  form: FcuForm,
  review: FcuReview | null,
  docs: CaseFile[],
): FcuPayload | null {
  const p = fcuProgress(form, review, docs);
  if (!p.items.initiatedOn || !p.items.conductedBy || !p.items.checks || !form.finding) return null;
  const agency = form.conductedBy === 'agency';
  return {
    initiatedOn: form.initiatedOn,
    conductedBy: agency ? 'agency' : 'inhouse',
    residentialAddressCheck: agency
      ? review?.residentialCheck === true
      : form.residential === 'yes',
    officeAddressCheck: agency ? review?.officeCheck === true : form.office === 'yes',
    overallFinding: form.finding as 'positive' | 'negative',
    comment: form.comment.trim() || undefined,
  };
}

const longDate = (iso: string | null) =>
  iso
    ? new Date(iso.length === 10 ? `${iso}T00:00:00` : iso).toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : '';

/**
 * The FCU's "Overall findings": process owner (the signed-in FCU user), initiation date, who
 * conducts the address checks (in-house, or handed to an FCU vendor agency), the checks with a
 * proof for every "Yes", the overall finding, the final report and a comment.
 */
export default function FcuFindings({
  caseId,
  meName,
  docs,
  form,
  onChange,
  review,
  onReview,
  tried,
  uploading,
  onUpload,
  onRemove,
}: {
  caseId: string;
  meName: string;
  docs: CaseFile[];
  form: FcuForm;
  onChange: (patch: Partial<FcuForm>) => void;
  review: FcuReview | null;
  onReview: (r: FcuReview) => void;
  tried: boolean;
  uploading: boolean;
  onUpload: (files: File[], docType: string) => void;
  onRemove: (doc: CaseFile) => void;
}) {
  const [agencies, setAgencies] = useState<Agency[] | null>(null);
  const [vendorState, setVendorState] = useState('');
  const [agencyId, setAgencyId] = useState('');
  const [handoffOn, setHandoffOn] = useState(today());
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The stored set-up: fill the form from it once.
  useEffect(() => {
    let live = true;
    apiFetch<FcuReview>(`/cases/${caseId}/fcu`)
      .then((r) => {
        if (!live) return;
        onReview(r);
        onChange({
          ...(r.initiatedOn ? { initiatedOn: r.initiatedOn } : {}),
          ...(r.conductedBy ? { conductedBy: r.conductedBy } : {}),
        });
        if (r.vendorState) setVendorState(r.vendorState);
        if (r.agency) setAgencyId(r.agency.id);
        if (r.handoffOn) setHandoffOn(r.handoffOn);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [caseId]);

  useEffect(() => {
    if (form.conductedBy !== 'agency' || agencies) return;
    apiFetch<Agency[]>('/fcu/agencies/active')
      .then(setAgencies)
      .catch(() => setAgencies([]));
  }, [form.conductedBy, agencies]);

  // FCU vendors are per state: offer the ones covering the vendor's state.
  const inState = (agencies ?? []).filter((a) => a.state === vendorState);
  const chosen = inState.find((a) => a.id === agencyId) ?? null;
  useEffect(() => {
    if (!agencies || chosen) return;
    setAgencyId(inState.length === 1 ? inState[0]!.id : '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agencies, vendorState]);

  const progress = fcuProgress(form, review, docs);
  const handedOff = review?.conductedBy === 'agency' && !!review.agencyStatus;
  const showHandoff = form.conductedBy === 'agency' && (!handedOff || changing);

  async function handOff() {
    if (!vendorState || !chosen) {
      setError(vendorState ? 'Choose the FCU vendor.' : 'Choose the vendor state.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const r = await apiFetch<FcuReview>(`/cases/${caseId}/fcu/handoff`, {
        method: 'POST',
        body: JSON.stringify({
          vendorState,
          agencyId: chosen.id,
          initiatedOn: form.initiatedOn,
          handoffOn,
        }),
      });
      onReview(r);
      setChanging(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not hand the case off.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Meter done={progress.done} total={progress.total} />

      <div className="ff-grid">
        <div className="ff-field">
          <span className="ff-label">Process owner</span>
          <span className="ff-value">
            <Icon name="user" size={14} /> {review?.processOwnerName || meName || '—'}
          </span>
        </div>
        <label className="ff-field">
          <span className="ff-label">Initiation date</span>
          <input
            type="date"
            className={`ff-input${tried && !form.initiatedOn ? ' is-invalid' : ''}`}
            value={form.initiatedOn}
            max={today()}
            onChange={(e) => onChange({ initiatedOn: e.target.value })}
          />
        </label>
      </div>

      <Question
        title="Who is conducting the review?"
        done={!!form.conductedBy}
        invalid={tried && !form.conductedBy}
      >
        <Segmented
          name="fcu-by"
          label="Who is conducting the review"
          value={form.conductedBy}
          onChange={(v) => onChange({ conductedBy: v })}
          options={[
            { value: 'inhouse', label: 'In-house' },
            { value: 'agency', label: 'FCU vendor' },
          ]}
        />
      </Question>

      {showHandoff && (
        <div className={`ff-handoff${tried && !progress.items.checks ? ' is-invalid' : ''}`}>
          <label className="ff-field">
            <span className="ff-label">Vendor state</span>
            <select
              className="ff-input"
              value={vendorState}
              onChange={(e) => setVendorState(e.target.value)}
            >
              <option value="">Choose…</option>
              {INDIAN_STATES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </label>
          <label className="ff-field">
            <span className="ff-label">FCU vendor name</span>
            <select
              className="ff-input"
              value={chosen?.id ?? ''}
              disabled={!vendorState}
              onChange={(e) => setAgencyId(e.target.value)}
            >
              <option value="">
                {agencies === null
                  ? 'Loading…'
                  : !vendorState
                    ? 'Choose the state first'
                    : inState.length === 0
                      ? 'No FCU vendor in this state'
                      : 'Choose…'}
              </option>
              {inState.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
          <div className="ff-field">
            <span className="ff-label">FCU vendor email</span>
            <span className="ff-input ff-readonly">{chosen?.contactEmail || '—'}</span>
          </div>
          <label className="ff-field">
            <span className="ff-label">Hand-off date</span>
            <input
              type="date"
              className="ff-input"
              value={handoffOn}
              min={form.initiatedOn || undefined}
              max={today()}
              onChange={(e) => setHandoffOn(e.target.value)}
            />
          </label>
          <div className="ff-handoff__actions">
            {changing && (
              <button type="button" className="btn btn--ghost" onClick={() => setChanging(false)}>
                Cancel
              </button>
            )}
            <button type="button" className="btn" disabled={busy} onClick={() => void handOff()}>
              {busy ? 'Handing off…' : 'Hand off'}
            </button>
          </div>
          {agencies && agencies.length === 0 && (
            <p className="muted ff-note">
              No FCU vendors yet. An admin adds them under FCU vendors.
            </p>
          )}
          {error && (
            <p className="fcu-q__err ff-note" role="alert">
              {error}
            </p>
          )}
        </div>
      )}

      {form.conductedBy === 'agency' && handedOff && !changing && review && (
        <section className="fv-review" aria-label="FCU vendor review">
          <header className="fv-review__head">
            <span className="fv-review__logo" aria-hidden="true">
              <Icon name="building" size={18} />
            </span>
            <div className="fv-review__title">
              <span className="fv-review__eyebrow">Conducted by FCU vendor</span>
              <strong>{review.agency?.name}</strong>
            </div>
            {review.agencyStatus === 'submitted' ? (
              <span className="pill pill--ok">Completed</span>
            ) : (
              <span className="pill pill--warn">In progress</span>
            )}
            <button
              type="button"
              className="btn btn--sm btn--ghost"
              onClick={() => setChanging(true)}
            >
              Change
            </button>
          </header>

          <dl className="fv-review__meta">
            <div>
              <dt>State</dt>
              <dd>{review.vendorState || '—'}</dd>
            </div>
            <div>
              <dt>Email</dt>
              <dd>{review.agency?.contactEmail || '—'}</dd>
            </div>
            <div>
              <dt>Handed off</dt>
              <dd>{longDate(review.handoffOn) || '—'}</dd>
            </div>
            <div>
              <dt>Completed</dt>
              <dd>
                {review.agencySubmittedAt ? (
                  <>
                    {longDate(review.agencySubmittedAt)}
                    {review.agencySubmittedByName && (
                      <small className="fv-review__by">{review.agencySubmittedByName}</small>
                    )}
                  </>
                ) : (
                  'Awaiting the vendor'
                )}
              </dd>
            </div>
          </dl>

          {review.agencyStatus === 'submitted' && (
            <table className="fv-review__table">
              <thead>
                <tr>
                  <th>Check</th>
                  <th>Result</th>
                  <th>Supporting document</th>
                </tr>
              </thead>
              <tbody>
                {[
                  {
                    label: 'Residential address',
                    yes: review.residentialCheck === true,
                    type: FCU_RESIDENTIAL_PROOF_DOC_TYPE,
                  },
                  {
                    label: 'Office address',
                    yes: review.officeCheck === true,
                    type: FCU_OFFICE_PROOF_DOC_TYPE,
                  },
                ].map((row) => (
                  <tr key={row.type}>
                    <td data-label="Check">{row.label}</td>
                    <td data-label="Result">
                      <span className={`fv-result fv-result--${row.yes ? 'yes' : 'no'}`}>
                        <Icon name={row.yes ? 'check' : 'x'} size={14} />
                        {row.yes ? 'Conducted' : 'Not conducted'}
                      </span>
                    </td>
                    <td data-label="Supporting document">
                      {row.yes && clean(docs, row.type).length > 0 ? (
                        <div className="fv-docs">
                          {clean(docs, row.type).map((d) => (
                            <DocLink
                              key={d.id}
                              className="fv-doc"
                              href={`${API_BASE}/cases/${caseId}/documents/${d.id}/download`}
                              filename={d.filename}
                              title={d.filename}
                            >
                              <Icon name="doc" size={14} />
                              <span className="fv-doc__name">{d.filename}</span>
                              <span className="fv-doc__size">{formatBytes(d.sizeBytes)}</span>
                            </DocLink>
                          ))}
                        </div>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      {form.conductedBy === 'inhouse' && (
        <>
          <CheckQuestion
            title="Residential address check conducted?"
            name="fcu-residential"
            value={form.residential}
            onChange={(v) => onChange({ residential: v })}
            tried={tried}
            files={clean(docs, FCU_RESIDENTIAL_PROOF_DOC_TYPE)}
            caseId={caseId}
            uploading={uploading}
            onUpload={(f) => onUpload(f, FCU_RESIDENTIAL_PROOF_DOC_TYPE)}
            onRemove={onRemove}
          />
          <CheckQuestion
            title="Office address check conducted?"
            name="fcu-office"
            value={form.office}
            onChange={(v) => onChange({ office: v })}
            tried={tried}
            files={clean(docs, FCU_OFFICE_PROOF_DOC_TYPE)}
            caseId={caseId}
            uploading={uploading}
            onUpload={(f) => onUpload(f, FCU_OFFICE_PROOF_DOC_TYPE)}
            onRemove={onRemove}
          />
        </>
      )}

      <Question title="Overall finding" done={!!form.finding} invalid={tried && !form.finding}>
        <Segmented
          name="fcu-finding"
          label="Overall finding"
          value={form.finding}
          onChange={(v) => onChange({ finding: v })}
          options={[
            { value: 'positive', label: 'Positive', tone: 'ok' },
            { value: 'negative', label: 'Negative', tone: 'bad' },
          ]}
        />
      </Question>

      <div className="rv-sub">
        <h4>Final FCU due-diligence report</h4>
        <span className="rv-tag rv-tag--req">Required</span>
      </div>
      <FileList caseId={caseId} files={clean(docs, 'fcu_dd_report')} onRemove={onRemove} />
      <Dropzone
        accept=".pdf,.jpg,.jpeg,.png"
        busy={uploading}
        invalid={tried && !progress.items.report}
        hint="PDF, JPG or PNG · one or more files"
        onFiles={(files) => onUpload(files, 'fcu_dd_report')}
      />

      <div className="rv-sub">
        <h4>Comment</h4>
        <span className="rv-tag">Optional</span>
      </div>
      <textarea
        className="rv-text"
        aria-label="Comment"
        value={form.comment}
        onChange={(e) => onChange({ comment: e.target.value })}
        rows={4}
        maxLength={4000}
      />
      <div className="rv-count">{form.comment.length} / 4000</div>
    </>
  );
}

/** A Yes / No address check; "Yes" asks for the supporting document right under it. */
function CheckQuestion({
  title,
  name,
  value,
  onChange,
  tried,
  files,
  caseId,
  uploading,
  onUpload,
  onRemove,
}: {
  title: string;
  name: string;
  value: '' | 'yes' | 'no';
  onChange: (v: 'yes' | 'no') => void;
  tried: boolean;
  files: CaseFile[];
  caseId: string;
  uploading: boolean;
  onUpload: (files: File[]) => void;
  onRemove: (doc: CaseFile) => void;
}) {
  const needsProof = value === 'yes' && files.length === 0;
  return (
    <div className="ff-check">
      <Question title={title} done={!!value && !needsProof} invalid={tried && !value}>
        <Segmented
          name={name}
          label={title}
          value={value}
          onChange={onChange}
          options={[
            { value: 'yes', label: 'Yes', tone: 'ok' },
            { value: 'no', label: 'No', tone: 'warn' },
          ]}
        />
      </Question>
      {value === 'yes' && (
        <div className="ff-proof">
          <span className="ff-label">Supporting document</span>
          <FileList caseId={caseId} files={files} onRemove={onRemove} />
          <Dropzone
            accept=".pdf,.jpg,.jpeg,.png"
            busy={uploading}
            invalid={tried && needsProof}
            hint="PDF, JPG or PNG"
            onFiles={onUpload}
          />
        </div>
      )}
    </div>
  );
}

export function FileList({
  caseId,
  files,
  onRemove,
}: {
  caseId: string;
  files: CaseFile[];
  /** Offered on files the server says this user may remove (their own upload, case open). */
  onRemove?: (doc: CaseFile) => void;
}) {
  if (files.length === 0) return null;
  return (
    <ul className="fcu-files">
      {files.map((d) => (
        <li key={d.id} className="fcu-file">
          <span className="fcu-file__ico">
            <Icon name="doc" size={18} />
          </span>
          <div className="fcu-file__main">
            <div className="fcu-file__name">{d.filename}</div>
            <div className="fcu-file__meta">
              {formatBytes(d.sizeBytes)}
              {d.uploadedByName ? ` · ${d.uploadedByName}` : ''}
            </div>
          </div>
          <DocLink
            className="btn btn--sm btn--ghost"
            href={`${API_BASE}/cases/${caseId}/documents/${d.id}/download`}
            filename={d.filename}
          >
            Open
          </DocLink>
          {onRemove && d.canRemove && (
            <button
              type="button"
              className="btn btn--sm btn--ghost fcu-file__remove"
              aria-label={`Delete ${d.filename}`}
              onClick={() => onRemove(d)}
            >
              Delete
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
