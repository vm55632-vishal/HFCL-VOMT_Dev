/**
 * App-wide "required field" behaviour. Whenever the browser finds a field invalid (a native form
 * submit, or `checkValidity()` / {@link revealInvalid} from a Next / Save button):
 * - the field gets `data-invalid` (red border) and its question gets `data-invalid-msg` (a short
 *   red message under it), instead of the browser's own bubble;
 * - the page scrolls smoothly to the first such field and focuses it;
 * - as soon as the field is filled correctly, both marks go away.
 * Install once with {@link installFormValidation} (see components/FormValidation.tsx).
 */

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

const FIELD_SELECTOR = 'input, select, textarea';
/** The element that shows the message: the field's question (label / radio group / question row). */
const QUESTION_SELECTOR =
  '[data-question], [role="radiogroup"], .qrow, .own-q, label:not(.radio):not(.own-q__opt)';

const isField = (el: EventTarget | null): el is Field =>
  el instanceof HTMLInputElement ||
  el instanceof HTMLSelectElement ||
  el instanceof HTMLTextAreaElement;

function questionOf(el: Field): HTMLElement | null {
  // A radio or checkbox inside its own small label: the message belongs to the whole group.
  if (el instanceof HTMLInputElement && (el.type === 'radio' || el.type === 'checkbox')) {
    return (
      el.closest<HTMLElement>('[data-question], [role="radiogroup"], .qrow, .own-q') ??
      el.closest<HTMLElement>('label')
    );
  }
  return el.closest<HTMLElement>(QUESTION_SELECTOR);
}

/** The radios that answer the same question as `el` (same name in the same form or page). */
function groupOf(el: Field): Field[] {
  if (!(el instanceof HTMLInputElement) || el.type !== 'radio' || !el.name) return [el];
  const scope: ParentNode = el.form ?? document;
  return Array.from(
    scope.querySelectorAll<HTMLInputElement>(`input[type="radio"][name="${CSS.escape(el.name)}"]`),
  );
}

function mark(el: Field) {
  for (const f of groupOf(el)) f.setAttribute('data-invalid', '');
  const q = questionOf(el);
  if (q) q.setAttribute('data-invalid-msg', friendlyMessage(el));
}

function unmark(el: Field) {
  for (const f of groupOf(el)) f.removeAttribute('data-invalid');
  const q = questionOf(el);
  if (q && !q.querySelector('[data-invalid]')) {
    q.removeAttribute('data-invalid-msg');
    q.removeAttribute('data-invalid');
  }
}

/** Clears every mark inside `root` (before a fresh check). */
function clearMarks(root: ParentNode) {
  root.querySelectorAll('[data-invalid]').forEach((e) => e.removeAttribute('data-invalid'));
  root.querySelectorAll('[data-invalid-msg]').forEach((e) => e.removeAttribute('data-invalid-msg'));
}

/** A short, plain message for the field's problem. */
function friendlyMessage(el: Field): string {
  const v = el.validity;
  if (v.valueMissing) {
    if (el instanceof HTMLInputElement && el.type === 'radio') return 'Choose one option.';
    if (el instanceof HTMLInputElement && el.type === 'checkbox') return 'Tick this to continue.';
    if (el instanceof HTMLSelectElement) return 'Select an option.';
    if (el instanceof HTMLInputElement && el.type === 'file') return 'Add a file.';
    return 'This field is required.';
  }
  if (el.title && (v.patternMismatch || v.typeMismatch)) return el.title;
  if (v.typeMismatch && el instanceof HTMLInputElement && el.type === 'email')
    return 'Enter a valid email address.';
  if (v.rangeOverflow && el instanceof HTMLInputElement && el.type === 'date')
    return 'The date cannot be in the future.';
  return el.validationMessage || 'Check this field.';
}

const visible = (el: Element) => (el as HTMLElement).offsetParent !== null;

