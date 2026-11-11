'use client';

import { useRef, useState, type ReactNode } from 'react';
import { Icon } from './icons';
import { useModalBehavior } from './useModalBehavior';

/**
 * A short confirm-or-cancel dialog in the app's own style (instead of the browser's `confirm`).
 * `onConfirm` resolves to an error message to show inside the dialog (it stays open), or `null`
 * on success (the caller then closes it).
 */
export default function ConfirmDialog({
  title,
  children,
  confirmLabel = 'Confirm',
  busyLabel = 'Working…',
  tone = 'danger',
  onCancel,
  onConfirm,
}: {
  title: string;
  children?: ReactNode;
  confirmLabel?: string;
  busyLabel?: string;
  tone?: 'danger' | 'warn';
  onCancel: () => void;
  onConfirm: () => Promise<string | null>;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useModalBehavior({ panelRef, initialFocusRef: cancelRef, onClose: onCancel, blocked: busy });

  async function confirm() {
    setBusy(true);
    setError(null);
    const err = await onConfirm();
    if (err) {
      setError(err);
      setBusy(false);
    }
  }

  return (
    <div
      className="vdm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div
        ref={panelRef}
        className="vdm__panel dlg cdlg"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="cdlg-title"
        aria-describedby={children ? 'cdlg-text' : undefined}
      >
        <div className="vdm__grab" aria-hidden="true" />
        <div className="dlg__body">
          <span
            className={`dlg__icon dlg__icon--${tone === 'danger' ? 'bad' : 'warn'}`}
            aria-hidden="true"
          >
            <Icon name={tone === 'danger' ? 'close' : 'alert'} size={24} />
          </span>
          <h2 id="cdlg-title">{title}</h2>
          {children && (
            <div id="cdlg-text" className="dlg__text">
              {children}
            </div>
          )}
          {error && (
            <div className="rv-alert rv-alert--warn" role="alert" style={{ marginTop: 12 }}>
              <Icon name="alert" size={18} />
              <span>{error}</span>
            </div>
          )}
        </div>
        <div className="dlg__foot">
          <button
            ref={cancelRef}
            type="button"
            className="btn btn--ghost"
            onClick={onCancel}
            disabled={busy}
          >
            Cancel
          </button>
          <button
            type="button"
            className={`btn ${tone === 'danger' ? 'btn--destructive' : ''}`}
            onClick={() => void confirm()}
            disabled={busy}
          >
            {busy ? busyLabel : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/** The standard "delete this file?" dialog. */
export function DeleteFileDialog({
  filename,
  onCancel,
  onConfirm,
}: {
  filename: string;
  onCancel: () => void;
  onConfirm: () => Promise<string | null>;
}) {
  return (
    <ConfirmDialog
      title="Delete this file?"
      confirmLabel="Delete"
      busyLabel="Deleting…"
      onCancel={onCancel}
      onConfirm={onConfirm}
    >
      <span className="cdlg__file">
        <Icon name="doc" size={16} />
        <strong>{filename}</strong>
      </span>
      It will be removed from the case. The deletion is recorded in the audit trail.
    </ConfirmDialog>
  );
}
