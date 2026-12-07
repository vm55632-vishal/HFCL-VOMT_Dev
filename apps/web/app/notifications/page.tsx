'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiFetch, ApiError } from '../../lib/api';
import { Icon } from '../../components/icons';
import { timeAgo } from '../../components/TopHeader';

interface Note {
  id: string;
  message: string;
  link: string | null;
  read: boolean;
  createdAt: string;
}

/** Every notification for the signed-in user (the latest 50), newest first. */
export default function Notifications() {
  const router = useRouter();
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<Note[]>('/notifications')
      .then(setNotes)
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) router.replace('/sign-in');
        else setMsg(err instanceof Error ? err.message : 'Could not load notifications.');
        setNotes([]);
      });
  }, [router]);

  function markRead(n: Note) {
    if (n.read) return;
    setNotes((list) => list?.map((x) => (x.id === n.id ? { ...x, read: true } : x)) ?? null);
    void apiFetch(`/notifications/${n.id}/read`, { method: 'POST' }).catch(() => undefined);
  }

  const unread = (notes ?? []).filter((n) => !n.read).length;

  return (
    <main className="wrap">
      <div className="topbar">
        <div>
          <h1>Notifications</h1>
          <p className="lead">
            {notes ? `${unread} unread · ${notes.length} in total` : 'Loading…'}
          </p>
        </div>
      </div>
      {msg && <p className="error">{msg}</p>}
      <section className="card">
        <ul className="activity activity--page">
          {(notes ?? []).map((n) => (
            <li key={n.id} className={n.read ? '' : 'is-unread'}>
              {n.link ? (
                <Link href={n.link} className="activity__row" onClick={() => markRead(n)}>
                  <span className="activity__icon activity__icon--info">
                    <Icon name="bell" size={14} />
                  </span>
                  <span className="activity__text">{n.message}</span>
                  <span className="activity__time">{timeAgo(n.createdAt)}</span>
                </Link>
              ) : (
                <button type="button" className="activity__row" onClick={() => markRead(n)}>
                  <span className="activity__icon activity__icon--info">
                    <Icon name="bell" size={14} />
                  </span>
                  <span className="activity__text">{n.message}</span>
                  <span className="activity__time">{timeAgo(n.createdAt)}</span>
                </button>
              )}
            </li>
          ))}
          {notes && notes.length === 0 && <li className="muted">You&apos;re all caught up.</li>}
        </ul>
      </section>
    </main>
  );
}
