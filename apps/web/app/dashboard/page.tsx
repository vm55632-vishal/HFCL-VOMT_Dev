'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { CONSTITUTION_LABELS, STAGE_LABELS, isConstitution } from '@vop/shared';
import { apiFetch, apiFetchSwr, ApiError } from '../../lib/api';
import { brandAssetUrl, greeting } from '../../lib/branding';
import { SkeletonCards, SkeletonRows } from '../../components/Skeleton';
import { Icon } from '../../components/icons';
import { useBranding } from '../../components/BrandingProvider';
import { timeAgo } from '../../components/TopHeader';

/** The dashboard's period filter: how far back to count cases (by the date they were raised). */
const PERIODS = [
  { key: 'all', label: 'All time', days: 0 },
  { key: '7d', label: 'Last 7 days', days: 7 },
  { key: '30d', label: 'Last 30 days', days: 30 },
  { key: '90d', label: 'Last 3 months', days: 90 },
  { key: '180d', label: 'Last 6 months', days: 180 },
  { key: '365d', label: 'Last 12 months', days: 365 },
] as const;
type PeriodKey = (typeof PERIODS)[number]['key'];

/** `?from=YYYY-MM-DD` for a period, or '' for all time. */
function fromQuery(key: PeriodKey): string {
  const days = PERIODS.find((p) => p.key === key)?.days ?? 0;
  if (!days) return '';
  const d = new Date();
  d.setDate(d.getDate() - days);
  const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return `from=${iso}`;
}

interface Week {
  weekStart: string;
  total: number;
  active: number;
  approved: number;
  rejected: number;
}
interface Stats {
  scope: string;
  total: number;
  active: number;
  overdue: number;
  reviewRequired: number;
  byStage: { stage: string; count: number }[];
  byTier: { tier: string; count: number }[];
  pipeline?: { stage: string; count: number }[];
  weekly?: Week[];
}
interface Me {
  name: string;
  status?: string;
  roles: string[];
  permissions?: string[];
}
interface CaseRow {
  id: string;
  ref: string;
  legalName: string;
  tradeName?: string;
  constitution?: string | null;
  categoryKey: string;
  subCategoryName?: string | null;
  stage: string;
  tier: string;
  onHold: boolean;
  infosecRequired: boolean;
  dueAt: string | null;
  createdAt: string;
  canManage?: boolean;
}
interface Note {
  id: string;
  type: string;
  message: string;
  link: string | null;
  read: boolean;
  createdAt: string;
}

// Standard pipeline order → a progress percentage for the bar.
const STAGE_PROGRESS: Record<string, number> = {
  draft: 10,
  evaluation: 20,
  scm: 27,
  rcm: 34,
  review: 45,
  ey: 60,
  ncm: 70,
  legal: 80,
  infosec: 30,
  operation: 88,
  sap: 94,
  approved: 100,
  rejected: 100,
  cancelled: 0,
};

// Review roles that get a queue-scoped ("assigned to me for action") dashboard.
const STAGE_ROLES = [
  'evaluation',
  'scm',
  'rcm',
  'ey',
  'ncm',
  'infosec',
  'fcu',
  'operation',
  'legal',
  'sap',
];
const ROLE_LABEL: Record<string, string> = {
  evaluation: 'Evaluation Card',
  scm: 'SCM',
  rcm: 'RCM',
  ey: 'EY DD',
  ncm: 'NCM',
  infosec: 'InfoSec',
  fcu: 'FCU',
  operation: 'Operation',
  legal: 'Legal',
  sap: 'SAP confirmation',
};
const PIPELINE_LABEL: Record<string, string> = {
  evaluation: 'Evaluation Card',
  scm: 'SCM approval',
  rcm: 'RCM approval',
  ey: 'EY DD',
  ncm: 'NCM approval',
  fcu: 'FCU',
  infosec: 'InfoSec',
  legal: 'Legal',
  operation: 'Operations',
  sap: 'SAP confirmation',
};

