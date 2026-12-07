import type { NextRequest } from 'next/server';

/**
 * Pass-through to the VOP API, for hosts that run the web app and the API as two separate apps
 * (e.g. Hostinger Node.js hosting). The web app is built with NEXT_PUBLIC_API_URL=/api/v1, so the
 * browser only ever talks to this site (no CORS, same-site cookies) and this route forwards each
 * call to the API at VOP_API_UPSTREAM — read at request time, so the API's address can change in
 * the host's settings without rebuilding the web app.
 *
 * Unused in local development and on Vercel, where NEXT_PUBLIC_API_URL points at the API directly.
 */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Hop-by-hop headers (RFC 9110 §7.6.1) and those the fetch below sets itself.
const DROP_REQUEST = new Set([
  'host',
  'connection',
  'keep-alive',
  'transfer-encoding',
  'upgrade',
  'proxy-connection',
  'content-length',
  // Ask the API for an uncompressed body: fetch would decode it but keep the encoding header.
  'accept-encoding',
]);
const DROP_RESPONSE = new Set([
  'connection',
  'keep-alive',
  'transfer-encoding',
  'content-encoding',
  'content-length',
  'set-cookie',
]);

async function forward(req: NextRequest, ctx: { params: { path: string[] } }): Promise<Response> {
  const upstream = process.env.VOP_API_UPSTREAM?.trim().replace(/\/+$/, '');
  if (!upstream) {
    return Response.json(
      { message: 'The API address is not configured (set VOP_API_UPSTREAM).' },
      { status: 502 },
    );
  }
  const path = ctx.params.path.map(encodeURIComponent).join('/');
  const target = `${upstream}/${path}${req.nextUrl.search}`;

  const headers = new Headers();
  req.headers.forEach((value, key) => {
    if (!DROP_REQUEST.has(key.toLowerCase())) headers.set(key, value);
  });
  // Who the call is really from, for the API's rate limits and audit log.
  const clientIp = req.ip ?? req.headers.get('x-real-ip') ?? undefined;
  const chain = req.headers.get('x-forwarded-for');
  if (clientIp) headers.set('x-forwarded-for', chain ? `${chain}, ${clientIp}` : clientIp);
  headers.set('x-forwarded-host', req.headers.get('host') ?? '');
  headers.set('x-forwarded-proto', req.nextUrl.protocol.replace(':', ''));

  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  let res: Response;
  try {
    res = await fetch(target, {
      method: req.method,
      headers,
      body: hasBody ? req.body : undefined,
      redirect: 'manual',
      cache: 'no-store',
      // Stream uploads straight through instead of buffering them.
      ...(hasBody ? { duplex: 'half' } : {}),
    } as RequestInit);
  } catch {
    return Response.json({ message: 'The API could not be reached.' }, { status: 502 });
  }

  const out = new Headers();
  res.headers.forEach((value, key) => {
    if (!DROP_RESPONSE.has(key.toLowerCase())) out.set(key, value);
  });
  // Several cookies may be set at once; copy each one.
  for (const cookie of res.headers.getSetCookie?.() ?? []) out.append('set-cookie', cookie);

  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: out });
}

export const GET = forward;
export const POST = forward;
export const PUT = forward;
export const PATCH = forward;
export const DELETE = forward;
export const OPTIONS = forward;
