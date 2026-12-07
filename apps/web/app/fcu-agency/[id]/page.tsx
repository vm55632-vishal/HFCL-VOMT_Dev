'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { FCU_OFFICE_PROOF_DOC_TYPE, FCU_RESIDENTIAL_PROOF_DOC_TYPE } from '@vop/shared';
import { apiFetch, apiUpload, ApiError } from '../../../lib/api';
import { scrollToFirstInvalid } from '../../../lib/validation';
import { Icon } from '../../../components/icons';
import { DeleteFileDialog } from '../../../components/ConfirmDialog';
import { initials } from '../../../components/DetailParts';
import { Dropzone, Question, Segmented, formatBytes } from '../../../components/ReviewForm';

interface Doc {
  id: string;
  docType: string;
  filename: string;
  sizeBytes: number;
  status: string;
  mine: boolean;
}
interface AgencyCase {
  id: string;
  ref: string;
  vendorName: string;
  legalName: string;
  officeAddress: string;
  contactName: string;
  contactPhone: string;
  people: { role: string; name: string; address: string; pincode: string; mobile: string }[];
  handoffOn: string | null;
  status: 'assigned' | 'submitted';
  residentialCheck: boolean | null;
  officeCheck: boolean | null;
  submittedAt: string | null;
  documents: Doc[];
}

const ROLE: Record<string, string> = {
  proprietor: 'Proprietor',
  partner: 'Partner',
  director: 'Director',
  karta: 'Karta',
};