type StatusKind = 'approved' | 'rejected' | 'cancelled' | 'action' | 'progress' | 'draft';
function statusOf(c: CaseRow): { kind: StatusKind; label: string } {
  if (c.stage === 'approved') return { kind: 'approved', label: 'Approved' };
  if (c.stage === 'rejected') return { kind: 'rejected', label: 'Rejected' };
  if (c.stage === 'cancelled') return { kind: 'cancelled', label: 'Cancelled' };
  if (c.stage === 'draft') return { kind: 'draft', label: 'Draft' };
  if (c.onHold) return { kind: 'action', label: 'On hold' };
  return { kind: 'progress', label: 'In Progress' };
}
const STATUS_PILL: Record<StatusKind, string> = {
  approved: 'pill--ok',
  rejected: 'pill--danger',
  cancelled: 'pill--draft',
  draft: 'pill--draft',
  action: 'pill--warn',
  progress: 'pill--info',
};
type StatusFilter = 'all' | 'progress' | 'approved' | 'rejected' | 'draft';

const fmtDate = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
    : '—';

/** Newest first. */
const sortRecent = (cases: CaseRow[]) =>
  [...cases].sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));

// Which dashboard this person got last time: a reviewer role, or "none". Knowing it lets us ask for
// the data in the same moment as "who am I" instead of one request after the other.
const HINT_KEY = 'vop.dashboard-role';
const readHint = (): string | null => {
  try {
    return sessionStorage.getItem(HINT_KEY);
  } catch {
    return null;
  }
};
const saveHint = (role: string | null) => {
  try {
    sessionStorage.setItem(HINT_KEY, role ?? 'none');
  } catch {
    /* private mode: just no head start */
  }
};

/** Change over the last 4 weeks against the 4 before, as a whole percentage. */
function trend(series: number[]): number {
  const last = series.slice(-4).reduce((a, b) => a + b, 0);
  const prev = series.slice(-8, -4).reduce((a, b) => a + b, 0);
  if (prev === 0) return last > 0 ? 100 : 0;
  return Math.round(((last - prev) / prev) * 100);
}

