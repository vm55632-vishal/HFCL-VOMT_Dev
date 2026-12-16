'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Icon } from './icons';

/**
 * A dropdown that allows several choices: the button shows what is picked, the list underneath has
 * a checkbox per option. Closes on Escape or a click outside. Disabled inside a disabled fieldset
 * (the review step), where it simply lists the choices.
 */
export default function MultiSelect({
  label,
  options,
  value,
  onChange,
  placeholder = 'Select…',
}: {
  label: string;
  options: string[];
  value: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const labelId = useId();

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        btnRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  // Choices that are no longer offered (an admin retired them) still show, so nothing is lost.
  const all = [...options, ...value.filter((v) => !options.includes(v))];
  const toggle = (v: string) =>
    onChange(
      value.includes(v)
        ? value.filter((x) => x !== v)
        : all.filter((x) => x === v || value.includes(x)),
    );

  return (
    <div className="msel" ref={boxRef}>
      <span className="msel__label" id={labelId}>
        {label}
      </span>
      <button
        ref={btnRef}
        type="button"
        className={`msel__btn${open ? ' is-open' : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={`${label}: ${value.length ? value.join(', ') : 'none selected'}`}
        onClick={() => setOpen((o) => !o)}
      >
        {value.length === 0 ? (
          <span className="msel__placeholder">{placeholder}</span>
        ) : (
          <span className="msel__chips">
            {value.map((v) => (
              <span key={v} className="msel__chip">
                {v}
              </span>
            ))}
          </span>
        )}
        <Icon name="chevron" size={16} />
      </button>
      {open && (
        <div
          className="msel__list"
          id={listId}
          role="listbox"
          aria-multiselectable="true"
          aria-labelledby={labelId}
        >
          {all.length === 0 && <p className="msel__empty">No options available.</p>}
          {all.map((v) => (
            <label key={v} className="msel__opt" role="option" aria-selected={value.includes(v)}>
              <input type="checkbox" checked={value.includes(v)} onChange={() => toggle(v)} />
              {v}
            </label>
          ))}
          {value.length > 0 && (
            <button type="button" className="msel__clear" onClick={() => onChange([])}>
              Clear
            </button>
          )}
        </div>
      )}
    </div>
  );
}
