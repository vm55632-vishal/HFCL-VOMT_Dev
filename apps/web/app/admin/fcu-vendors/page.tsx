'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { INDIAN_STATES } from '@vop/shared';
import { apiFetch, ApiError } from '../../../lib/api';
import { markQuestion, revealInvalid } from '../../../lib/validation';
import { Icon } from '../../../components/icons';
import { useModalBehavior } from '../../../components/useModalBehavior';

interface Agency {
  id: string;
  name: string;
  contactEmail: string | null;
  state: string | null;
  active: boolean;
  users: { id: string; name: string; email: string }[];
}

interface Draft {
  name: string;
  state: string;
  contactEmail: string;
}

const EMPTY: Draft = { name: '', state: '', contactEmail: '' };

/**
 * FCU vendors: outside field-verification agencies FCU can hand a case's address checks to, in the
 * current company, as one editable table. Each agency's people sign in with the FCU vendor role and
 * see only the cases handed to their agency.
 */
export default function FcuVendors() {
  const router = useRouter();
  const [rows, setRows] = useState<Agency[] | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [stateFilter, setStateFilter] = useState('');
  // The row being edited ('new' = the add row), and its values.
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [usersOf, setUsersOf] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setRows(await apiFetch<Agency[]>('/fcu/agencies'));
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) router.push('/sign-in');
      else setMsg({ ok: false, text: err instanceof Error ? err.message : 'Failed to load.' });
      setRows((r) => r ?? []);
    }
  }, [router]);

  useEffect(() => {
    void load();
  }, [load]);

  async function run(key: string, fn: () => Promise<unknown>, done: string) {
    setBusy(key);
    setMsg(null);
    try {
      await fn();
      setMsg({ ok: true, text: done });
      await load();
      return true;
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Save failed.' });
      return false;
    } finally {
      setBusy(null);
    }
  }

  const shown = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (rows ?? []).filter(
      (a) =>
        (!stateFilter || a.state === stateFilter) &&
        (!term ||
          a.name.toLowerCase().includes(term) ||
          (a.contactEmail ?? '').toLowerCase().includes(term) ||
          a.users.some((u) => u.email.toLowerCase().includes(term))),
    );
  }, [rows, q, stateFilter]);

  function startEdit(a: Agency) {
    setEditing(a.id);
    setDraft({ name: a.name, state: a.state ?? '', contactEmail: a.contactEmail ?? '' });
  }
  function startAdd() {
    setEditing('new');
    setDraft({ ...EMPTY, state: stateFilter });
  }
  function cancel() {
    setEditing(null);
    setDraft(EMPTY);
  }

  async function save() {
    // Name and state are required: each one missing is outlined in red (lib/validation.ts).
    if (!revealInvalid(document.querySelector('.fvt-edit'))) return;
    if (!draft.name.trim()) {
      markQuestion(document.querySelector('.fvt-edit td'), 'This field is required.');
      return;
    }
    const body = JSON.stringify({
      name: draft.name.trim(),
      state: draft.state,
      contactEmail: draft.contactEmail.trim() || null,
    });
    const ok =
      editing === 'new'
        ? await run(
            'save',
            () => apiFetch('/fcu/agencies', { method: 'POST', body }),
            `${draft.name.trim()} added.`,
          )
        : await run(
            'save',
            () => apiFetch(`/fcu/agencies/${editing}`, { method: 'PATCH', body }),
            `${draft.name.trim()} saved.`,
          );
    if (ok) cancel();
  }

  const editRow = (key: string) => (
    <tr key={key} className="fvt-edit">
      <td>
        <input
          aria-label="FCU vendor name"
          required
          value={draft.name}
          maxLength={200}
          placeholder="FCU vendor name"
          autoFocus
          onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
          onKeyDown={(e) => e.key === 'Enter' && void save()}
        />
      </td>
      <td>
        <select
          aria-label="State"
          required
          value={draft.state}
          onChange={(e) => setDraft((d) => ({ ...d, state: e.target.value }))}
        >
          <option value="">Choose…</option>
          {INDIAN_STATES.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>
      </td>
      <td>
        <input
          type="email"
          aria-label="Email"
          value={draft.contactEmail}
          placeholder="name@agency.com"
          onChange={(e) => setDraft((d) => ({ ...d, contactEmail: e.target.value }))}
          onKeyDown={(e) => e.key === 'Enter' && void save()}
        />
      </td>
      <td className="muted">—</td>
      <td className="muted">{key === 'new' ? 'New' : ''}</td>
      <td>
        <div className="fvt-actions">
          <button className="btn btn--sm" disabled={busy !== null} onClick={() => void save()}>
            {busy === 'save' ? 'Saving…' : 'Save'}
          </button>
          <button className="btn btn--sm btn--ghost" disabled={busy !== null} onClick={cancel}>
            Cancel
          </button>
        </div>
      </td>
    </tr>
  );

  const usersAgency = rows?.find((a) => a.id === usersOf) ?? null;

  return (
    <main className="wrap">
      <div className="topbar">
        <div>
          <h1>FCU vendors</h1>
          <p className="lead">
            {rows ? `${rows.length} vendors · ${rows.filter((a) => a.active).length} active` : '…'}
          </p>
        </div>
        <button className="btn" disabled={editing !== null} onClick={startAdd}>
          <Icon name="plus" size={16} /> Add FCU vendor
        </button>
      </div>

      {msg && (
        <div className={`rv-alert rv-alert--${msg.ok ? 'info' : 'warn'}`} role="status">
          <span>{msg.text}</span>
        </div>
      )}

      <div className="fvt-filters">
        <label className="fvt-search">
          <Icon name="search" size={16} />
          <input
            aria-label="Search FCU vendors"
            placeholder="Search name or email"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
        <select
          aria-label="Filter by state"
          value={stateFilter}
          onChange={(e) => setStateFilter(e.target.value)}
        >
          <option value="">All states</option>
          {INDIAN_STATES.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>
        <span className="muted">{shown.length} shown</span>
      </div>

      <section className="card fvt-card">
        <div className="scroll-area scroll-area--x">
          <table className="tbl fvt">
            <thead>
              <tr>
                <th>FCU vendor name</th>
                <th>State</th>
                <th>Email</th>
                <th>Users</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {editing === 'new' && editRow('new')}
              {shown.map((a) =>
                editing === a.id ? (
                  editRow(a.id)
                ) : (
                  <tr key={a.id} className={a.active ? '' : 'is-off'}>
                    <td className="fvt-name">{a.name}</td>
                    <td>{a.state ?? <span className="muted">—</span>}</td>
                    <td>{a.contactEmail ?? <span className="muted">—</span>}</td>
                    <td>
                      <button
                        type="button"
                        className="fvt-users"
                        onClick={() => setUsersOf(a.id)}
                        title="Manage users"
                      >
                        <Icon name="users" size={14} /> {a.users.length}
                      </button>
                    </td>
                    <td>
                      <span className={`pill ${a.active ? 'pill--ok' : 'pill--draft'}`}>
                        {a.active ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td>
                      <div className="fvt-actions">
                        <button
                          type="button"
                          className="btn btn--sm btn--ghost"
                          disabled={editing !== null || busy !== null}
                          onClick={() => startEdit(a)}
                        >
                          <Icon name="pencil" size={14} /> Edit
                        </button>
                        <button
                          type="button"
                          className="btn btn--sm btn--ghost"
                          disabled={editing !== null || busy !== null}
                          onClick={() =>
                            void run(
                              a.id,
                              () =>
                                apiFetch(`/fcu/agencies/${a.id}`, {
                                  method: 'PATCH',
                                  body: JSON.stringify({ active: !a.active }),
                                }),
                              a.active ? `${a.name} deactivated.` : `${a.name} activated.`,
                            )
                          }
                        >
                          {a.active ? 'Deactivate' : 'Activate'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ),
              )}
              {rows && shown.length === 0 && editing !== 'new' && (
                <tr>
                  <td colSpan={6} className="muted">
                    No FCU vendors match.
                  </td>
                </tr>
              )}
              {!rows && (
                <tr>
                  <td colSpan={6} className="muted">
                    Loading…
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {usersAgency && (
        <UsersDialog
          agency={usersAgency}
          busy={busy !== null}
          onClose={() => setUsersOf(null)}
          onAdd={(email) =>
            run(
              usersAgency.id + ':user',
              () =>
                apiFetch(`/fcu/agencies/${usersAgency.id}/users`, {
                  method: 'POST',
                  body: JSON.stringify({ email }),
                }),
              `${email} added to ${usersAgency.name}.`,
            )
          }
          onRemove={(u) =>
            run(
              u.id,
              () => apiFetch(`/fcu/agencies/${usersAgency.id}/users/${u.id}`, { method: 'DELETE' }),
              `${u.name} removed from ${usersAgency.name}.`,
            )
          }
        />
      )}
    </main>
  );
}

/** The people who sign in for one FCU vendor: add by email, or remove. */
function UsersDialog({
  agency,
  busy,
  onClose,
  onAdd,
  onRemove,
}: {
  agency: Agency;
  busy: boolean;
  onClose: () => void;
  onAdd: (email: string) => Promise<boolean>;
  onRemove: (u: Agency['users'][number]) => Promise<boolean>;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [email, setEmail] = useState('');
  useModalBehavior({ panelRef, initialFocusRef: inputRef, onClose, blocked: busy });

  return (
    <div
      className="vdm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        ref={panelRef}
        className="vdm__panel dlg fvt-dlg"
        role="dialog"
        aria-modal="true"
        aria-labelledby="fvt-users-title"
      >
        <div className="vdm__grab" aria-hidden="true" />
        <div className="dlg__body">
          <h2 id="fvt-users-title">Users</h2>
          <p className="dlg__text">{agency.name}</p>
          <ul className="fvt-userlist">
            {agency.users.map((u) => (
              <li key={u.id}>
                <span>
                  <strong>{u.name}</strong>
                  <small>{u.email}</small>
                </span>
                <button
                  type="button"
                  className="btn btn--sm btn--ghost"
                  disabled={busy}
                  onClick={() => void onRemove(u)}
                >
                  Remove
                </button>
              </li>
            ))}
            {agency.users.length === 0 && <li className="muted">No users yet.</li>}
          </ul>
          <form
            className="fvt-adduser"
            onSubmit={(e) => {
              e.preventDefault();
              void onAdd(email.trim()).then((ok) => ok && setEmail(''));
            }}
          >
            <input
              ref={inputRef}
              type="email"
              required
              aria-label="User email"
              placeholder="User email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <button className="btn" type="submit" disabled={busy}>
              Add user
            </button>
          </form>
        </div>
        <div className="dlg__foot">
          <button type="button" className="btn btn--ghost" onClick={onClose} disabled={busy}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