export default function Dashboard() {
  const router = useRouter();
  const { brand } = useBranding();
  const bannerImage = brandAssetUrl(brand, 'bannerImage');
  const [s, setS] = useState<Stats | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [rows, setRows] = useState<CaseRow[] | null>(null);
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [queueRole, setQueueRole] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [period, setPeriod] = useState<PeriodKey>('all');
  const firstPeriod = useRef(true);

  const load = useCallback(async () => {
    try {
      // The landing page after sign-in: it also has to cope with a visitor who isn't signed in
      // (back to sign-in) or whose access is still awaiting approval.
      const hint = readHint();
      const guess = hint && hint !== 'none' ? hint : null;
      const early = hint
        ? {
            role: guess,
            stats: guess
              ? null
              : apiFetchSwr<Stats>('/stats/dashboard', (c) => setS(c)).then(
                  (v) => ({ ok: true as const, v }),
                  (e: unknown) => ({ ok: false as const, e }),
                ),
            cases: apiFetchSwr<CaseRow[]>(guess ? `/cases?queue=${guess}` : '/cases', (c) =>
              setRows(sortRecent(c)),
            ).catch(() => [] as CaseRow[]),
          }
        : null;
      void apiFetch<Note[]>('/notifications')
        .then(setNotes)
        .catch(() => setNotes([]));
      const meResult = await apiFetch<Me>('/auth/me').then(
        (m) => ({ me: m, status: 200 }),
        (err) => ({ me: null, status: err instanceof ApiError ? err.status : 0 }),
      );
      if (meResult.status === 401) {
        router.replace('/sign-in');
        return;
      }
      const meRes = meResult.me;
      if (meRes?.status === 'PENDING_APPROVAL') {
        router.replace('/pending');
        return;
      }
      // An FCU vendor (agency) user works only from their own list of handed-off cases.
      if (meRes?.roles.includes('fcu_vendor') && meRes.roles.length === 1) {
        router.replace('/fcu-agency');
        return;
      }
      setMe(meRes);
      const role = meRes?.roles.find((r) => STAGE_ROLES.includes(r)) ?? null;
      saveHint(role);
      setQueueRole(role);

      if (role) {
        const cases =
          early && early.role === role
            ? await early.cases
            : await apiFetch<CaseRow[]>(`/cases?queue=${role}`).catch(() => [] as CaseRow[]);
        setRows(sortRecent(cases));
        setS(null);
      } else {
        let stats: Stats;
        let cases: CaseRow[];
        if (early && early.role === null && early.stats) {
          const first = await early.stats;
          if (!first.ok) throw first.e;
          stats = first.v;
          cases = await early.cases;
        } else {
          [stats, cases] = await Promise.all([
            apiFetchSwr<Stats>('/stats/dashboard', (c) => setS(c)),
            apiFetchSwr<CaseRow[]>('/cases', (c) => setRows(sortRecent(c))).catch(
              () => [] as CaseRow[],
            ),
          ]);
        }
        setS(stats);
        setRows(sortRecent(cases));
      }
    } catch (err) {
      setMsg(err instanceof ApiError ? err.message : 'Failed to load.');
    }
  }, [router]);
  useEffect(() => {
    void load();
  }, [load]);

  // The period filter: reload the figures and the cases for the chosen period.
  useEffect(() => {
    if (firstPeriod.current) {
      firstPeriod.current = false;
      return;
    }
    const qs = fromQuery(period);
    setS(null);
    setRows(null);
    void Promise.all([
      apiFetch<Stats>(`/stats/dashboard${qs ? `?${qs}` : ''}`),
      apiFetch<CaseRow[]>(`/cases${qs ? `?${qs}` : ''}`).catch(() => [] as CaseRow[]),
    ])
      .then(([st, cs]) => {
        setS(st);
        setRows(sortRecent(cs));
      })
      .catch((err) => setMsg(err instanceof ApiError ? err.message : 'Failed to load.'));
  }, [period]);

  const approved = s?.byStage.find((x) => x.stage === 'approved')?.count ?? 0;
  const rejected = s?.byStage.find((x) => x.stage === 'rejected')?.count ?? 0;
  const firstName = me?.name?.split(' ')[0] ?? '';
  const isReviewer = !!queueRole;
  const q = rows ?? [];
  const byTier = (t: string) => q.filter((c) => c.tier === t).length;
  const canCreate = me?.permissions?.includes('vendor:create') ?? false;
  const weeks = s?.weekly ?? [];
  const series = (k: keyof Omit<Week, 'weekStart'>) => weeks.map((w) => w[k]);

  return (
    <main className="wrap dash">
      <section className="dhero" aria-label="Welcome">
        <div className="dhero__text">
          <span className="dhero__flick" aria-hidden="true" />
          <h1>
            {greeting()}
            {firstName ? `, ${firstName}` : ''}!
          </h1>
          <p>
            {isReviewer
              ? `Cases assigned to you for ${ROLE_LABEL[queueRole!] ?? queueRole} review.`
              : brand.welcomeMessage}
          </p>
          {isReviewer ? (
            <Link href={`/stages/${queueRole}`} className="btn dhero__cta">
              Open my queue <Icon name="arrow" size={16} />
            </Link>
          ) : (
            canCreate && (
              <Link href="/cases/new" className="btn dhero__cta">
                Create New Request <Icon name="arrow" size={16} />
              </Link>
            )
          )}
        </div>
        {bannerImage ? (
          // eslint-disable-next-line @next/next/no-img-element -- a runtime upload from the API
          <img className="dhero__photo" src={bannerImage} alt="" />
        ) : (
          <BannerArt logoUrl={brandAssetUrl(brand, 'logo')} company={brand.companyName} />
        )}
        {brand.bannerTagline && (
          <p className="dhero__tagline">
            {brand.bannerTagline}
            <span className="dhero__swoosh" aria-hidden="true" />
          </p>
        )}
      </section>

      {msg && <p className="error">{msg}</p>}

      {isReviewer ? (
        rows === null ? (
          <SkeletonCards count={4} />
        ) : (
          <div className="kpis2">
            <Kpi icon="inbox" tone="warn" n={q.length} label="Awaiting my action" />
            <Kpi icon="alert" tone="danger" n={byTier('critical')} label="Critical risk" />
            <Kpi icon="layers" tone="info" n={byTier('high')} label="High risk" />
            <Kpi icon="check" tone="ok" n={byTier('low') + byTier('medium')} label="Standard" />
          </div>
        )
      ) : !s ? (
        <SkeletonCards count={4} />
      ) : (
        <div className="kpis2">
          <Kpi
            icon="layers"
            tone="ok"
            n={s.total}
            label="Total Requests"
            series={series('total')}
          />
          <Kpi
            icon="clock"
            tone="warn"
            n={s.active}
            label="In Progress"
            series={series('active')}
          />
          <Kpi icon="check" tone="ok" n={approved} label="Approved" series={series('approved')} />
          <Kpi
            icon="x"
            tone="danger"
            n={rejected}
            label="Rejected"
            series={series('rejected')}
            downIsGood
          />
        </div>
      )}

      {!isReviewer && s && (
        <div className="dash__grid">
          <WorkflowDonut
            active={s.active}
            approved={approved}
            rejected={rejected}
            period={period}
            onPeriod={setPeriod}
          />
          <StageDistribution pipeline={s.pipeline ?? []} />
          <RecentActivity notes={notes} />
        </div>
      )}
      {isReviewer && (
        <div className="dash__grid dash__grid--one">
          <RecentActivity notes={notes} />
        </div>
      )}

      <VendorRequests
        rows={rows}
        isReviewer={isReviewer}
        queueRole={queueRole}
        canCreate={canCreate}
        emptyText={
          isReviewer
            ? 'Nothing is awaiting your review right now.'
            : period === 'all'
              ? 'No cases yet.'
              : 'No cases raised in this period.'
        }
      />
    </main>
  );
}

