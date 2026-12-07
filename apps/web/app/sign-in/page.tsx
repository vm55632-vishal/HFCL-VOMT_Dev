'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiFetch, oidcStartUrl } from '../../lib/api';
import { getSupabase, supabaseAuthEnabled } from '../../lib/supabase';
import { PageLoader } from '../../components/PageLoader';
import BrandLogo from '../../components/BrandLogo';
import { useBranding } from '../../components/BrandingProvider';
import { Icon } from '../../components/icons';
import { brandAssetUrl } from '../../lib/branding';

export default function SignIn() {
  const router = useRouter();
  const { brand } = useBranding();
  const loginImage = brandAssetUrl(brand, 'loginImage');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // True from a successful sign-in until the dashboard replaces this page.
  const [entering, setEntering] = useState(false);

  // Fetch the dashboard's code while the user types, so it opens at once after sign-in.
  useEffect(() => {
    router.prefetch('/dashboard');
  }, [router]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (supabaseAuthEnabled) {
        const supabase = getSupabase();
        if (!supabase) throw new Error('Supabase is not configured.');
        const { error: sbError } = await supabase.auth.signInWithPassword({ email, password });
        if (sbError) throw new Error(sbError.message);
      } else {
        await apiFetch('/auth/login', {
          method: 'POST',
          body: JSON.stringify({ email, password }),
        });
      }
      // Keep the button busy and cover the page until the dashboard takes over.
      setEntering(true);
      router.push('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
      setBusy(false);
    }
  }

  return (
    <main className="auth2">
      {entering && <PageLoader label="Signing you in…" />}
      <section
        className={`auth2__brand${loginImage ? ' has-image' : ''}`}
        style={loginImage ? { backgroundImage: `url("${loginImage}")` } : undefined}
        aria-label={brand.companyName}
      >
        <div className="auth2__brandinner">
          <BrandLogo tone="dark" size="lg" />
          <h2 className="auth2__app">{brand.appName}</h2>
          {brand.bannerTagline && <p className="auth2__tagline">{brand.bannerTagline}</p>}
          <ul className="auth2__points">
            <li>
              <Icon name="shield" size={18} /> Secure, audited vendor onboarding
            </li>
            <li>
              <Icon name="flow" size={18} /> Every review stage in one place
            </li>
            <li>
              <Icon name="chart" size={18} /> Live status of every request
            </li>
          </ul>
        </div>
        <svg
          className="auth2__wave"
          viewBox="0 0 600 200"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path
            d="M0 140 C150 60 300 200 600 70 L600 200 L0 200 Z"
            fill="var(--brand-sidebar-active)"
            opacity="0.22"
          />
          <path
            d="M0 170 C170 120 320 210 600 120 L600 200 L0 200 Z"
            fill="var(--brand-sidebar-active)"
            opacity="0.32"
          />
        </svg>
      </section>

      <section className="auth2__form">
        <div className="auth__card">
          <div className="auth__head">
            <h1>{brand.loginTitle}</h1>
            {brand.loginSubtitle && (
              <p className="lead" style={{ margin: 0 }}>
                {brand.loginSubtitle}
              </p>
            )}
          </div>

          <div className="card">
            {!supabaseAuthEnabled && (
              <>
                <a className="btn btn--sso" href={oidcStartUrl}>
                  Sign in with SSO
                </a>
                <div className="divider">or use a break-glass account</div>
              </>
            )}

            <form onSubmit={onSubmit}>
              <label className="field">
                Email
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="username"
                  placeholder="you@corp.test"
                  required
                />
              </label>
              <label className="field">
                Password
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                  placeholder="••••••••"
                  required
                />
              </label>
              {error && (
                <p className="error" role="alert">
                  {error}
                </p>
              )}
              <button type="submit" disabled={busy} className="btn btn--block">
                {busy ? 'Signing in…' : 'Sign in'}
              </button>
            </form>
          </div>
          <p className="auth2__foot">
            {brand.companyName} · {brand.appName}
          </p>
        </div>
      </section>
    </main>
  );
}
