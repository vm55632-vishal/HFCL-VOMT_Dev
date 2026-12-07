/**
 * The phone / tablet navigation drawer: the header's menu button opens it, and the sidebar closes
 * it (a link chosen, the backdrop tapped, Escape). The state lives on <body data-nav="open"> so the
 * header and sidebar, which are separate parts of the layout, need no shared React state.
 */
export function openNav() {
  document.body.dataset.nav = 'open';
  document.getElementById('app-sidebar')?.querySelector<HTMLElement>('a, button')?.focus();
}

export function closeNav() {
  if (typeof document !== 'undefined' && document.body.dataset.nav) {
    delete document.body.dataset.nav;
  }
}

export function toggleNav() {
  if (document.body.dataset.nav === 'open') closeNav();
  else openNav();
}
