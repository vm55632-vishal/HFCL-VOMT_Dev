'use client';

import { useEffect } from 'react';
import { installFormValidation } from '../lib/validation';

/**
 * Mounted once in the root layout: every form in the app shows missing or wrong required fields
 * with a red border and a short message, and scrolls to the first one (see lib/validation.ts).
 */
export default function FormValidation() {
  useEffect(() => installFormValidation(), []);
  return null;
}
