#!/usr/bin/env node
/**
 * Builds VOP for Hostinger Node.js web hosting (Business / Cloud plans), where each Node.js app runs
 * on its own. Produces two ready-to-upload packages:
 *
 *   deploy/hostinger/vomt-web.zip   the website (Next.js, prebuilt; start: next start)
 *   deploy/hostinger/vomt-api.zip   the API (NestJS, prebuilt; start: node dist/main.js)
 *
 * Neither package contains secrets or node_modules: Hostinger installs the dependencies from the
 * package.json in each (npm), and every setting is entered as an environment variable in hPanel.
 * The website reaches the API through its own /api/v1 pass-through (VOP_API_UPSTREAM), so the API's
 * address can change without rebuilding. See deploy/hostinger/README.md (written by this script).
 *
 * Run from the repo root:  node scripts/build-hostinger.mjs
 */
import { execSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'deploy', 'hostinger');
const apiDir = path.join(root, 'apps', 'api');
const webDir = path.join(root, 'apps', 'web');
const NODE_ENGINES = '>=20 <23';

const run = (cmd, opts = {}) => {
  console.log(`\n> ${cmd}`);
  execSync(cmd, { cwd: root, stdio: 'inherit', ...opts });
};
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const writeJson = (p, v) => writeFileSync(p, `${JSON.stringify(v, null, 2)}\n`);

/** The exact installed version of each dependency, so the server installs what was tested here. */
function pinned(fromDir, names) {
  const req = createRequire(path.join(fromDir, 'package.json'));
  const result = {};
  for (const name of names) {
    let dir = path.dirname(req.resolve(name));
    // Walk up to the package's own package.json (resolve() lands inside it).
    while (
      !existsSync(path.join(dir, 'package.json')) ||
      readJson(path.join(dir, 'package.json')).name !== name
    ) {
      const up = path.dirname(dir);
      if (up === dir) throw new Error(`Cannot find the installed version of ${name}`);
      dir = up;
    }
    result[name] = readJson(path.join(dir, 'package.json')).version;
  }
  return result;
}

/** Public Supabase values (URL + anon key are public by design) from the API's env file. */
function publicSupabase() {
  const env = {};
  const file = path.join(apiDir, '.env');
  if (existsSync(file)) {
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = /^\s*([A-Z0-9_]+)=(.*)$/.exec(line);
      if (m) env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
    }
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || env.VOP_SUPABASE_URL || '';
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || env.VOP_SUPABASE_ANON_KEY || '';
  if (!url || !anon) {
    throw new Error(
      'Supabase URL / anon key not found: set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY, or fill apps/api/.env.',
    );
  }
  return { url, anon };
}

/** A zip with forward-slash paths (Windows' own tar), so Linux servers unpack it correctly. */
function zip(dir, file) {
  rmSync(file, { force: true });
  const tar = process.platform === 'win32' ? 'C:\\Windows\\System32\\tar.exe' : 'zip';
  if (process.platform === 'win32') {
    execSync(`"${tar}" -a -c -f "${file}" -C "${dir}" *`, { stdio: 'inherit' });
  } else {
    execSync(`zip -qr "${file}" .`, { cwd: dir, stdio: 'inherit' });
  }
}

// ---------------------------------------------------------------- 1. build
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

run('corepack pnpm --filter @vop/shared build');
run('corepack pnpm --filter @vop/config build');
run('corepack pnpm --filter @vop/api build');

const supa = publicSupabase();
const webBuildDir = '.next-hostinger';
rmSync(path.join(webDir, webBuildDir), { recursive: true, force: true });
run('corepack pnpm --filter @vop/web exec next build', {
  env: {
    ...process.env,
    // No standalone step (it is only for the Docker image) and a separate build folder, so a
    // running dev server is left alone.
    VERCEL: '1',
    VOP_NEXT_DIST_DIR: webBuildDir,
    NEXT_TELEMETRY_DISABLED: '1',
    // The browser calls this site's own /api/v1, which forwards to the API (VOP_API_UPSTREAM).
    NEXT_PUBLIC_API_URL: '/api/v1',
    NEXT_PUBLIC_SUPABASE_URL: supa.url,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: supa.anon,
  },
});

