'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { DROPDOWN_LISTS, DROPDOWN_LIST_KEYS, type DropdownList } from '@vop/shared';
import { apiFetch, ApiError } from '../../../lib/api';

interface Option {
  id: string;
  listKey: string;
  value: string;
  sortOrder: number;
  active: boolean;
}

/**
 * The dropdown master: the options of the questionnaire's dropdowns (agency details). An option's
 * value is what cases store, so it is never renamed or deleted: retire it by deactivating it.
 */
export default function DropdownsAdmin() {
  const [rows, setRows] = useState<Option[]>([]);
  const [list, setList] = useState<DropdownList>(DROPDOWN_LIST_KEYS[0]!);
  const [value, setValue] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setRows(await apiFetch<Option[]>('/dropdowns/all'));
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : 'Failed to load.');
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const shown = rows.filter((r) => r.listKey === list);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    try {
      const last = shown.reduce((m, r) => Math.max(m, r.sortOrder), 0);
      await apiFetch('/dropdowns', {
        method: 'POST',
        body: JSON.stringify({ listKey: list, value: value.trim(), sortOrder: last + 10 }),
      });
      setMsg(`"${value.trim()}" added to ${DROPDOWN_LISTS[list]}.`);
      setValue('');
      await load();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Could not add the option.');
    }
  }

  async function patch(o: Option, body: Partial<Pick<Option, 'active' | 'sortOrder'>>) {
    setMsg(null);
    try {
      await apiFetch(`/dropdowns/${o.id}`, { method: 'PATCH', body: JSON.stringify(body) });
      await load();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Update failed.');
    }
  }

  /** Swap an option with its neighbour in the list. */
  async function move(i: number, dir: -1 | 1) {
    const a = shown[i];
    const b = shown[i + dir];
    if (!a || !b) return;
    // Give the two distinct positions first, in case they share a sort order.
    const lo = Math.min(a.sortOrder, b.sortOrder);
    const hi =
      lo === Math.max(a.sortOrder, b.sortOrder) ? lo + 1 : Math.max(a.sortOrder, b.sortOrder);
    await patch(a, { sortOrder: dir === -1 ? lo : hi });
    await patch(b, { sortOrder: dir === -1 ? hi : lo });
  }

  return (
    <main className="wrap">
      <p className="crumbs">
        <Link href="/admin">Admin</Link> · Dropdown master
      </p>
      <h1>Dropdown master</h1>
      {msg && (
        <p className="note" role="status">
          {msg}
        </p>
      )}

      <section className="card">
        <div className="card__head">
          <h2>{DROPDOWN_LISTS[list]}</h2>
          <label className="dd-pick">
            <span className="sr-only">List</span>
            <select value={list} onChange={(e) => setList(e.target.value as DropdownList)}>
              {DROPDOWN_LIST_KEYS.map((k) => (
                <option key={k} value={k}>
                  {DROPDOWN_LISTS[k]} ({rows.filter((r) => r.listKey === k).length})
                </option>
              ))}
            </select>
          </label>
        </div>

        <form onSubmit={add} className="dd-add">
          <label>
            <span className="sr-only">New option</span>
            <input
              required
              maxLength={60}
              placeholder="New option"
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          </label>
          <button className="btn" type="submit" disabled={!value.trim()}>
            Add option
          </button>
        </form>

        <div className="scroll-area">
          <table className="tbl">
            <thead>
              <tr>
                <th>Order</th>
                <th>Option</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 && (
                <tr>
                  <td colSpan={4} className="muted">
                    No options in this list yet.
                  </td>
                </tr>
              )}
              {shown.map((o, i) => (
                <tr key={o.id} style={{ opacity: o.active ? 1 : 0.5 }}>
                  <td>
                    <div className="req__actions">
                      <button
                        type="button"
                        className="btn btn--sm btn--ghost"
                        aria-label={`Move ${o.value} up`}
                        disabled={i === 0}
                        onClick={() => void move(i, -1)}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        className="btn btn--sm btn--ghost"
                        aria-label={`Move ${o.value} down`}
                        disabled={i === shown.length - 1}
                        onClick={() => void move(i, 1)}
                      >
                        ↓
                      </button>
                    </div>
                  </td>
                  <td>
                    <strong>{o.value}</strong>
                  </td>
                  <td>
                    <span className={`pill${o.active ? ' pill--ok' : ''}`}>
                      {o.active ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="btn btn--sm btn--ghost"
                      onClick={() => void patch(o, { active: !o.active })}
                    >
                      {o.active ? 'Deactivate' : 'Activate'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
