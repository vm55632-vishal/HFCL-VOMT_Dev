'use client';

import { useEffect, useState } from 'react';

/** A country and its states / regions, for address dropdowns. */
export interface CountryOption {
  name: string;
  code: string;
  regions: string[];
}

let cache: CountryOption[] | null = null;

/**
 * All countries with their states / regions (country-region-data, MIT). The data is loaded only
 * when an address form needs it, so it stays out of the main bundle.
 */
export function useCountries(): CountryOption[] | null {
  const [list, setList] = useState<CountryOption[] | null>(cache);
  useEffect(() => {
    if (cache) return;
    let cancelled = false;
    void import('country-region-data').then((m) => {
      cache = m.allCountries.map(([name, code, regions]) => ({
        name,
        code,
        regions: regions.map(([region]) => region),
      }));
      if (!cancelled) setList(cache);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  return list;
}