// The invalid events of one check arrive together; only the first visible field is scrolled to.
let batchOpen = false;
let firstInBatch: Field | null = null;

function onInvalid(e: Event) {
  const el = e.target;
  if (!isField(el)) return;
  // Our own marks replace the browser's bubble.
  e.preventDefault();
  if (!batchOpen) {
    batchOpen = true;
    firstInBatch = null;
    clearMarks(el.form ?? document);
    queueMicrotask(() => {
      batchOpen = false;
      const first = firstInBatch;
      if (!first) return;
      const target = (questionOf(first) ?? first) as HTMLElement;
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      first.focus({ preventScroll: true });
    });
  }
  mark(el);
  if (!firstInBatch && visible(el)) firstInBatch = el;
}

function onEdit(e: Event) {
  const el = e.target;
  if (!isField(el) || !el.hasAttribute('data-invalid')) return;
  const filled = !(typeof el.value === 'string' && el.value.trim() === '' && el.type !== 'radio');
  if (el.validity.valid && (filled || !el.required)) unmark(el);
  else {
    const q = questionOf(el);
    if (q) q.setAttribute('data-invalid-msg', friendlyMessage(el));
  }
}

let installed = false;

/** Registers the page-wide listeners once. Returns a function that removes them. */
export function installFormValidation(): () => void {
  if (installed || typeof document === 'undefined') return () => undefined;
  installed = true;
  document.addEventListener('invalid', onInvalid, true);
  document.addEventListener('input', onEdit, true);
  document.addEventListener('change', onEdit, true);
  return () => {
    installed = false;
    document.removeEventListener('invalid', onInvalid, true);
    document.removeEventListener('input', onEdit, true);
    document.removeEventListener('change', onEdit, true);
  };
}

/**
 * Checks every field inside `root` (e.g. one step of a form): marks each problem, scrolls to the
 * first. Returns true when everything is filled in correctly.
 */
export function revealInvalid(root: ParentNode | null | undefined): boolean {
  if (!root) return true;
  clearMarks(root);
  let ok = true;
  for (const el of Array.from(root.querySelectorAll<Field>(FIELD_SELECTOR))) {
    if (el.disabled) continue;
    // checkValidity() fires the invalid event, which the listener above turns into the marks.
    if (!el.checkValidity()) ok = false;
  }
  return ok;
}

/**
 * Marks a question as unanswered when the rule lives in code rather than in a `required`
 * attribute (e.g. "at least one file"). `question` is the element that shows the message.
 */
export function markQuestion(question: Element | null, message: string) {
  if (!question) return;
  question.setAttribute('data-invalid-msg', message);
  // Its field carries the red border (and clears it when edited); a question without one (e.g. a
  // file drop area) is outlined itself.
  const field = question.querySelector<Field>(FIELD_SELECTOR);
  if (field && !(field instanceof HTMLInputElement && field.type === 'file')) {
    field.setAttribute('data-invalid', '');
    field.focus({ preventScroll: true });
  } else question.setAttribute('data-invalid', '');
  (question as HTMLElement).scrollIntoView({ behavior: 'smooth', block: 'center' });
}

/** Removes a mark set with {@link markQuestion}. */
export function unmarkQuestion(question: Element | null) {
  question?.removeAttribute('data-invalid-msg');
  question?.removeAttribute('data-invalid');
}

/**
 * For screens that highlight their own missing answers (an `is-invalid` class set from state):
 * once that highlight has rendered, scroll to the first one and focus its first field.
 */
export function scrollToFirstInvalid(root: ParentNode = document) {
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const first = Array.from(
        root.querySelectorAll<HTMLElement>('.is-invalid, [data-invalid], [data-invalid-msg]'),
      ).find((el) => el.offsetParent !== null);
      if (!first) return;
      first.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const field = first.matches(FIELD_SELECTOR)
        ? (first as Field)
        : first.querySelector<Field>(FIELD_SELECTOR);
      field?.focus({ preventScroll: true });
    }),
  );
}
