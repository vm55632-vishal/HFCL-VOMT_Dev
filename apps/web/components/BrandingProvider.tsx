'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Branding } from '@vop/shared';
import {
  DEFAULT_BRAND,
  applyBrand,
  cacheBrand,
  fetchBrand,
  readCachedBrand,
} from '../lib/branding';

interface BrandingContext {
  /** The brand on screen (the saved one, or a preview while the admin edits). */
  brand: Branding;
  /** The saved brand, ignoring any preview. */
  saved: Branding;
  /** Fetch the brand again (after the product admin saves a change). */
  refresh: () => Promise<void>;
  /** Show a brand without saving it (the branding page's live preview); null ends the preview. */
  preview: (b: Branding | null) => void;
}

const Ctx = createContext<BrandingContext>({
  brand: DEFAULT_BRAND,
  saved: DEFAULT_BRAND,
  refresh: async () => undefined,
  preview: () => undefined,
});

/** Loads the white-label brand once for the whole app and keeps the page styled with it. */
export default function BrandingProvider({ children }: { children: ReactNode }) {
  const [saved, setSaved] = useState<Branding>(DEFAULT_BRAND);
  const [previewing, setPreviewing] = useState<Branding | null>(null);

  const refresh = useCallback(async () => {
    try {
      const b = await fetchBrand();
      cacheBrand(b);
      setSaved(b);
    } catch {
      /* API unreachable: keep the cached or default brand */
    }
  }, []);

  useEffect(() => {
    const cached = readCachedBrand();
    if (cached) setSaved(cached);
    void refresh();
  }, [refresh]);

  const brand = previewing ?? saved;
  useEffect(() => applyBrand(brand), [brand]);

  return (
    <Ctx.Provider value={{ brand, saved, refresh, preview: setPreviewing }}>
      {children}
    </Ctx.Provider>
  );
}

export const useBranding = () => useContext(Ctx);
