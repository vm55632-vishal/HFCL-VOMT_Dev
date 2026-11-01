'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { MANUAL_KYC_DOC_TYPE } from '@vop/shared';
import { apiFetch, apiUpload, ApiError } from '../lib/api';
import { Icon } from './icons';

interface KycDoc {
  id: string;
  filename: string;
  sizeBytes: number;
  status: string;
  docType: string;
  canRemove?: boolean;
}

const size = (n: number) =>
  n < 1024 * 1024
    ? `${Math.max(1, Math.round(n / 1024))} KB`
    : `${(n / 1024 / 1024).toFixed(1)} MB`;

/**
 * Uploads for a manual route: KYC supporting documents instead of Digi KYC, or the manually signed
 * vendor agreement.
 * Files go to the case like any other upload (checked by content and malware-scanned).
 */
export default function ManualKycDocs({
  caseId,
  beforeUpload,
  onCount,
  readOnly = false,
  docType = MANUAL_KYC_DOC_TYPE,
  what = 'the KYC documents',
}: {
  caseId: string;
  /** Runs before an upload, e.g. to save the draft first. */
  beforeUpload?: () => Promise<void>;
  /** Told how many supporting documents are on the case. */
  onCount: (n: number) => void;
  readOnly?: boolean;
  /** Document type the files are stored as (default: KYC supporting documents). */
  docType?: string;
  /** What is being uploaded, for the prompts (e.g. "the signed agreement"). */
  what?: string;
}) {
  const [docs, setDocs] = useState<KycDoc[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const all = await apiFetch<KycDoc[]>(`/cases/${caseId}/documents`);
      setDocs(all.filter((d) => d.docType === docType));
    } catch {
      /* the list stays as it was */
    }
  }, [caseId, docType]);
  useEffect(() => {
    void load();
  }, [load]);
  useEffect(() => {
    onCount(docs.filter((d) => d.status === 'CLEAN').length);
  }, [docs, onCount]);

  async function upload(files: FileList | File[]) {
    const list = Array.from(files);
    if (!list.length || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (beforeUpload) await beforeUpload();
      for (const file of list) {
        const form = new FormData();
        form.append('file', file);
        form.append('docType', docType);
        form.append('source', 'vendor_form');
        await apiUpload(`/cases/${caseId}/documents`, form);
      }
    } catch (err) {
      setError(err instanceof ApiError || err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setBusy(false);
      await load();
    }
  }

  async function remove(id: string) {
    setError(null);
    try {
      await apiFetch(`/cases/${caseId}/documents/remove`, {
        method: 'POST',
        body: JSON.stringify({ ids: [id] }),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove the file.');
    }
    await load();
  }

  return (
    <div className="mkyc">
      {!readOnly && (
        <label
          className={`cf-drop${over ? ' is-over' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            void upload(e.dataTransfer.files);
          }}
        >
          <input
            ref={inputRef}
            type="file"
            multiple
            accept=".pdf,.jpg,.jpeg,.png"
            className="sr-only"
            onChange={(e) => {
              if (e.target.files) void upload(e.target.files);
              e.currentTarget.value = '';
            }}
          />
          <span className="cf-drop__icon" aria-hidden="true">
            <Icon name="upload" size={22} />
          </span>
          <span>
            {busy ? (
              <strong>Uploading and scanning…</strong>
            ) : (
              <>
                <strong>Drag {what} here</strong> or <u>browse</u>
              </>
            )}
          </span>
          <small>
            PDF, JPG or PNG · you can add several files · each one is scanned for malware
          </small>
        </label>
      )}
      {error && (
        <p className="cf-note cf-note--error" role="alert">
          <Icon name="alert" size={16} />
          {error}
        </p>
      )}
      {docs.length > 0 ? (
        <ul className="mkyc__list">
          {docs.map((d) => (
            <li key={d.id}>
              <span className="mkyc__icon" aria-hidden="true">
                <Icon name="doc" size={16} />
              </span>
              <span className="mkyc__name" title={d.filename}>
                {d.filename}
              </span>
              <span className="muted">{size(d.sizeBytes)}</span>
              <span className={`cf-status${d.status === 'CLEAN' ? ' is-clean' : ''}`}>
                {d.status === 'CLEAN' ? 'Scanned clean' : d.status.toLowerCase()}
              </span>
              {!readOnly && d.canRemove && (
                <button
                  type="button"
                  className="cf-x"
                  aria-label={`Remove ${d.filename}`}
                  onClick={() => void remove(d.id)}
                >
                  <Icon name="close" size={16} />
                </button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">Nothing uploaded yet. Add at least one file.</p>
      )}
    </div>
  );
}
