'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { apiFetch, ApiError } from '../lib/api';
import { getSupabase } from '../lib/supabase';
import { Icon } from './icons';
import BrandLogo from './BrandLogo';
import { useBranding } from './BrandingProvider';
import { closeNav } from '../lib/nav';

interface Me {
  name: string;
  email: string;
  roles: string[];
  permissions: string[];
}

interface Item {
  href: string;
  label: string;
  icon: ReactNode;
  perm?: string;
}

const MAIN: Item[] = [
  { href: '/dashboard', label: 'Dashboard', icon: <Icon name="grid" /> },
  { href: '/cases/new', label: 'New Request', icon: <Icon name="plus" />, perm: 'vendor:create' },
  { href: '/cases', label: 'My Cases', icon: <Icon name="folder" /> },
  {
    href: '/review-queue',
    label: 'Review Queue',
    icon: <Icon name="inbox" />,
    perm: 'vendor:read_all',
  },
  { href: '/audit', label: 'Audit Trail', icon: <Icon name="list" />, perm: 'audit_log:read' },
];

const ADMIN: Item[] = [
  { href: '/admin', label: 'Admin Home', icon: <Icon name="grid" /> },
  { href: '/admin/access-requests', label: 'Access Requests', icon: <Icon name="userplus" /> },
  { href: '/admin/users', label: 'Users', icon: <Icon name="users" /> },
  { href: '/admin/roles', label: 'Roles', icon: <Icon name="key" /> },
  { href: '/admin/companies', label: 'Companies', icon: <Icon name="building" /> },
  { href: '/admin/categories', label: 'Vendor Categories', icon: <Icon name="tag" /> },
  { href: '/admin/workflows', label: 'Workflows', icon: <Icon name="flow" /> },
  { href: '/admin/fcu-vendors', label: 'FCU Vendors', icon: <Icon name="shield" /> },
  {
    href: '/admin/branding',
    label: 'Branding',
    icon: <Icon name="palette" />,
    perm: 'branding:manage',
  },
];

const ADMIN_PERM = 'user:read';

// Review-stage queues, each shown to the role that owns it.
const STAGE_QUEUES: { role: string; label: string }[] = [
  { role: 'evaluation', label: 'Evaluation Card' },
  { role: 'scm', label: 'SCM Approval' },
  { role: 'rcm', label: 'RCM Approval' },
  { role: 'ey', label: 'EY DD Queue' },
  { role: 'ncm', label: 'NCM Approval' },
  { role: 'infosec', label: 'InfoSec Queue' },
  { role: 'fcu', label: 'FCU Queue' },
  { role: 'operation', label: 'Operation Queue' },
  { role: 'legal', label: 'Legal Queue' },
  { role: 'sap', label: 'SAP Confirmation' },
];