// ------------------------------------------------------------------ pieces

function Kpi({
  icon,
  tone,
  n,
  label,
  series,
  downIsGood = false,
}: {
  icon: string;
  tone: 'info' | 'ok' | 'warn' | 'danger';
  n: number;
  label: string;
  series?: number[];
  downIsGood?: boolean;
}) {
  const pct = series && series.length ? trend(series) : null;
  const up = pct !== null && pct >= 0;
  const good = pct === null ? true : downIsGood ? !up || pct === 0 : up;
  return (
    <div className={`kpi2 kpi2--${tone}`}>
      <span className="kpi2__icon" aria-hidden="true">
        <Icon name={icon} size={22} />
      </span>
      <div className="kpi2__body">
        <span className="kpi2__n">{n}</span>
        <span className="kpi2__l">{label}</span>
      </div>
      {pct !== null && (
        <span
          className={`kpi2__trend ${good ? 'is-good' : 'is-bad'}`}
          title="Last 4 weeks against the 4 weeks before"
        >
          <Icon name={up ? 'trendUp' : 'trendDown'} size={14} />
          {Math.abs(pct)}%
        </span>
      )}
      {series && series.length > 1 && <Sparkline values={series} />}
    </div>
  );
}

/** A small smoothed line with a soft fill, scaled to its own values. */
function Sparkline({ values }: { values: number[] }) {
  const w = 120;
  const h = 34;
  const max = Math.max(1, ...values);
  const pts = values.map((v, i) => [(i / (values.length - 1)) * w, h - 3 - (v / max) * (h - 8)]);
  let d = `M${pts[0]![0]},${pts[0]![1]}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1]!;
    const [x1, y1] = pts[i]!;
    const cx = (x0 + x1) / 2;
    d += ` C${cx},${y0} ${cx},${y1} ${x1},${y1}`;
  }
  return (
    <svg
      className="kpi2__spark"
      viewBox={`0 0 ${w} ${h}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path d={`${d} L${w},${h} L0,${h} Z`} className="kpi2__sparkfill" />
      <path d={d} className="kpi2__sparkline" />
    </svg>
  );
}

