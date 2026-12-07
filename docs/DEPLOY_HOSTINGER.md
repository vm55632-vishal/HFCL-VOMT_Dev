# Deploying VOP on Hostinger (Business / Cloud Node.js hosting)

Hostinger's Business and Cloud plans run Node.js apps one at a time from hPanel, so VOP goes up as
**two Node.js apps**:

| Package        | What it is            | Start command | Suggested address                  |
| -------------- | --------------------- | ------------- | ---------------------------------- |
| `vomt-web.zip` | The website (Next.js) | `npm start`   | `https://vomt.your-domain.com`     |
| `vomt-api.zip` | The API (NestJS)      | `npm start`   | `https://vomt-api.your-domain.com` |

Users only ever open the **website**. It forwards every API call through its own `/api/v1` to the API
app (`VOP_API_UPSTREAM`), so there is no cross-site setup and the API's address can change in
hPanel without rebuilding anything.

The database and sign-in stay on **Supabase** (already in use); nothing to install for them.

> **Demo only.** HFCL InfoSec requires production on HFCL AWS with SAML sign-in. Use this for
> demos with fake data.

## 1. Build the packages (on the developer machine)

```bash
node scripts/build-hostinger.mjs
```

It builds everything and writes `deploy/hostinger/vomt-web.zip`, `deploy/hostinger/vomt-api.zip`
and this README. The packages contain **no secrets and no `node_modules`**: Hostinger installs the
dependencies (npm) and every setting goes into hPanel's environment variables. The Supabase URL and
anon key (public by design) are built into the website.

## 2. The API app

hPanel → **Websites → Add website → Node.js Apps** (wording varies) → upload `vomt-api.zip` (the zip
itself; don't unzip it into `public_html`, which is for PHP sites and is publicly downloadable).

| Setting          | Value                                                        |
| ---------------- | ------------------------------------------------------------ |
| Application type | NestJS (or Other)                                            |
| Node.js version  | 22 (or 20)                                                   |
| Package manager  | npm                                                          |
| Build command    | `npm run build` (only regenerates the database client)       |
| Output directory | **leave empty** (or `.`): the app runs from the package root |
| Entry file       | `dist/main.js`                                               |

If the form insists on an output directory of `dist`, then the entry file is `main.js` (it is read
inside the output directory; `dist` + `dist/main.js` fails with "Entry file not found").

**Environment variables.** Copy each one below from `apps/api/.env` (same names), except where a
value is given:

| Variable                                                   | Value                                                                                                 |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `NODE_ENV`                                                 | `production`                                                                                          |
| `VOP_DEMO_MODE`                                            | `true` (shared hosting has no key vault, so keys stay in these variables; demo only, logged at start) |
| `DATABASE_URL`, `DIRECT_URL`                               | from `apps/api/.env` (Supabase Postgres)                                                              |
| `VOP_AUTH_DRIVER`                                          | `supabase`                                                                                            |
| `VOP_SUPABASE_URL`, `VOP_SUPABASE_ANON_KEY`                | from `apps/api/.env`                                                                                  |
| `VOP_SUPABASE_SERVICE_ROLE_KEY`, `VOP_SUPABASE_JWT_SECRET` | from `apps/api/.env` (secret)                                                                         |
| `VOP_MASTER_KEY`, `VOP_BLIND_INDEX_KEY`                    | from `apps/api/.env` (secret; must match, or stored data can't be read)                               |
| `VOP_SECRETS_DRIVER` / `VOP_KEY_DRIVER`                    | `env` / `local`                                                                                       |
| `VOP_SCAN_DRIVER` / `VOP_VERIFICATION_DRIVER`              | `mock` / `mock`                                                                                       |
| `VOP_JOBS_ENABLED`                                         | `false` (no Redis on shared hosting)                                                                  |
| `VOP_STORAGE_DRIVER`                                       | `local`                                                                                               |
| `VOP_LOCAL_STORAGE_DIR`                                    | a folder **outside** the app folder, e.g. `/home/<user>/vomt-files`                                   |
| `VOP_TRUST_PROXY_HOPS`                                     | `2` (the client address arrives through the website and Hostinger's proxy)                            |
| `VOP_CORS_ORIGINS`                                         | the website address, e.g. `https://vomt.your-domain.com`                                              |
| `VOP_COOKIE_SECURE`                                        | `true`                                                                                                |
| `VOP_PAN_VERIFY_ENABLED`                                   | `false` for a demo (otherwise the real PAN service is called with the EY credentials)                 |

Do **not** set `PORT` or `VOP_API_PORT`: Hostinger assigns the port and the API uses it.

Check: `https://vomt-api.your-domain.com/api/v1/health/live` returns `{"status":"ok"}`.

## 3. The website app

Add a second Node.js app and upload `vomt-web.zip`.

| Setting          | Value                                                |
| ---------------- | ---------------------------------------------------- |
| Application type | Next.js                                              |
| Node.js version  | 22 (or 20)                                           |
| Package manager  | npm                                                  |
| Build command    | `npm run build` (prebuilt: it only prints a message) |
| Output directory | `.next`                                              |
| Start command    | `npm start`                                          |

| Variable           | Value                                                                        |
| ------------------ | ---------------------------------------------------------------------------- |
| `NODE_ENV`         | `production`                                                                 |
| `VOP_API_UPSTREAM` | `https://vomt-api.your-domain.com/api/v1` (the API app, including `/api/v1`) |

Check: `https://vomt.your-domain.com/api/v1/health/live` returns `{"status":"ok"}` (that call went
through the website to the API), then sign in at `/sign-in`.

## 4. Supabase

Supabase → **Authentication → URL Configuration**: add the website address as the Site URL and as a
redirect URL.

## Notes

- **Uploaded files** live in `VOP_LOCAL_STORAGE_DIR` on the API app's disk. Keep it outside the app
  folder so a re-upload of the app doesn't delete them, and include it in the account's backups.
- **Updating:** run the build again and re-upload the zip (Hostinger reinstalls and restarts). The
  database schema is unchanged by this; new SQL migrations under `apps/api/prisma/sql/` are applied
  to Supabase from the developer machine as usual.
- **Not on shared hosting:** Redis (SLA reminder jobs) and ClamAV (malware scan, `mock` here). For
  those, use a Hostinger VPS with the Docker images in `infra/docker`.