// ---------------------------------------------------------------- 2. website package
const web = path.join(out, 'vomt-web');
mkdirSync(web, { recursive: true });
cpSync(path.join(webDir, webBuildDir), path.join(web, '.next'), {
  recursive: true,
  filter: (src) => !src.includes(`${path.sep}cache`),
});
if (existsSync(path.join(webDir, 'public'))) {
  cpSync(path.join(webDir, 'public'), path.join(web, 'public'), { recursive: true });
}
// The same settings as apps/web/next.config.mjs, minus the build-only options.
writeFileSync(
  path.join(web, 'next.config.mjs'),
  `/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'X-Frame-Options', value: 'DENY' },
        ],
      },
    ];
  },
};

export default nextConfig;
`,
);
const webPkg = readJson(path.join(webDir, 'package.json'));
const webDeps = Object.keys(webPkg.dependencies).filter((d) => !d.startsWith('@vop/'));
writeJson(path.join(web, 'package.json'), {
  name: 'vomt-web',
  version: webPkg.version ?? '0.1.0',
  private: true,
  description: 'VOP web app (prebuilt). Start: npm start. Needs VOP_API_UPSTREAM.',
  engines: { node: NODE_ENGINES },
  scripts: {
    // Already built: a host that runs a build step (e.g. a Next.js preset) has nothing to do.
    build: 'echo vomt-web is prebuilt, nothing to build',
    // Next reads the port Hostinger assigns from PORT.
    start: 'next start',
  },
  dependencies: pinned(webDir, webDeps),
});

// ---------------------------------------------------------------- 3. API package
const api = path.join(out, 'vomt-api');
mkdirSync(api, { recursive: true });
cpSync(path.join(apiDir, 'dist'), path.join(api, 'dist'), {
  recursive: true,
  filter: (src) => !/\.(map|d\.ts)$/.test(src) && !src.endsWith('.tsbuildinfo'),
});
mkdirSync(path.join(api, 'prisma'), { recursive: true });
cpSync(path.join(apiDir, 'prisma', 'schema.prisma'), path.join(api, 'prisma', 'schema.prisma'));
// The workspace packages travel with it, as local packages npm installs from the folder.
for (const name of ['shared', 'config']) {
  const src = path.join(root, 'packages', name);
  const dst = path.join(api, 'vendor', name);
  mkdirSync(dst, { recursive: true });
  cpSync(path.join(src, 'dist'), path.join(dst, 'dist'), {
    recursive: true,
    filter: (p) => !/\.(map)$/.test(p) && !p.endsWith('.tsbuildinfo'),
  });
  const pkg = readJson(path.join(src, 'package.json'));
  writeJson(path.join(dst, 'package.json'), {
    name: pkg.name,
    version: pkg.version,
    private: true,
    main: pkg.main,
    types: pkg.types,
    exports: pkg.exports,
    dependencies: pinned(src, Object.keys(pkg.dependencies ?? {})),
  });
}
const apiPkg = readJson(path.join(apiDir, 'package.json'));
const apiDeps = Object.keys(apiPkg.dependencies).filter((d) => !d.startsWith('@vop/'));
writeJson(path.join(api, 'package.json'), {
  name: 'vomt-api',
  version: apiPkg.version ?? '0.1.0',
  private: true,
  description: 'VOP API (prebuilt). Start: npm start. Settings come from environment variables.',
  main: 'dist/main.js',
  engines: { node: NODE_ENGINES },
  scripts: {
    // Builds the database client for the server it is installed on.
    postinstall: 'prisma generate --schema prisma/schema.prisma',
    // Already built; a host's build step only (re)generates the database client.
    build: 'prisma generate --schema prisma/schema.prisma',
    start: 'node dist/main.js',
  },
  dependencies: {
    ...pinned(apiDir, apiDeps),
    ...pinned(apiDir, ['prisma']),
    '@vop/shared': 'file:vendor/shared',
    '@vop/config': 'file:vendor/config',
  },
});

// npm would link the vendored packages into node_modules (symlinks to vendor/); copy them instead,
// so node_modules works on its own even if the host publishes only part of the folder.
writeFileSync(path.join(api, '.npmrc'), 'install-links=true\n');

// ---------------------------------------------------------------- 4. zip + notes
zip(web, path.join(out, 'vomt-web.zip'));
zip(api, path.join(out, 'vomt-api.zip'));
cpSync(path.join(root, 'docs', 'DEPLOY_HOSTINGER.md'), path.join(out, 'README.md'));

console.log(
  `\nDone:\n  ${path.join(out, 'vomt-web.zip')}\n  ${path.join(out, 'vomt-api.zip')}\n  ${path.join(out, 'README.md')}`,
);