/** One case handed to the FCU vendor: the addresses to visit, two checks, and a proof per "Yes". */
export default function FcuAgencyCase() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [c, setC] = useState<AgencyCase | null>(null);
  const [residential, setResidential] = useState<'' | 'yes' | 'no'>('');
  const [office, setOffice] = useState<'' | 'yes' | 'no'>('');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  // The file waiting for the delete confirmation.
  const [deleting, setDeleting] = useState<Doc | null>(null);

  const load = useCallback(async () => {
    try {
      setC(await apiFetch<AgencyCase>(`/fcu-agency/cases/${id}`));
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : 'Could not load the case.');
    }
  }, [id]);
  useEffect(() => {
    void load();
  }, [load]);

  if (!c) {
    return (
      <main className="wrap rv-page">
        {msg ? <p className="note">{msg}</p> : <p className="muted">Loading…</p>}
      </main>
    );
  }

  const done = c.status === 'submitted';
  const files = (type: string) =>
    c.documents.filter((d) => d.docType === type && d.status === 'CLEAN');

  /** Upload one or more files, one after another (each is checked and malware-scanned). */
  async function upload(files: File[], docType: string) {
    setBusy(docType);
    setMsg(null);
    const failed: string[] = [];
    for (const file of files) {
      const form = new FormData();
      form.append('file', file);
      form.append('docType', docType);
      try {
        await apiUpload(`/fcu-agency/cases/${id}/documents`, form);
      } catch (err) {
        failed.push(`${file.name}: ${err instanceof ApiError ? err.message : 'upload failed'}`);
      }
    }
    if (failed.length) setMsg(`Not uploaded: ${failed.join('; ')}`);
    await load();
    setBusy(null);
  }

  async function remove(docId: string): Promise<string | null> {
    try {
      await apiFetch(`/fcu-agency/cases/${id}/documents/${docId}`, { method: 'DELETE' });
    } catch (err) {
      return err instanceof ApiError ? err.message : 'Could not delete the file.';
    }
    await load();
    setDeleting(null);
    return null;
  }

  async function submit() {
    setTried(true);
    const missingProof =
      (residential === 'yes' && files(FCU_RESIDENTIAL_PROOF_DOC_TYPE).length === 0) ||
      (office === 'yes' && files(FCU_OFFICE_PROOF_DOC_TYPE).length === 0);
    if (!residential || !office || missingProof) {
      setMsg('Complete the highlighted items.');
      scrollToFirstInvalid();
      return;
    }
    setBusy('submit');
    setMsg(null);
    try {
      await apiFetch(`/fcu-agency/cases/${id}/submit`, {
        method: 'POST',
        body: JSON.stringify({
          residentialAddressCheck: residential === 'yes',
          officeAddressCheck: office === 'yes',
        }),
      });
      // Handed back to FCU: the case leaves this vendor's list.
      router.push(`/fcu-agency?done=${encodeURIComponent(c?.ref ?? '')}`);
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : 'Could not submit.');
      setBusy(null);
    }
  }

  const check = (
    title: string,
    name: string,
    value: '' | 'yes' | 'no',
    set: (v: 'yes' | 'no') => void,
    docType: string,
  ) => {
    const list = files(docType);
    const needsProof = value === 'yes' && list.length === 0;
    return (
      <div className="ff-check">
        <Question title={title} done={!!value && !needsProof} invalid={tried && !value}>
          <Segmented
            name={name}
            label={title}
            value={value}
            onChange={set}
            options={[
              { value: 'yes', label: 'Yes', tone: 'ok' },
              { value: 'no', label: 'No', tone: 'warn' },
            ]}
          />
        </Question>
        {value === 'yes' && (
          <div className="ff-proof">
            <span className="ff-label">Supporting document</span>
            <FileList docs={list} onRemove={setDeleting} />
            <Dropzone
              accept=".pdf,.jpg,.jpeg,.png"
              busy={busy === docType}
              invalid={tried && needsProof}
              hint="PDF, JPG or PNG"
              onFiles={(f) => void upload(f, docType)}
            />
          </div>
        )}
      </div>
    );
  };

  return (
    <main className="wrap rv-page">
      <p className="crumbs">
        <Link href="/fcu-agency">FCU checks</Link>
      </p>
      <div className="rv-head">
        <span className="vdm__avatar" aria-hidden="true">
          {initials(c.vendorName)}
        </span>
        <div className="rv-head__text">
          <h1>{c.vendorName}</h1>
          <div className="vdm__meta">
            <code>{c.ref}</code>
            {done ? (
              <span className="pill pill--ok">Submitted</span>
            ) : (
              <span className="pill pill--warn">To do</span>
            )}
          </div>
        </div>
        {!done && (
          <div className="rv-actions">
            <button className="btn" disabled={busy === 'submit'} onClick={() => void submit()}>
              {busy === 'submit' ? 'Submitting…' : 'Submit'}
            </button>
          </div>
        )}
      </div>

      {msg && (
        <div className="rv-alert rv-alert--warn" role="alert">
          <Icon name="alert" size={18} />
          <span>{msg}</span>
        </div>
      )}

      <div className="rv-stack">
        <section className="vdm__card rv-card--form">
          <h3 className="vdm__cardtitle">
            <span className="vdm__ico">
              <Icon name="building" size={16} />
            </span>
            Office
          </h3>
          <dl className="ag-dl">
            <div>
              <dt>Legal name</dt>
              <dd>{c.legalName || '—'}</dd>
            </div>
            <div className="ag-dl__wide">
              <dt>Office address</dt>
              <dd>{c.officeAddress || '—'}</dd>
            </div>
            <div>
              <dt>Contact person</dt>
              <dd>{c.contactName || '—'}</dd>
            </div>
            <div>
              <dt>Contact number</dt>
              <dd>{c.contactPhone || '—'}</dd>
            </div>
          </dl>
        </section>

        {c.people.length > 0 && (
          <section className="vdm__card rv-card--form">
            <h3 className="vdm__cardtitle">
              <span className="vdm__ico">
                <Icon name="users" size={16} />
              </span>
              Residence
            </h3>
            <ul className="ag-people">
              {c.people.map((p, i) => (
                <li key={i}>
                  <strong>{p.name}</strong>
                  <span className="muted">{ROLE[p.role] ?? p.role}</span>
                  <span>
                    {p.address}
                    {p.pincode && !p.address.includes(p.pincode) ? ` - ${p.pincode}` : ''}
                  </span>
                  {p.mobile && <span className="muted">{p.mobile}</span>}
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="vdm__card rv-card--form">
          <h3 className="vdm__cardtitle">
            <span className="vdm__ico">
              <Icon name="check" size={16} />
            </span>
            Address checks
          </h3>
          {done ? (
            <ul className="ff-answers">
              <li>
                <span>Residential address check conducted?</span>
                <Answer yes={c.residentialCheck === true} />
                <FileList docs={files(FCU_RESIDENTIAL_PROOF_DOC_TYPE)} />
              </li>
              <li>
                <span>Office address check conducted?</span>
                <Answer yes={c.officeCheck === true} />
                <FileList docs={files(FCU_OFFICE_PROOF_DOC_TYPE)} />
              </li>
            </ul>
          ) : (
            <>
              {check(
                'Residential address check conducted?',
                'ag-residential',
                residential,
                setResidential,
                FCU_RESIDENTIAL_PROOF_DOC_TYPE,
              )}
              {check(
                'Office address check conducted?',
                'ag-office',
                office,
                setOffice,
                FCU_OFFICE_PROOF_DOC_TYPE,
              )}
            </>
          )}
        </section>
      </div>
      {deleting && (
        <DeleteFileDialog
          filename={deleting.filename}
          onCancel={() => setDeleting(null)}
          onConfirm={() => remove(deleting.id)}
        />
      )}
    </main>
  );
}

function Answer({ yes }: { yes: boolean }) {
  return <span className={`pill ${yes ? 'pill--ok' : 'pill--warn'}`}>{yes ? 'Yes' : 'No'}</span>;
}

function FileList({ docs, onRemove }: { docs: Doc[]; onRemove?: (doc: Doc) => void }) {
  if (docs.length === 0) return null;
  return (
    <ul className="fcu-files">
      {docs.map((d) => (
        <li key={d.id} className="fcu-file">
          <span className="fcu-file__ico">
            <Icon name="doc" size={18} />
          </span>
          <div className="fcu-file__main">
            <div className="fcu-file__name">{d.filename}</div>
            <div className="fcu-file__meta">{formatBytes(d.sizeBytes)}</div>
          </div>
          {onRemove && d.mine && (
            <button
              type="button"
              className="btn btn--sm btn--ghost"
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
