'use client';

import Link from 'next/link';
import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { apiFetch, ApiError } from '../../lib/api';

interface Row {
  id: string;
  ref: string;
  vendorName: string;
  handoffOn: string | null;
}

const day = (iso: string | null) =>
  iso
    ? new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : '—';

/** The FCU vendor's to-do list: cases handed to their agency and not yet handed back. */
export default function FcuAgencyCases() {
  return (
    <Suspense fallback={<main className="wrap" />}>
      <AgencyList />
    </Suspense>
  );
}

function AgencyList() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  // Set when the vendor has just submitted a case and been sent back here.
  const done = useSearchParams().get('done');

  useEffect(() => {
    apiFetch<Row[]>('/fcu-agency/cases')
      .then(setRows)
      .catch((err) => {
        setRows([]);
        setMsg(err instanceof ApiError ? err.message : 'Could not load your cases.');
      });
  }, []);

  return (
    <main className="wrap">
      <div className="topbar">
        <div>
          <h1>FCU checks</h1>
          <p className="lead">{rows ? `${rows.length} waiting for you` : 'Loading…'}</p>
        </div>
      </div>
      {done && (
        <div className="rv-alert rv-alert--info" role="status">
          <span>{done} submitted to FCU.</span>
        </div>
      )}
      {msg && <p className="note">{msg}</p>}

      <section className="card">
        <table className="tbl">
          <thead>
            <tr>
              <th>Case</th>
              <th>Vendor</th>
              <th>Handed off</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows?.map((r) => (
              <tr key={r.id}>
                <td>
                  <Link href={`/fcu-agency/${r.id}`}>
                    <code>{r.ref}</code>
                  </Link>
                </td>
                <td>{r.vendorName}</td>
                <td className="muted">{day(r.handoffOn)}</td>
                <td style={{ textAlign: 'right' }}>
                  <Link className="btn btn--sm" href={`/fcu-agency/${r.id}`}>
                    Start
                  </Link>
                </td>
              </tr>
            ))}
            {rows?.length === 0 && (
              <tr>
                <td colSpan={4} className="muted">
                  Nothing waiting for you right now.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>
    </main>
  );
}
