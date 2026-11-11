'use client';

import type { ReactNode } from 'react';
import { openDocument } from '../lib/api';

/**
 * A link to a case document that opens it with the login token (see `openDocument`). Keeps the
 * real URL in `href` so it still looks and behaves like a link (focus, hover, keyboard).
 */
export default function DocLink({
  href,
  filename,
  download = false,
  className,
  title,
  children,
}: {
  href: string;
  filename?: string;
  download?: boolean;
  className?: string;
  title?: string;
  children: ReactNode;
}) {
  return (
    <a
      href={href}
      className={className}
      title={title}
      rel="noopener"
      onClick={(e) => {
        e.preventDefault();
        void openDocument(href, filename, download);
      }}
    >
      {children}
    </a>
  );
}
