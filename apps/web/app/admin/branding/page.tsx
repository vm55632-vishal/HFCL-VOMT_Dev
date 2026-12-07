'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import {
  BRAND_ASSET_LABELS,
  BRAND_ASSET_MAX_BYTES,
  BRAND_FONTS,
  DEFAULT_BRANDING,
  brandingContrastWarnings,
  brandingSettingsSchema,
  type BrandAsset,
  type Branding,
  type BrandingSettings,
} from '@vop/shared';
import { apiFetch, apiUpload, ApiError } from '../../../lib/api';
import { brandAssetUrl, brandVars } from '../../../lib/branding';
import { useBranding } from '../../../components/BrandingProvider';
import ConfirmDialog from '../../../components/ConfirmDialog';
import BrandLogo from '../../../components/BrandLogo';
import { Icon } from '../../../components/icons';

interface Me {
  permissions: string[];
}

const SETTINGS_KEYS = Object.keys(DEFAULT_BRANDING) as (keyof BrandingSettings)[];
const settingsOf = (b: Branding): BrandingSettings =>
  Object.fromEntries(SETTINGS_KEYS.map((k) => [k, b[k] ?? null])) as BrandingSettings;

/**
 * White-label branding, for the product admin (branding:manage). While editing, the whole app
 * previews the new brand; Save applies it for everyone (and is audited).
 */
