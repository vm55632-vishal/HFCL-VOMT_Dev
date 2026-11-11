/**
 * Full-screen loader shown while a page is on its way (route change, sign-in hand-off).
 * Appears after a short delay so fast transitions don't flash it.
 */
export function PageLoader({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="page-loader" role="status" aria-live="polite">
      <div className="page-loader__box">
        <span className="page-loader__spin" aria-hidden="true" />
        <span className="page-loader__label">{label}</span>
      </div>
    </div>
  );
}
