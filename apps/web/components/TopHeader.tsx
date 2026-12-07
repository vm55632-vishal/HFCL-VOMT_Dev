'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { apiFetch } from '../lib/api';
import { toggleNav } from '../lib/nav';
import { Icon } from './icons';
import EntitySwitcher from './EntitySwitcher';
import BrandLogo from './BrandLogo';

interface Note {
  id: string;
  message: string;
  link: string | null;
  read: boolean;
  createdAt: string;
}

/** "2h ago", "3d ago". */
export function timeAgo(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d}d ago`;
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

export default function TopHeader() {
  const pathname = usePathname() ?? '';
  const router = useRouter();
  const hidden =
    pathname === '/' || pathname.startsWith('/sign-in') || pathname.startsWith('/pending');
  const [q, setQ] = useState('');
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [open, setOpen] = useState(false);
  const bellRef = useRef<HTMLDivElement>(null);

  const loadNotes = useCallback(() => {
    apiFetch<Note[]>('/notifications')
      .then(setNotes)
      .catch(() => setNotes([]));
  }, []);
  useEffect(() => {
    if (!hidden) loadNotes();
  }, [hidden, pathname, loadNotes]);

  // Close the notifications list on an outside click or Escape.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!bellRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (hidden) return null;
  const unread = (notes ?? []).filter((n) => !n.read).length;

  function search(e: React.FormEvent) {
    e.preventDefault();
    const term = q.trim();
    router.push(term ? `/cases?search=${encodeURIComponent(term)}` : '/cases');
  }

  async function openNote(n: Note) {
    setOpen(false);
    if (!n.read) {
      setNotes((list) => list?.map((x) => (x.id === n.id ? { ...x, read: true } : x)) ?? null);
      void apiFetch(`/notifications/${n.id}/read`, { method: 'POST' }).catch(() => undefined);
    }
    if (n.link) router.push(n.link);
  }

  return (
    <header className="appheader">
      <button
        type="button"
        className="iconbtn appheader__menu"
        aria-label="Open menu"
        aria-controls="app-sidebar"
        onClick={toggleNav}
      >
        <Icon name="menu" size={22} />
      </button>
      <Link href="/dashboard" className="appheader__brand" aria-label="Home">
        <BrandLogo tone="light" size="sm" />
      </Link>

      <form className="appsearch" role="search" onSubmit={search}>
        <Icon name="search" size={18} />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search by Case ID, Vendor Name…"
          aria-label="Search cases by case ID or vendor name"
        />
      </form>

      <div className="appheader__actions">
        <div className="notif" ref={bellRef}>
          <button
            className="iconbtn"
            aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
            aria-expanded={open}
            type="button"
            onClick={() => {
              setOpen((v) => !v);
              if (!open) loadNotes();
            }}
          >
            <Icon name="bell" size={21} />
            {unread > 0 && <span className="iconbtn__count">{unread > 9 ? '9+' : unread}</span>}
          </button>
          {open && (
            <div className="notif__panel" role="dialog" aria-label="Notifications">
              <div className="notif__head">
                <strong>Notifications</strong>
                {unread > 0 && <span className="muted">{unread} unread</span>}
              </div>
              <ul className="notif__list">
                {(notes ?? []).slice(0, 8).map((n) => (
                  <li key={n.id}>
                    <button
                      type="button"
                      className={`notif__item${n.read ? '' : ' is-unread'}`}
                      onClick={() => void openNote(n)}
                    >
                      <span className="notif__dot" aria-hidden="true" />
                      <span className="notif__text">{n.message}</span>
                      <span className="notif__time">{timeAgo(n.createdAt)}</span>
                    </button>
                  </li>
                ))}
                {notes && notes.length === 0 && (
                  <li className="notif__empty">You&apos;re all caught up.</li>
                )}
                {!notes && <li className="notif__empty">Loading…</li>}
              </ul>
            </div>
          )}
        </div>
        <EntitySwitcher />
        <Link className="iconbtn" href="/console" aria-label="Your account">
          <Icon name="user" size={21} />
        </Link>
      </div>
    </header>
  );
}
