'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiFetch, ApiError } from '../../lib/api';
import { Icon } from '../../components/icons';

interface Me {
  name: string;
  permissions: string[];
}

interface Tile {
  href: string;
  title: string;
  text: string;
  icon: string;
  /** Shown only to someone holding this permission. */
  perm: string;
  /** Loads the number shown on the tile (fails quietly). */
  count?: () => Promise<{ value: number; label: string; alert?: boolean }>;
}

const len = (p: Promise<unknown[]>) => p.then((r) => r.length);

const SECTIONS: { title: string; tiles: Tile[] }[] = [
  {
    title: 'Cases',
    tiles: [
      {
        href: '/cases',
        title: 'All cases',
        text: 'Every vendor case in this company, at any stage, with its documents.',
        icon: 'folder',
        perm: 'vendor:read_all',
        count: () =>
          apiFetch<{ total: number; active: number }>('/stats/dashboard').then((s) => ({
            value: s.active,
            label: `open · ${s.total} total`,
          })),
      },
      {
        href: '/review-queue',
        title: 'Review queue',
        text: 'Cases flagged by the checks for a manual look.',
        icon: 'inbox',
        perm: 'vendor:read_all',
        count: () =>
          apiFetch<{ reviewRequired: number }>('/stats/dashboard').then((s) => ({
            value: s.reviewRequired,
            label: 'need a look',
            alert: s.reviewRequired > 0,
          })),
      },
    ],
  },
  {
    title: 'People & access',
    tiles: [
      {
        href: '/admin/access-requests',
        title: 'Access requests',
        text: 'Approve or decline people asking for access.',
        icon: 'userplus',
        perm: 'registration:approve',
        count: () =>
          len(apiFetch<unknown[]>('/registrations/pending')).then((n) => ({
            value: n,
            label: 'pending',
            alert: n > 0,
          })),
      },
      {
        href: '/admin/users',
        title: 'User management',
        text: 'Find people, change their status and roles, sign them out.',
        icon: 'users',
        perm: 'user:read',
        count: () =>
          apiFetch<{ total: number }>('/users?take=1').then((r) => ({
            value: r.total,
            label: 'users',
          })),
      },
      {
        href: '/admin/roles',
        title: 'Role management',
        text: 'Who holds which role, in each company.',
        icon: 'key',
        perm: 'role:read',
      },
    ],
  },
  {
    title: 'Setup',
    tiles: [
      {
        href: '/admin/companies',
        title: 'Companies',
        text: 'The group companies and their email domains.',
        icon: 'building',
        perm: 'settings:read',
        count: () =>
          len(apiFetch<unknown[]>('/entities/all')).then((n) => ({ value: n, label: 'companies' })),
      },
      {
        href: '/admin/categories',
        title: 'Vendor categories',
        text: 'Categories and sub-categories.',
        icon: 'tag',
        perm: 'settings:read',
        count: () =>
          len(apiFetch<unknown[]>('/categories?all=true')).then((n) => ({
            value: n,
            label: 'categories',
          })),
      },
      {
        href: '/admin/dropdowns',
        title: 'Dropdown master',
        text: 'Options of the questionnaire dropdowns, such as loan product and buckets.',
        icon: 'list',
        perm: 'settings:read',
        count: () =>
          len(apiFetch<unknown[]>('/dropdowns/all')).then((n) => ({
            value: n,
            label: 'options',
          })),
      },
      {
        href: '/admin/workflows',
        title: 'Workflows',
        text: 'Review stages, SLAs and published versions.',
        icon: 'flow',
        perm: 'workflow:manage',
        count: () =>
          len(apiFetch<unknown[]>('/workflows')).then((n) => ({ value: n, label: 'workflows' })),
      },
      {
        href: '/admin/branding',
        title: 'Branding',
        text: 'Logo, colours, sign-in page, fonts and emails for the client brand.',
        icon: 'palette',
        perm: 'branding:manage',
      },
      {
        href: '/admin/fcu-vendors',
        title: 'FCU vendors',
        text: 'Field-verification agencies by state, and their users.',
        icon: 'shield',
        perm: 'settings:read',
        count: () =>
          apiFetch<{ active: boolean }[]>('/fcu/agencies').then((r) => ({
            value: r.filter((a) => a.active).length,
            label: 'active',
          })),
      },
    ],
  },
  {
    title: 'Logs',
    tiles: [
      {
        href: '/audit',
        title: 'Audit trail',
        text: 'Every action on the platform: search, verify the chain, export.',
        icon: 'list',
        perm: 'audit_log:read',
        count: () =>
          apiFetch<{ total: number }>('/audit?take=1').then((r) => ({
            value: r.total,
            label: 'entries',
          })),
      },
    ],
  },
];

/** The product admin's home: every admin area in one place, with what needs attention. */
export default function AdminHome() {
  const router = useRouter();
  const [me, setMe] = useState<Me | null>(null);
  const [counts, setCounts] = useState<
    Record<string, { value: number; label: string; alert?: boolean } | null>
  >({});

  useEffect(() => {
    apiFetch<Me>('/auth/me')
      .then((m) => {
        setMe(m);
        for (const t of SECTIONS.flatMap((s) => s.tiles)) {
          if (!t.count || !m.permissions.includes(t.perm)) continue;
          t.count()
            .then((c) => setCounts((p) => ({ ...p, [t.href]: c })))
            .catch(() => setCounts((p) => ({ ...p, [t.href]: null })));
        }
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) router.push('/sign-in');
      });
  }, [router]);

  const can = (perm: string) => !!me?.permissions.includes(perm);
  const sections = SECTIONS.map((s) => ({
    ...s,
    tiles: s.tiles.filter((t) => can(t.perm)),
  })).filter((s) => s.tiles.length > 0);

  return (
    <main className="wrap">
      <div className="topbar">
        <div>
          <h1>Admin</h1>
          <p className="lead">Everything you manage, in one place.</p>
        </div>
      </div>

      {!me && <p className="muted">Loading…</p>}
      {me && sections.length === 0 && (
        <p className="note">You don&apos;t have access to any admin area.</p>
      )}

      {sections.map((s) => (
        <section key={s.title} className="adm-section">
          <h2 className="adm-section__title">{s.title}</h2>
          <div className="adm-grid">
            {s.tiles.map((t) => {
              const c = counts[t.href];
              return (
                <Link key={t.href} href={t.href} className="adm-tile">
                  <span className="adm-tile__icon" aria-hidden="true">
                    <Icon name={t.icon} size={20} />
                  </span>
                  <span className="adm-tile__body">
                    <strong>{t.title}</strong>
                    <span className="adm-tile__text">{t.text}</span>
                  </span>
                  {t.count && (
                    <span className={`adm-tile__count${c?.alert ? ' is-alert' : ''}`}>
                      {c === undefined ? (
                        <span className="adm-tile__dots" aria-label="Loading">
                          …
                        </span>
                      ) : c === null ? (
                        '—'
                      ) : (
                        <>
                          <b>{c.value}</b> {c.label}
                        </>
                      )}
                    </span>
                  )}
                  <span className="adm-tile__go" aria-hidden="true">
                    <Icon name="arrow" size={16} />
                  </span>
                </Link>
              );
            })}
          </div>
        </section>
      ))}
    </main>
  );
}