export default function BrandingAdmin() {
  const router = useRouter();
  // `brand` is what's on screen (it includes the preview); compare and reset against `saved`.
  const { saved: brand, refresh, preview } = useBranding();
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [draft, setDraft] = useState<BrandingSettings | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  useEffect(() => {
    apiFetch<Me>('/auth/me')
      .then((m) => setAllowed(m.permissions.includes('branding:manage')))
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) router.push('/sign-in');
        setAllowed(false);
      });
  }, [router]);

  // Start from the saved brand (once it has loaded).
  useEffect(() => {
    if (!draft && true) setDraft(settingsOf(brand));
  }, [brand, draft]);

  // Live preview across the app while editing; restored when leaving the page.
  useEffect(() => {
    if (draft) preview({ ...brand, ...draft });
  }, [draft]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => preview(null), [preview]);

  const dirty = useMemo(
    () => !!draft && SETTINGS_KEYS.some((k) => (draft[k] ?? null) !== (brand[k] ?? null)),
    [draft, brand],
  );
  const warnings = useMemo(() => (draft ? brandingContrastWarnings(draft) : []), [draft]);

  if (allowed === false) {
    return (
      <main className="wrap">
        <h1>Branding</h1>
        <p className="note">Only the product admin can change the branding.</p>
      </main>
    );
  }
  if (!draft || allowed === null) {
    return (
      <main className="wrap">
        <h1>Branding</h1>
        <p className="muted">Loading…</p>
      </main>
    );
  }

  const set = <K extends keyof BrandingSettings>(k: K, v: BrandingSettings[K]) => {
    setDraft((d) => (d ? { ...d, [k]: v } : d));
    setErrors((e) => {
      const { [k]: _gone, ...rest } = e;
      return rest;
    });
  };

  async function save() {
    const parsed = brandingSettingsSchema.safeParse(draft);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const i of parsed.error.issues) next[String(i.path[0])] ??= i.message;
      setErrors(next);
      setMsg({ ok: false, text: 'Fix the highlighted fields.' });
      requestAnimationFrame(() =>
        document.querySelector('.brd [aria-invalid="true"]')?.scrollIntoView({
          behavior: 'smooth',
          block: 'center',
        }),
      );
      return;
    }
    setBusy('save');
    setMsg(null);
    try {
      await apiFetch('/branding', { method: 'PUT', body: JSON.stringify(parsed.data) });
      await refresh();
      setDraft(parsed.data);
      setMsg({ ok: true, text: 'Branding saved. Everyone now sees the new brand.' });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Save failed.' });
    } finally {
      setBusy(null);
    }
  }

  async function reset(): Promise<string | null> {
    try {
      const b = await apiFetch<Branding>('/branding/reset', { method: 'POST' });
      await refresh();
      setDraft(settingsOf(b));
      setConfirmReset(false);
      setMsg({ ok: true, text: 'Branding reset to the defaults.' });
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : 'Reset failed.';
    }
  }

  async function upload(kind: BrandAsset, file: File) {
    if (file.size > BRAND_ASSET_MAX_BYTES[kind]) {
      setMsg({
        ok: false,
        text: `${BRAND_ASSET_LABELS[kind]} must be at most ${Math.round(BRAND_ASSET_MAX_BYTES[kind] / 1024)} KB.`,
      });
      return;
    }
    setBusy(kind);
    setMsg(null);
    try {
      const form = new FormData();
      form.append('file', file);
      await apiUpload(`/branding/asset/${kind}`, form);
      await refresh();
      setMsg({ ok: true, text: `${BRAND_ASSET_LABELS[kind]} updated.` });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Upload failed.' });
    } finally {
      setBusy(null);
    }
  }

  async function removeAsset(kind: BrandAsset) {
    setBusy(kind);
    try {
      await apiFetch(`/branding/asset/${kind}`, { method: 'DELETE' });
      await refresh();
      setMsg({ ok: true, text: `${BRAND_ASSET_LABELS[kind]} removed.` });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Remove failed.' });
    } finally {
      setBusy(null);
    }
  }

  const field = (k: keyof BrandingSettings, label: string, node: ReactNode, hint?: string) => (
    <label className="brd__field">
      <span className="brd__label">{label}</span>
      {node}
      {errors[k] ? (
        <span className="brd__err">{errors[k]}</span>
      ) : (
        hint && <span className="field-hint">{hint}</span>
      )}
    </label>
  );
  const textInput = (k: keyof BrandingSettings, max: number, placeholder?: string) => (
    <input
      value={(draft[k] as string | null) ?? ''}
      maxLength={max}
      placeholder={placeholder}
      aria-invalid={!!errors[k]}
      onChange={(e) => set(k, e.target.value as never)}
    />
  );
  const color = (k: keyof BrandingSettings, label: string, hint: string) =>
    field(
      k,
      label,
      <span className="brd__color">
        <input
          type="color"
          aria-label={`${label} picker`}
          value={String(draft[k])}
          onChange={(e) => set(k, e.target.value.toUpperCase() as never)}
        />
        <input
          value={String(draft[k])}
          maxLength={7}
          aria-label={label}
          aria-invalid={!!errors[k]}
          onChange={(e) => set(k, e.target.value as never)}
        />
      </span>,
      hint,
    );

  return (
    <main className="wrap brd">
      <div className="topbar">
        <div>
          <h1>Branding</h1>
          <p className="lead">
            Make the platform the client&apos;s own: logo, colours, sign-in page and emails. The
            whole app previews your changes; Save applies them for everyone.
          </p>
        </div>
        <div className="brd__actions">
          <button
            type="button"
            className="btn btn--ghost"
            disabled={busy !== null}
            onClick={() => setConfirmReset(true)}
          >
            <Icon name="undo" size={16} /> Reset to defaults
          </button>
          <button
            type="button"
            className="btn btn--ghost"
            disabled={!dirty || busy !== null}
            onClick={() => {
              setDraft(settingsOf(brand));
              setErrors({});
            }}
          >
            Discard changes
          </button>
          <button
            type="button"
            className="btn"
            disabled={!dirty || busy !== null}
            onClick={() => void save()}
          >
            {busy === 'save' ? 'Saving…' : 'Save branding'}
          </button>
        </div>
      </div>

      {msg && (
        <div className={`rv-alert rv-alert--${msg.ok ? 'info' : 'warn'}`} role="status">
          <span>{msg.text}</span>
        </div>
      )}
      {dirty && (
        <p className="brd__dirty">
          <Icon name="eye" size={15} /> Previewing unsaved changes. Only you see them until you
          save.
        </p>
      )}

      <div className="brd__layout">
        <div className="brd__main">
          <Section icon="building" title="Identity">
            <div className="brd__grid">
              {field(
                'appName',
                'Application name',
                textInput('appName', 60, 'Hero Vendor Hub'),
                'Shown in the browser tab, sidebar and emails.',
              )}
              {field('companyName', 'Company name', textInput('companyName', 80, 'Hero FinCorp'))}
            </div>
          </Section>

          <Section icon="image" title="Logo, favicon and images">
            <div className="brd__assets">
              {(['logo', 'favicon', 'loginImage', 'bannerImage'] as const).map((kind) => (
                <AssetBox
                  key={kind}
                  kind={kind}
                  url={brandAssetUrl(brand, kind)}
                  uploaded={!!brand.assets[kind]}
                  busy={busy === kind}
                  onUpload={(f) => void upload(kind, f)}
                  onRemove={() => void removeAsset(kind)}
                />
              ))}
            </div>
            <p className="field-hint">
              PNG or JPG. Each file is checked and scanned for malware. A logo with a transparent
              background works best on the dark sidebar.
            </p>
          </Section>

          <Section icon="palette" title="Colours">
            <div className="brd__grid">
              {color('primaryColor', 'Primary colour', 'Buttons, links and highlights.')}
              {color('secondaryColor', 'Secondary colour', 'Accents such as the banner underline.')}
              {color('sidebarColor', 'Sidebar background', 'The navigation panel.')}
              {color(
                'sidebarActiveColor',
                'Sidebar active item',
                'The page you are on; also progress bars and charts.',
              )}
              {color('tintColor', 'Background tint', 'Banners, table headers and soft highlights.')}
            </div>
            {warnings.length > 0 && (
              <ul className="brd__warn" role="status">
                {warnings.map((w) => (
                  <li key={w}>
                    <Icon name="alert" size={15} /> {w}
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section icon="doc" title="Typography">
            {field(
              'fontFamily',
              'Font',
              <select
                value={draft.fontFamily}
                onChange={(e) =>
                  set('fontFamily', e.target.value as BrandingSettings['fontFamily'])
                }
              >
                {BRAND_FONTS.map((f) => (
                  <option key={f} value={f}>
                    {f === 'System' ? "System (the device's own)" : f}
                  </option>
                ))}
              </select>,
              'Approved fonts only. They are served from this site, not from a font service.',
            )}
          </Section>

          <Section icon="lock" title="Sign-in page">
            <div className="brd__grid">
              {field('loginTitle', 'Welcome title', textInput('loginTitle', 80))}
              {color(
                'loginBackgroundColor',
                'Brand panel colour',
                'Used when no background image is uploaded.',
              )}
              <div className="span2">
                {field('loginSubtitle', 'Welcome text', textInput('loginSubtitle', 200))}
              </div>
            </div>
          </Section>

          <Section icon="grid" title="Dashboard">
            <div className="brd__grid">
              <div className="span2">
                {field(
                  'welcomeMessage',
                  'Welcome message',
                  textInput('welcomeMessage', 200),
                  'Shown under "Good morning, {name}!" on the dashboard.',
                )}
              </div>
              {field('bannerTagline', 'Banner tagline', textInput('bannerTagline', 80))}
            </div>
          </Section>

          <Section icon="mail" title="Emails">
            <div className="brd__grid">
              {field('emailSenderName', 'Sender name', textInput('emailSenderName', 80))}
              {field(
                'emailFromAddress',
                'From address',
                textInput('emailFromAddress', 254, 'no-reply@client.com'),
                "Leave empty to use the platform's address. The client's mail server must allow it.",
              )}
              <div className="span2">
                {field('emailFooter', 'Email footer', textInput('emailFooter', 300))}
              </div>
            </div>
          </Section>

          <Section icon="flow" title="Domain">
            {field(
              'customDomain',
              'Client domain',
              textInput('customDomain', 253, 'vendors.clientdomain.com'),
              'Used for links in emails. To serve the app there, point a CNAME record for this domain to the hosting address and add it in the host (for example Hostinger: Websites → Domains), with HTTPS.',
            )}
          </Section>

          <Section icon="help" title="Help & Support">
            {field(
              'supportUrl',
              'Support link',
              textInput('supportUrl', 300, 'https://support.client.com or help@client.com'),
              'Adds "Help & Support" to the sidebar. Leave empty to hide it.',
            )}
          </Section>
        </div>

        <aside className="brd__preview" aria-label="Preview">
          <h2 className="brd__ptitle">Preview</h2>
          <PreviewCard title="Sign-in page">
            <div className="pv-login" style={brandVars(draft) as React.CSSProperties}>
              <div className="pv-login__brand">
                <BrandLogo tone="dark" size="sm" />
                <strong>{draft.appName}</strong>
              </div>
              <div className="pv-login__form">
                <strong>{draft.loginTitle}</strong>
                <span>{draft.loginSubtitle}</span>
                <span className="pv-login__input" />
                <span className="pv-login__btn">Sign in</span>
              </div>
            </div>
          </PreviewCard>
          <PreviewCard title="Email">
            <div className="pv-mail" style={brandVars(draft) as React.CSSProperties}>
              <div className="pv-mail__head">
                <BrandLogo tone="dark" size="sm" />
              </div>
              <div className="pv-mail__bar" />
              <div className="pv-mail__body">
                <strong>{draft.appName}</strong>
                <span>Vendor case VOMT-000051 has been approved.</span>
                <span className="pv-mail__btn">Open in {draft.appName}</span>
              </div>
              <div className="pv-mail__foot">
                From: {draft.emailSenderName}
                <br />
                {draft.emailFooter}
              </div>
            </div>
          </PreviewCard>
        </aside>
      </div>

      {confirmReset && (
        <ConfirmDialog
          title="Reset branding?"
          confirmLabel="Reset"
          busyLabel="Resetting…"
          tone="danger"
          onCancel={() => setConfirmReset(false)}
          onConfirm={reset}
        >
          <p>
            Name, colours, font, sign-in page, dashboard and email settings go back to the defaults
            for everyone. Uploaded images stay until you remove them.
          </p>
        </ConfirmDialog>
      )}
    </main>
  );
}

function Section({ icon, title, children }: { icon: string; title: string; children: ReactNode }) {
  return (
    <section className="card brd__section">
      <h2>
        <span className="brd__sicon">
          <Icon name={icon} size={17} />
        </span>
        {title}
      </h2>
      {children}
    </section>
  );
}

function PreviewCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="brd__pcard">
      <span className="brd__plabel">{title}</span>
      {children}
    </div>
  );
}

function AssetBox({
  kind,
  url,
  uploaded,
  busy,
  onUpload,
  onRemove,
}: {
  kind: BrandAsset;
  url: string | null;
  /** False when `url` is the built-in default rather than an upload. */
  uploaded: boolean;
  busy: boolean;
  onUpload: (f: File) => void;
  onRemove: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className={`brd__asset brd__asset--${kind}`}>
      <span className="brd__alabel">{BRAND_ASSET_LABELS[kind]}</span>
      <div className="brd__athumb">
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element -- a runtime upload from the API
          <img src={url} alt={BRAND_ASSET_LABELS[kind]} />
        ) : (
          <span className="muted">
            {kind === 'logo'
              ? 'Default mark'
              : kind === 'favicon'
                ? 'Default icon'
                : kind === 'bannerImage'
                  ? 'Illustration'
                  : 'Brand colour'}
          </span>
        )}
      </div>
      <span className="brd__ameta">
        Up to {Math.round(BRAND_ASSET_MAX_BYTES[kind] / 1024)} KB
        {kind === 'favicon'
          ? ', square'
          : kind === 'logo'
            ? ', wide'
            : kind === 'bannerImage'
              ? ', wide photo (e.g. head office)'
              : ', landscape'}
      </span>
      <div className="brd__abtns">
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg"
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.currentTarget.value = '';
            if (f) onUpload(f);
          }}
        />
        <button
          type="button"
          className="btn btn--sm"
          disabled={busy}
          onClick={() => input.current?.click()}
        >
          <Icon name="upload" size={14} /> {busy ? 'Working…' : uploaded ? 'Replace' : 'Upload'}
        </button>
        {uploaded && (
          <button
            type="button"
            className="btn btn--sm btn--ghost"
            disabled={busy}
            onClick={onRemove}
          >
            Remove
          </button>
        )}
      </div>
    </div>
  );
}