export default function Sidebar() {
  const pathname = usePathname() ?? '';
  const router = useRouter();
  const { brand } = useBranding();
  const [me, setMe] = useState<Me | null>(null);
  const [adminOpen, setAdminOpen] = useState(true);

  const hidden =
    pathname === '/' || pathname.startsWith('/sign-in') || pathname.startsWith('/pending');

  const load = useCallback(async () => {
    try {
      setMe(await apiFetch<Me>('/auth/me'));
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) setMe(null);
    }
  }, []);

  // The sidebar stays mounted between pages (root layout): reload the profile on each signed-in
  // page (apiFetch caches /auth/me briefly) and close the phone drawer after navigating.
  useEffect(() => {
    if (!hidden) void load();
    closeNav();
  }, [hidden, pathname, load]);

  // Escape closes the phone drawer.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && closeNav();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  // Sign-in / sign-out underneath us: refresh or clear, so another user never sees stale data.
  useEffect(() => {
    const supabase = getSupabase();
    if (!supabase) return;
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') setMe(null);
      else if (event === 'SIGNED_IN') void load();
    });
    return () => data.subscription.unsubscribe();
  }, [load]);

  async function logout() {
    await getSupabase()
      ?.auth.signOut()
      .catch(() => undefined);
    await apiFetch('/auth/logout', { method: 'POST' }).catch(() => undefined);
    setMe(null);
    router.push('/sign-in');
  }

  if (hidden) return null;

  const can = (perm?: string) => !perm || (me?.permissions?.includes(perm) ?? false);
  const isAdmin = me?.permissions?.includes(ADMIN_PERM) ?? false;
  const myRoles = me?.roles ?? [];
  const myQueues = STAGE_QUEUES.filter((q) => myRoles.includes(q.role));
  // An FCU vendor (agency) user sees only their FCU checks.
  const agencyOnly = myRoles.length > 0 && myRoles.every((r) => r === 'fcu_vendor');
  // Highlight the single best match (longest href that prefixes the path), so "/cases/new"
  // lights up "New Request" only.
  const allHrefs = [...MAIN, ...ADMIN].map((i) => i.href);
  const matches = (href: string) => pathname === href || pathname.startsWith(href + '/');
  const bestMatch = allHrefs.filter(matches).sort((a, b) => b.length - a.length)[0];
  const active = (href: string) => href === bestMatch;
  const support = brand.supportUrl
    ? brand.supportUrl.includes('@') && !brand.supportUrl.startsWith('http')
      ? `mailto:${brand.supportUrl}`
      : brand.supportUrl
    : null;

  const link = (i: Item, isActive: boolean) => (
    <Link
      key={i.href}
      href={i.href}
      className={`sidebar__link${isActive ? ' is-active' : ''}`}
      aria-current={isActive ? 'page' : undefined}
    >
      <span className="sidebar__icon">{i.icon}</span>
      <span className="sidebar__label">{i.label}</span>
    </Link>
  );

  return (
    <>
      <aside id="app-sidebar" className="sidebar" aria-label="Primary navigation">
        <div className="sidebar__top">
          <Link href="/dashboard" className="sidebar__brand" aria-label={`${brand.appName} home`}>
            <BrandLogo tone="dark" size="md" />
          </Link>
          <button
            type="button"
            className="sidebar__close"
            aria-label="Close menu"
            onClick={closeNav}
          >
            <Icon name="close" size={20} />
          </button>
        </div>

        <nav className="sidebar__nav">
          <div className="sidebar__group">
            {agencyOnly &&
              link(
                { href: '/fcu-agency', label: 'FCU Checks', icon: <Icon name="shield" /> },
                pathname.startsWith('/fcu-agency'),
              )}
            {MAIN.filter((i) => !agencyOnly && can(i.perm)).map((i) => link(i, active(i.href)))}
            {myQueues.map((q) =>
              link(
                { href: `/stages/${q.role}`, label: q.label, icon: <Icon name="inbox" /> },
                pathname.startsWith(`/stages/${q.role}`),
              ),
            )}
          </div>

          {isAdmin && (
            <div className="sidebar__group">
              <button
                type="button"
                className="sidebar__heading"
                onClick={() => setAdminOpen((v) => !v)}
                aria-expanded={adminOpen}
              >
                Administration
                <span className={`sidebar__caret${adminOpen ? ' open' : ''}`}>
                  <Icon name="chevron" size={14} />
                </span>
              </button>
              {adminOpen && ADMIN.filter((i) => can(i.perm)).map((i) => link(i, active(i.href)))}
            </div>
          )}

          {support && (
            <div className="sidebar__group">
              <a
                className="sidebar__link"
                href={support}
                target={support.startsWith('http') ? '_blank' : undefined}
                rel="noopener noreferrer"
              >
                <span className="sidebar__icon">
                  <Icon name="help" />
                </span>
                <span className="sidebar__label">Help &amp; Support</span>
              </a>
            </div>
          )}
        </nav>

        {/* Decorative swoosh above the user card: glossy ribbons in the brand's sidebar colours. */}
        <svg
          className="sidebar__wave"
          viewBox="0 0 240 170"
          preserveAspectRatio="none"
          aria-hidden="true"
          focusable="false"
        >
          <defs>
            <linearGradient id="swDeep" x1="0" y1="1" x2="1" y2="0">
              <stop
                offset="0"
                style={{ stopColor: 'var(--brand-sidebar-deep)', stopOpacity: 0.9 }}
              />
              <stop
                offset="1"
                style={{ stopColor: 'var(--brand-sidebar-active)', stopOpacity: 0.35 }}
              />
            </linearGradient>
            <linearGradient id="swMain" x1="0" y1="1" x2="1" y2="0">
              <stop
                offset="0"
                style={{ stopColor: 'var(--brand-sidebar-active)', stopOpacity: 0.05 }}
              />
              <stop
                offset="0.55"
                style={{ stopColor: 'var(--brand-sidebar-active)', stopOpacity: 0.55 }}
              />
              <stop
                offset="1"
                style={{ stopColor: 'var(--brand-sidebar-active)', stopOpacity: 0.95 }}
              />
            </linearGradient>
            <linearGradient id="swShine" x1="0" y1="1" x2="1" y2="0">
              <stop offset="0" style={{ stopColor: '#ffffff', stopOpacity: 0 }} />
              <stop
                offset="0.6"
                style={{ stopColor: 'var(--brand-sidebar-active)', stopOpacity: 0.75 }}
              />
              <stop offset="1" style={{ stopColor: '#ffffff', stopOpacity: 0.55 }} />
            </linearGradient>
            <filter id="swGlow" x="-10%" y="-30%" width="120%" height="160%">
              <feGaussianBlur stdDeviation="4" />
            </filter>
          </defs>
          {/* soft glow behind the ribbons */}
          <path
            d="M0 150 C70 140 140 100 190 50 C210 30 226 18 240 12 L240 60 C200 90 150 130 90 152 C55 164 25 168 0 170 Z"
            style={{ fill: 'var(--brand-sidebar-active)', opacity: 0.22 }}
            filter="url(#swGlow)"
          />
          {/* deep ribbon, lowest */}
          <path
            d="M0 170 C70 168 140 140 190 98 C210 82 226 72 240 66 L240 170 Z"
            style={{ fill: 'url(#swDeep)' }}
          />
          {/* main ribbon */}
          <path
            d="M0 158 C72 150 138 112 186 62 C206 42 224 28 240 20 L240 70 C214 84 186 106 150 130 C104 158 52 168 0 170 Z"
            style={{ fill: 'url(#swMain)' }}
          />
          {/* bright upper edge */}
          <path
            d="M0 140 C76 136 136 104 182 54 C202 32 222 16 240 8 L240 24 C222 32 204 46 186 64 C138 114 74 146 0 152 Z"
            style={{ fill: 'url(#swShine)' }}
          />
          {/* thin highlight line along the crest */}
          <path
            d="M0 146 C76 141 136 108 183 59 C203 37 222 22 240 14"
            style={{ stroke: '#ffffff', strokeOpacity: 0.35, strokeWidth: 1.2, fill: 'none' }}
            vectorEffect="non-scaling-stroke"
          />
        </svg>

        <div className="sidebar__foot">
          {me && (
            <Link href="/console" className="sidebar__user">
              <span className="sidebar__avatar" aria-hidden="true">
                {initials(me.name)}
              </span>
              <span className="sidebar__who">
                <span className="sidebar__username">{me.name}</span>
                <span className="sidebar__role">{prettyRole(me.roles[0])}</span>
              </span>
            </Link>
          )}
          <button className="sidebar__signout" onClick={() => void logout()}>
            <span className="sidebar__icon">
              <Icon name="logout" />
            </span>
            Sign Out
          </button>
        </div>
      </aside>
      <button
        type="button"
        className="sidebar__scrim"
        aria-label="Close menu"
        tabIndex={-1}
        onClick={closeNav}
      />
    </>
  );
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  return (
    (parts[0]?.[0] ?? '') + (parts.length > 1 ? (parts.at(-1)?.[0] ?? '') : '')
  ).toUpperCase();
}

function prettyRole(role?: string): string {
  if (role === 'scm') return 'SCM Approver';
  if (role === 'rcm') return 'RCM Approver';
  if (role === 'ey') return 'EY DD Reviewer';
  if (role === 'ncm') return 'NCM Approver';
  if (!role) return 'Member';
  return role
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}
