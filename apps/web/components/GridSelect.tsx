'use client';

import { useEffect, useState, type ReactNode } from 'react';

/** Rows ticked in an editable grid. Positions shift when rows are added or removed, so it resets. */
export function useRowPick(count: number) {
  const [picked, setPicked] = useState<Set<number>>(new Set());
  useEffect(() => setPicked(new Set()), [count]);
  const all = count > 0 && picked.size === count;
  return {
    picked,
    all,
    some: picked.size > 0 && !all,
    has: (i: number) => picked.has(i),
    toggle: (i: number) =>
      setPicked((cur) => {
        const next = new Set(cur);
        if (next.has(i)) next.delete(i);
        else next.add(i);
        return next;
      }),
    toggleAll: () =>
      setPicked(all ? new Set() : new Set(Array.from({ length: count }, (_, i) => i))),
  };
}
export type RowPick = ReturnType<typeof useRowPick>;

/** Header cell that ticks every row. */
export function PickAllCell({ pick, noun }: { pick: RowPick; noun: string }) {
  return (
    <th className="grid-pick">
      <input
        type="checkbox"
        aria-label={`Select all ${noun}s`}
        checked={pick.all}
        ref={(el) => {
          if (el) el.indeterminate = pick.some;
        }}
        onChange={pick.toggleAll}
      />
    </th>
  );
}

/** Row cell that ticks one row. */
export function PickCell({ pick, i, noun }: { pick: RowPick; i: number; noun: string }) {
  return (
    <td className="grid-pick">
      <input
        type="checkbox"
        aria-label={`Select ${noun} ${i + 1}`}
        checked={pick.has(i)}
        onChange={() => pick.toggle(i)}
      />
    </td>
  );
}

/**
 * The toolbar at the top right of an editable grid: Add in the corner, Remove selected next to it.
 * Removing is refused when it would leave fewer than `min` rows.
 */
export function GridToolbar({
  noun,
  count,
  min = 0,
  max,
  pick,
  onAdd,
  onRemove,
  children,
}: {
  noun: string;
  count: number;
  min?: number;
  max?: number;
  pick: RowPick;
  onAdd: () => void;
  onRemove: (rows: number[]) => void;
  /** Extra text shown at the left of the toolbar (e.g. a count or total). */
  children?: ReactNode;
}) {
  const tooFew = pick.picked.size > 0 && count - pick.picked.size < min;
  const full = max !== undefined && count >= max;
  return (
    <div className="grid-bar">
      <button type="button" className="btn btn--sm" onClick={onAdd} disabled={full}>
        + Add {noun}
      </button>
      {count > 0 && (
        <button
          type="button"
          className="btn btn--sm btn--ghost grid-bar__remove"
          disabled={pick.picked.size === 0 || tooFew}
          title={
            tooFew
              ? `At least ${min} ${min === 1 ? noun : `${noun}s`} must stay.`
              : pick.picked.size
                ? undefined
                : `Tick the ${noun}s to remove`
          }
          onClick={() => onRemove([...pick.picked])}
        >
          Remove selected{pick.picked.size ? ` (${pick.picked.size})` : ''}
        </button>
      )}
      {tooFew && (
        <span className="field-hint">
          At least {min} {min === 1 ? noun : `${noun}s`} must stay.
        </span>
      )}
      {children && <span className="grid-bar__note">{children}</span>}
    </div>
  );
}