function WorkflowDonut({
  active,
  approved,
  rejected,
  period,
  onPeriod,
}: {
  active: number;
  approved: number;
  rejected: number;
  /** The dashboard's period filter (it applies to the whole dashboard). */
  period: PeriodKey;
  onPeriod: (p: PeriodKey) => void;
}) {
  const total = active + approved + rejected;
  const parts = [
    { key: 'progress', label: 'In Progress', n: active },
    { key: 'approved', label: 'Approved', n: approved },
    { key: 'rejected', label: 'Rejected', n: rejected },
  ];
  const r = 15.9155; // circumference 100
  let offset = 25; // start at 12 o'clock
  return (
    <section className="card dcard">
      <div className="dcard__head">
        <h2>
          <Icon name="chart" size={18} /> Workflow Analytics
        </h2>
        <label className="dash-period" title="Applies to the whole dashboard">
          <span className="sr-only">Show cases raised in</span>
          <select
            aria-label="Show cases raised in"
            value={period}
            onChange={(e) => onPeriod(e.target.value as PeriodKey)}
          >
            {PERIODS.map((p) => (
              <option key={p.key} value={p.key}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="donutwrap">
        <div className="donut">
          <svg viewBox="0 0 42 42" className="donut__svg" role="img" aria-label="Cases by status">
            <circle cx="21" cy="21" r={r} className="donut__track" />
            {total > 0 &&
              parts.map((p) => {
                const pct = (p.n / total) * 100;
                const el = (
                  <circle
                    key={p.key}
                    cx="21"
                    cy="21"
                    r={r}
                    className={`donut__seg donut__seg--${p.key}`}
                    strokeDasharray={`${pct} ${100 - pct}`}
                    strokeDashoffset={offset}
                  />
                );
                offset -= pct;
                return el;
              })}
          </svg>
          <div className="donut__center">
            <strong>{total}</strong>
            <span>Total Cases</span>
          </div>
        </div>
        <ul className="legend">
          {parts.map((p) => (
            <li key={p.key}>
              <span className={`legend__dot legend__dot--${p.key}`} />
              <span className="legend__label">{p.label}</span>
              <strong>{total ? Math.round((p.n / total) * 100) : 0}%</strong>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function StageDistribution({ pipeline }: { pipeline: { stage: string; count: number }[] }) {
  const open = pipeline.reduce((a, p) => a + p.count, 0);
  const shown = pipeline.filter(
    (p) => p.count > 0 || ['fcu', 'infosec', 'legal', 'operation', 'sap'].includes(p.stage),
  );
  return (
    <section className="card dcard">
      <div className="dcard__head">
        <h2>
          <Icon name="layers" size={18} /> Approval Stage Distribution
        </h2>
      </div>
      <p className="dcard__sub">Where open cases are waiting now</p>
      <ul className="stagebars">
        {shown.map((p) => {
          const pct = open ? Math.round((p.count / open) * 100) : 0;
          return (
            <li key={p.stage}>
              <span className="stagebars__label">{PIPELINE_LABEL[p.stage] ?? p.stage}</span>
              <span className="stagebars__track">
                <span className="stagebars__fill" style={{ width: `${pct}%` }} />
              </span>
              <span className="stagebars__val" title={`${p.count} case(s) waiting`}>
                {pct}%
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function RecentActivity({ notes }: { notes: Note[] | null }) {
  const icon = (n: Note) =>
    /approv|signed|confirm/i.test(n.type)
      ? { name: 'check', tone: 'ok' }
      : /reject|fail|declin/i.test(n.type)
        ? { name: 'x', tone: 'danger' }
        : /submit|new|created/i.test(n.type)
          ? { name: 'plus', tone: 'info' }
          : /agreement|document|upload/i.test(n.type)
            ? { name: 'doc', tone: 'violet' }
            : { name: 'clock', tone: 'warn' };
  return (
    <section className="card dcard">
      <div className="dcard__head">
        <h2>
          <Icon name="activity" size={18} /> Recent Activity
        </h2>
        <Link href="/notifications" className="link-more">
          View All <Icon name="arrow" size={14} />
        </Link>
      </div>
      {notes === null ? (
        <SkeletonRows count={4} />
      ) : notes.length === 0 ? (
        <p className="muted dcard__empty">No activity yet.</p>
      ) : (
        <ul className="activity">
          {notes.slice(0, 5).map((n) => {
            const i = icon(n);
            const body = (
              <>
                <span className={`activity__icon activity__icon--${i.tone}`}>
                  <Icon name={i.name} size={14} />
                </span>
                <span className="activity__text">{n.message}</span>
                <span className="activity__time">{timeAgo(n.createdAt)}</span>
              </>
            );
            return (
              <li key={n.id}>
                {n.link ? (
                  <Link href={n.link} className="activity__row">
                    {body}
                  </Link>
                ) : (
                  <span className="activity__row">{body}</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function VendorRequests({
  rows,
  isReviewer,
  queueRole,
  canCreate,
  emptyText,
}: {
  rows: CaseRow[] | null;
  isReviewer: boolean;
  queueRole: string | null;
  canCreate: boolean;
  emptyText: string;
}) {
  const [term, setTerm] = useState('');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [menu, setMenu] = useState<string | null>(null);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, [menu]);

  const shown = useMemo(() => {
    const t = term.trim().toLowerCase();
    return (rows ?? []).filter((c) => {
      const st = statusOf(c).kind;
      if (
        status !== 'all' &&
        !(status === 'progress' ? st === 'progress' || st === 'action' : st === status)
      )
        return false;
      return (
        !t ||
        c.ref.toLowerCase().includes(t) ||
        c.legalName.toLowerCase().includes(t) ||
        (c.tradeName ?? '').toLowerCase().includes(t)
      );
    });
  }, [rows, term, status]);

  function exportCsv() {
    const head = [
      'Case ID',
      'Vendor name',
      'Legal entity',
      'Current stage',
      'Submitted on',
      'Expected completion',
      'Status',
    ];
    const lines = shown.map((c) =>
      [
        c.ref,
        c.legalName,
        entityLabel(c.constitution),
        STAGE_LABELS[c.stage] ?? c.stage,
        fmtDate(c.createdAt),
        fmtDate(c.dueAt),
        statusOf(c).label,
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(','),
    );
    const blob = new Blob([[head.join(','), ...lines].join('\r\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `vendor-requests-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <section className="card vreq">
      <div className="vreq__head">
        <h2>
          <Icon name="list" size={18} /> {isReviewer ? 'Awaiting my review' : 'Vendor Requests'}
        </h2>
        <div className="vreq__tools">
          <label className="vreq__search">
            <Icon name="search" size={16} />
            <input
              type="search"
              placeholder="Search cases…"
              aria-label="Search these cases"
              value={term}
              onChange={(e) => setTerm(e.target.value)}
            />
          </label>
          <label className="vreq__filter">
            <Icon name="filter" size={15} />
            <span className="sr-only">Status</span>
            <select
              aria-label="Filter by status"
              value={status}
              onChange={(e) => setStatus(e.target.value as StatusFilter)}
            >
              <option value="all">All</option>
              <option value="progress">In progress</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
              <option value="draft">Draft</option>
            </select>
          </label>
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            onClick={exportCsv}
            disabled={!shown.length}
          >
            <Icon name="download" size={15} /> Export
          </button>
          {canCreate && !isReviewer && (
            <Link href="/cases/new" className="btn btn--sm">
              <Icon name="plus" size={15} /> New Request
            </Link>
          )}
        </div>
      </div>

      {rows === null ? (
        <SkeletonRows count={5} />
      ) : shown.length === 0 ? (
        <p className="muted vreq__empty">
          {rows.length === 0 ? (
            <>
              {emptyText}{' '}
              {canCreate && !isReviewer && <Link href="/cases/new">Raise your first case</Link>}
            </>
          ) : (
            'No cases match.'
          )}
        </p>
      ) : (
        <div className="scroll-area scroll-area--x">
          <table className="tbl vreq__tbl">
            <thead>
              <tr>
                <th>Case ID</th>
                <th>Vendor Name</th>
                <th>Legal Entity</th>
                <th>Current Stage</th>
                <th>Progress</th>
                <th>Submitted On</th>
                <th>Expected Completion</th>
                <th>Status</th>
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.slice(0, 10).map((c) => {
                const st = isReviewer
                  ? { kind: 'action' as StatusKind, label: 'Awaiting you' }
                  : statusOf(c);
                const pct = STAGE_PROGRESS[c.stage] ?? 50;
                return (
                  <tr key={c.id}>
                    <td>
                      <Link href={`/cases/${c.id}`} className="caseref">
                        {c.ref}
                      </Link>
                    </td>
                    <td className="vreq__name">
                      {c.legalName || <span className="muted">Untitled draft</span>}
                    </td>
                    <td>{entityLabel(c.constitution)}</td>
                    <td>
                      <span className="stagepill">{STAGE_LABELS[c.stage] ?? c.stage}</span>
                    </td>
                    <td>
                      <div className="progress">
                        <span className="progress__track">
                          <span
                            className={`progress__fill progress__fill--${st.kind}`}
                            style={{ width: `${pct}%` }}
                          />
                        </span>
                        <span className="progress__val">{pct}%</span>
                      </div>
                    </td>
                    <td className="nowrap">{fmtDate(c.createdAt)}</td>
                    <td className="nowrap">
                      {c.stage === 'approved' || c.stage === 'rejected' ? '—' : fmtDate(c.dueAt)}
                    </td>
                    <td>
                      <span className={`pill ${STATUS_PILL[st.kind]}`}>{st.label}</span>
                    </td>
                    <td className="vreq__actions">
                      <button
                        type="button"
                        className="iconbtn iconbtn--sm"
                        aria-label={`Actions for ${c.ref}`}
                        aria-expanded={menu === c.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          setMenu(menu === c.id ? null : c.id);
                        }}
                      >
                        <Icon name="more" size={18} />
                      </button>
                      {menu === c.id && (
                        <div className="rowmenu" role="menu">
                          <Link role="menuitem" href={`/cases/${c.id}`}>
                            <Icon name="eye" size={15} /> View case
                          </Link>
                          {c.stage === 'draft' && c.canManage && (
                            <Link role="menuitem" href={`/cases/new?id=${c.id}`}>
                              <Icon name="pencil" size={15} /> Continue draft
                            </Link>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {rows && rows.length > 0 && (
        <div className="vreq__foot">
          <span className="muted">
            Showing {Math.min(10, shown.length)} of {shown.length}
          </span>
          <Link href={isReviewer ? `/stages/${queueRole}` : '/cases'} className="link-more">
            View all cases <Icon name="arrow" size={14} />
          </Link>
        </div>
      )}
    </section>
  );
}

function entityLabel(c?: string | null): string {
  return c && isConstitution(c) ? CONSTITUTION_LABELS[c] : '—';
}

/**
 * The welcome banner's illustration (public/assets/hero-fincorp-building.svg, a separate file that
 * can be replaced). Its sign plate is blank on purpose: the client's uploaded logo goes on it
 * unchanged, or, until a logo is uploaded, the company name in plain text. Never a drawn logo.
 */
const BANNER_ART = { src: '/assets/hero-fincorp-building.svg', width: 1040, height: 240 };
/** Where the blank sign plate is in the SVG (keep in step with the SVG file's SIGNAGE note). */
const SIGNAGE = { x: 584, y: 40, width: 112, height: 34 };

function BannerArt({ logoUrl, company }: { logoUrl: string | null; company: string }) {
  const pad = 5;
  const words = company.trim().toUpperCase().split(/\s+/);
  const lines = words.length === 2 ? words : [company.trim().toUpperCase()];
  const cx = SIGNAGE.x + SIGNAGE.width / 2;
  const cy = SIGNAGE.y + SIGNAGE.height / 2;
  return (
    <svg
      className="dhero__art"
      viewBox={`0 0 ${BANNER_ART.width} ${BANNER_ART.height}`}
      preserveAspectRatio="xMaxYMax meet"
      aria-hidden="true"
    >
      <image
        href={BANNER_ART.src}
        x="0"
        y="0"
        width={BANNER_ART.width}
        height={BANNER_ART.height}
      />
      {logoUrl ? (
        <image
          href={logoUrl}
          x={SIGNAGE.x + pad}
          y={SIGNAGE.y + pad}
          width={SIGNAGE.width - pad * 2}
          height={SIGNAGE.height - pad * 2}
          preserveAspectRatio="xMidYMid meet"
        />
      ) : (
        <text
          x={cx}
          y={cy}
          textAnchor="middle"
          dominantBaseline="central"
          fill="#ffffff"
          fontSize={lines.length === 2 ? 11 : 10}
          fontWeight={700}
          letterSpacing="0.6"
        >
          {lines.map((l, k) => (
            <tspan key={k} x={cx} dy={lines.length === 2 ? (k ? 12 : -6) : 0}>
              {l.length > 18 ? `${l.slice(0, 17)}…` : l}
            </tspan>
          ))}
        </text>
      )}
    </svg>
  );
}
