# CLAUDE.md — VOP working notes

Running context for future sessions. Keep this current: stack, commands, conventions, decisions.

## What this is

Enterprise **Vendor Onboarding Platform (VOP)** — security-first, cloud-agnostic (on-prem first),
multi-entity (one platform for every company in the group, e.g. Hero FinCorp and Hero Housing Finance; ADR-0008). Built to pass InfoSec review / VAPT / audit. Full spec in `docs/BUILD_PROMPT.md`.
A lean reference prototype lives outside this repo at `../VOMT` — its `src/shared/*` domain logic
(risk, workflow, schema, PAN/GST/IFSC validation) is being ported into `packages/shared`.

## Stack

- **Backend:** TypeScript + NestJS 10 (`apps/api`), REST under `/api/v1`, OpenAPI 3 from decorators.
- **Frontend:** Next.js 14 + TypeScript (`apps/web`).
- **Shared:** `packages/shared` (types, Zod schemas, domain model), `packages/config` (typed env).
- **DB:** PostgreSQL 15 via Prisma. Migrations version-controlled. ULID ids in URLs (no sequential ids).
- **Cache/queue:** Redis + BullMQ.
- **Auth:** OIDC (Entra ID; Keycloak broker in dev) + SAML 2.0. Sessions = httpOnly cookies.
- **Providers (adapter pattern, chosen by env):** storage, secrets, email, sms, queue, scan, key, verification.
- **Observability:** pino JSON logs + correlation ids; OpenTelemetry.

## Monorepo layout

```
apps/api            NestJS API
apps/web            Next.js web
packages/shared     types, zod schemas, domain model (roles, permissions, validation)
packages/config     typed, validated env loading (zod)
infra/docker        Dockerfiles + docker-compose (postgres, redis, minio, clamav, mailpit, keycloak, vault)
infra/helm          (Phase 6)
infra/terraform     azure/ aws/ gcp/ (Phase 6)
docs/adr            architecture decision records
docs/security       SECURITY_CONTROLS.md, threat model (Phase 6)
docs/runbooks       operational runbooks
```

## Commands

Tooling: Node 24 (22 also works), pnpm via Corepack. Docker for the local stack.

```bash
corepack enable pnpm        # one-time: makes pnpm available (ships with Node)
pnpm install                # install all workspaces
pnpm compose:up             # start postgres/redis/minio/clamav/mailpit/keycloak/vault
pnpm --filter @vop/api prisma:migrate   # apply migrations
pnpm --filter @vop/api prisma:seed      # seed roles/permissions + demo users (fake data)
pnpm dev                    # run api + web in watch mode
pnpm build                  # build all
pnpm lint                   # eslint (flat config at repo root)
pnpm typecheck              # tsc --noEmit per package
pnpm test                   # unit tests (jest)
pnpm test:cov               # with coverage (DoD: >=80% domain/services; 100% negative authz tests)
pnpm format                 # prettier write
```

Copy `.env.example` to `.env` before running. Never commit `.env`.

## HFCL InfoSec requirements (mandatory)

HFCL InfoSec's 27 recommendations for hosting VOMT on HFCL AWS must be met with no exceptions. The
register and gap list are in `docs/security/HFCL_INFOSEC_REQUIREMENTS.md`. Check every change against it. In short:

- **Auth:** SAML via Entra ID is the only production login, with IdP- and SP-initiated flows. There is no direct login, and SCIM provisions users.
- **Documents and exports:** view-only by default. Download needs its own permission and is blocked for remote users.
- **Material data:** bank, PAN, GST and payment edits need maker-checker.
- **Uploads:** malware-scanned and quarantined before use.

Build on the existing stack for now. AWS-specific controls (WAF, EKS, CloudTrail, SIEM) come at deployment.

## Conventions

- **No hardcoded** secrets/URLs/tenant ids/credentials — everything via `packages/config` (env) or SecretsProvider.
- **Never invent external API contracts.** Verification providers = interface + mock; real adapters are marked stubs with TODOs.
- **Deny-by-default authorization** on every endpoint (central guard). UI hiding is never the control.
- **Multi-entity (ADR-0008).** The browser sends the company as `X-VOP-Entity`; `SessionGuard`
  resolves it (refuses one the user can't use) and computes roles for that company. A Prisma
  middleware (`prisma/entity-scope.ts`) adds the company to every query on `Case`, case-owned tables
  and team master/directory. **New case-owned model?** Add it to `CASE_OWNED_MODELS` (and a model
  with its own `entityId` to `ENTITY_MODELS`), or it is not scoped. Group-wide roles (super admin,
  platform admin, auditor) live on `users.roles`; all other roles are in `user_entity_role`.
  Prove isolation with `corepack pnpm --filter @vop/api check:isolation`.
- **Schema changes:** the dev DB has drift, so never run `prisma db push` (it wants to drop live
  columns). Write an additive, idempotent SQL file under `apps/api/prisma/sql/` and apply it with
  `prisma db execute --file <file> --schema prisma/schema.prisma`, then `prisma generate`.
- **Object-level authz** everywhere (IDOR). Every guard has negative tests.
- **Audit** every sensitive action (see `apps/api/src/audit`). Audit table is append-only + hash-chained; app DB role cannot UPDATE/DELETE it.
- **Field encryption** (envelope, via KeyProvider) for PAN, bank account, personal identifiers. Blind index/hash for searchable encrypted fields.
- **Mask** sensitive data in UI, APIs, logs, exports by default. No PII/secrets in logs (redaction layer + test).
- Package names: `@vop/api`, `@vop/web`, `@vop/shared`, `@vop/config`.
- Conventional Commits (commitlint). Pre-commit: prettier + gitleaks. Pre-push/CI: lint, typecheck, tests, SAST, SCA, image/IaC scan.

## Decisions (see docs/adr for full records)

- ADR-0001 Stack & monorepo: TypeScript/NestJS + Next.js, pnpm + Turborepo.
- ADR-0002 Cloud-agnostic adapter pattern via NestJS DI; on-prem adapters first.
- ADR-0003 DB = PostgreSQL + Prisma; ULID ids; portability caveats.
- ADR-0004 Config = zod-validated env; secrets via SecretsProvider (Vault on-prem).
- ADR-0005 Audit log = append-only + hash chain; least-privilege DB role.
- ADR-0006 Field encryption = envelope (AES-256-GCM) + blind index (HMAC).
- ADR-0007 Security-standard mapping: ISO 27001 + CERT-In + OWASP ASVS L2 + DPDP 2023.
- ADR-0008 Multi-entity: one app + one DB; every case belongs to an entity; access enforced centrally.

## Phase status

- **Multi-entity (group companies):** 🚧 on `feat/multi-entity` (ADR-0008). `entity` +
  `user_entity_role` tables, `case.entity_id` (existing data backfilled to HFCL via
  `apps/api/prisma/sql/0001-multi-entity.sql`), per-company team master/directory, company switcher
  in the web header, per-company role management, Companies admin page. Entities seeded: HFCL (Hero
  FinCorp, domain `vop.local` for dev) and HHFL (Hero Housing Finance, no domain yet). One shared
  `VOMT-NNNNNN` case series. _Not yet:_ combined all-companies view for group roles, per-company
  categories/workflows, Postgres RLS, per-company keys, a self-service access-request form (requests
  still come from JIT/admin).

- **White-label branding (2026-12):** one brand per installation, managed by the product admin
  only (`branding:manage`, held by platform_admin and super_admin) at `/admin/branding`.
  - **Settings:** name, colours, font, sign-in page, dashboard text, email identity, domain and
    support link. Schema and defaults (the Hero FinCorp theme) are in
    `packages/shared/src/branding.ts`.
  - **Storage:** table `platform_branding` (`sql/0018`): settings JSON plus the logo, favicon and
    sign-in image as bytea. Images are PNG/JPG only (no SVG), size-limited and malware-scanned.
  - **API:** `apps/api/src/branding`. Reading is public (the sign-in page needs it); every change
    is audited. Notification emails use the brand via `BrandingService.emailHtml`/`sender`.
  - **Web:** `BrandingProvider` applies the brand as `--brand-*` CSS variables; a pre-paint script
    in the root layout prevents a colour flash. All tokens in `globals.css` (`--accent`, etc.)
    derive from it. The theme lives in `app/theme.css`.
  - **Default theme:** HFCL's official palette: Deep Green #174035 (primary and sidebar), Fresh
    Green #47EE40 (active item, progress, charts), Pale Green #EDFFE8 (`tintColor`) and Vibrant
    Orange #FA4616 (secondary).
  - **Banner image:** `bannerImage` (`sql/0019`) replaces the dashboard illustration, e.g. with the
    head-office photo.
  - **Density:** `app/theme-density.css` holds sizes only. The dashboard fits a 1920x920 screen
    with no scrolling.
  - **Fonts:** self-hosted via next/font (`app/fonts.ts`), so no runtime font-server calls.
  - **Shell:** a dark sidebar becomes a drawer under 1024px (`lib/nav.ts`). The header has a
    case/vendor search (`GET /cases?search=`) and a notifications bell.
  - **Dashboard data:** `/stats/dashboard` also returns `pipeline` and `weekly`.
  - **Proof:** `corepack pnpm --filter @vop/api check:branding`.

- **Case page (proposer / full view):** `components/CaseOverview.tsx` (vendor banner, progress steps,
  side column with the next action, timeline and quick info) and `ParallelReview.tsx` (review
  workflow cards, also on reviewer screens). Styles in `app/theme-case.css`. `GET /cases/:id` returns
  `proposerName` and `actorName` on each activity.

- **Agency details + dropdown master (Vendor Collection):** the questionnaire asks a
  `vendor_collection` case for agency details (loan product, buckets, products as multi-selects;
  related to Hero group (required), appointed for, additional/replacement, free-text reason,
  targets, locations, other business). Columns `case_general.agency_*` (`sql/0020`). Dropdown
  options live in `dropdown_option` (lists named in `packages/shared/src/agency.ts`), managed at
  `/admin/dropdowns` (`settings:manage`, audited). The business's values (Product_Loan, Bucket, Product,
  AGENCY_APPOINTED) are loaded by `sql/0029`, which deactivates the earlier sample values. Values are never renamed or deleted: retire an
  option by deactivating it. A second card, "Infrastructure of agency" (`sql/0021`), records
  manpower (managers, telecallers, collectors, back office), computers, telephone lines, fax and
  vehicles as whole numbers, plus whether the agency can invest further in our systems. A third card, "DCA analysis" (`sql/0022`),
  records the visit findings: person met, staying since, rented / self-owned, permanent address,
  and the DCA's organisation structure and collection process. A fourth card, "Product-wise DCA's
  performance and deficiency indicators" (`sql/0023`), is a grid of whole-number percentages:
  efficiency, settlement and turnover rates by bucket 1-2, 3-6, 6-12 and 12+. After Agency details, a
  required grid "Reference given by agency", in its own case-owned table `case_agency_reference` (`sql/0024`):
  at least one row of name, occupation, company name, phone no. and feedback, all filled. Its
  trail keys are `ar.<n>.<field>`. These cases have no trade references (the form hides them, the server stores none and does
  not require two). The intake form has 5 steps: Management & references was merged into Questionnaire. The server checks every value against the master
  (`DropdownsService.assertAgency`); a resubmitted case may keep a retired value.

- **Evaluation Card (Vendor Collection only):** on submit a `vendor_collection` case goes only to
  Evaluation Card (`case.stage = 'evaluation'`, table `case_evaluation`, `sql/0025`; role
  `evaluation`, per company). The approver opens `/cases/new?id=…&view=evaluation`, the read-only
  Review & submit view, and either approves (the case goes to SCM) or sends it back with a
  required remark (no reject). Approve sends it to SCM. On resubmit it returns to Evaluation Card. `categoryHasEvaluation`
  in `packages/shared/src/stages.ts`. Demo login: `node apps/api/scripts/create-evaluator.cjs`
  (`evaluation@vop.local`). Proof: `corepack pnpm --filter @vop/api check:evaluation`.

- **SCM Approval and Feedback (Vendor Collection only):** runs after Evaluation Card approves and
  before RCM (`case.stage = 'scm'`, table `case_scm`, `sql/0027`; role `scm`, per
  company). Its page (`view=scm`) shows only a summary, the remark box and the two decisions; "View
  case details" opens the full read-only request. Approve (the case goes to RCM) or send back
  (the proposer's resubmission returns straight to SCM, not to Evaluation Card); both need a remark,
  and there is no reject. The gates share `gateDecision` in
  `cases.service.ts` and `GATE_STAGES` in `stages.ts`; the case response lists them in `gateStages`.
  Reopening a case closed at a gate returns it to that gate. Cases Evaluation Card approved before
  SCM existed have no `case_scm` row and skip it. Demo login: `node apps/api/scripts/create-scm.cjs`
  (`scm@vop.local`). Proof: `check:evaluation` covers all three gates.

- **RCM Approval (Vendor Collection only):** the third gate, after SCM and before the parallel
  reviews (`case.stage = 'rcm'`, table `case_rcm`, `sql/0030`; role `rcm`, per company). It works
  exactly like SCM (`view=rcm`, a remark for both decisions, send back returns straight to RCM, no
  reject). Approve opens the parallel reviews. Gate order is generic: `GATE_STAGES`, `nextGate` and
  `gatesOf` in `stages.ts`; a case SCM approved before RCM existed has no `case_rcm` row and skips
  it. Demo login: `node apps/api/scripts/create-rcm.cjs` (`rcm@vop.local`).

- **Collection agency order after RCM (no Legal in parallel):** FCU DD (with InfoSec in parallel
  when flagged), then the steps EY DD, NCM Approval, Legal, then SAP; no Operation.
  `activeReviewStages(..., agency)` and `stageSequence(foreign, agency)` in `stages.ts`; a stage
  is a step if it is in the case's own sequence, so Legal is a step only for agencies.
  - **EY DD** (`case.stage = 'ey'`, table `case_ey`, `sql/0031`; role `ey`): uploads the EY report
    (`ey_dd_report`, malware-scanned) on the case page, then approves (needs the report), sends
    back or rejects.
  - **NCM Approval** (`case.stage = 'ncm'`, table `case_ncm`; role `ncm`): the SCM/RCM short page
    (`view=ncm`), remark for both, no reject (`REMARK_ONLY_STAGES`).
  - **Legal** as a step: opens `awaiting_draft` when the agreement is signed manually and no draft
    was sent yet; its queue takes `stage in (review, legal)`.
  - Send-backs return straight to the step. Demo logins: `node apps/api/scripts/create-ey-ncm.cjs`
    (`ey@vop.local`, `ncm@vop.local`). Proof: `check:evaluation` walks the whole flow.

- **PAN verification (IDfy, async):** the PAN is verified together with the holder's name and date
  of birth / incorporation, only on the Verify PAN button. `POST /verification/pan` starts the check
  and `GET /verification/pan/:id` is polled for the result (`verification/pan-check.service.ts`,
  `idfy-pan.client.ts`; env `VOP_IDFY_*`). Each request is a row in `pan_verification` (`sql/0026`):
  encrypted inputs and response, times, status. Statuses: Not Initiated, In Progress, Verified,
  Partially Matched, Failed. Only Verified unlocks the form, and `PATCH /cases/:id` refuses a case
  whose PAN, name and date were not verified together. A partial unique index blocks a second
  request while one is running. EY Nexus now serves only GST, bank, MSME and GSTINs-by-PAN.
  _TODO:_ IDfy's result field names are unconfirmed (`parsePanTask`); an unknown reply is "Failed".
  Proof: `corepack pnpm --filter @vop/api check:pan` (fake IDfy server).

- **Operation runs before SAP, not in parallel:** the parallel reviews are InfoSec (if flagged), FCU
  and Legal (collection agencies differ, see above). Then the case runs its sequential steps (`stageSequence` in
  `packages/shared/src/stages.ts`): Operation (`case.stage = 'operation'`),
  then SAP. Foreign vendors skip FCU and Operation.

- **Draft agreement (manual signature):** when the proposer picks a manually signed agreement, the
  case still submits and the other reviews start in parallel, but Legal's row is `awaiting_draft`
  (`AWAITING_DRAFT` in `cases.service.ts`), so it is not in the Legal queue. The proposer uploads
  `draft_agreement` files on the case page (`DraftAgreementTask`) and sends them
  (`POST /cases/:id/draft-agreement/submit`, owner only, needs a clean file). Legal then reviews.
  The case list flags `draftAgreementDue`. Proof: `corepack pnpm --filter @vop/api check:draft-agreement`.

- **Agreement execution (after Legal approves):** module `apps/api/src/agreement`, table
  `case_agreement` (`sql/0015`). It runs alongside the remaining steps, and SAP confirmation waits
  until it is signed (`assertReadyForSap`, called from the SAP decision endpoint). The Legal
  approval hook is in `cases.controller.ts`.
  - **Manual:** the proposer uploads `signed_agreement` files and submits them
    (`POST /cases/:id/agreement/submit`).
  - **Digital:** e-sign goes to 3 signers: the vendor signatory, the proposer and the Legal
    approver. It uses the `ESIGN_PROVIDER` adapter: a mock in dev and `NotImplementedESign` as a
    stub. Progress is polled when the case is viewed. When everyone has signed, the signed PDF is
    stored as `signed_agreement`. Remind (pending signers, 1/min) and re-trigger (expired, declined
    or failed; voids the old envelope) are allowed for the proposer, Legal and admin.
  - **Mock markers:** a vendor name containing "expire" makes the link expire after a minute, and
    "decline" makes the vendor decline.
  - **UI:** `AgreementExecution`. Proof: `corepack pnpm --filter @vop/api check:agreement`.
- **FCU vendors (agencies):** FCU's "Overall findings" records the process owner (signed-in FCU
  user), initiation date and who conducts the address checks: in-house (each "Yes" needs a proof,
  doc types `fcu_residential_proof` / `fcu_office_proof`) or an FCU vendor agency. Handing off
  (`POST /cases/:id/fcu/handoff`) makes the case visible to that agency's users (role `fcu_vendor`,
  `users.fcu_agency_id`), who answer the two checks with proofs at `/fcu-agency/:id`; FCU then
  approves. Agencies are per company (`fcu_agency`, `sql/0013`), managed at `/admin/fcu-vendors`.
  Agencies cover one state (`fcu_agency.state`, `sql/0014`); hand-off picks the vendor's state
  (pre-filled from the case's address state, else the GSTIN state code; `vendorStateOf` in
  `packages/shared/src/india.ts`), then an agency in that state, whose email fills in.
  Module `apps/api/src/fcu`. `node apps/api/scripts/create-fcu-vendor.cjs` seeds one dummy agency
  per state per company (example.com emails) and the demo login (`fcuvendor@vop.local`, Demo FCU
  Agency, Karnataka, HFCL).

- **Phase 0 (Foundation):** ✅ done — committed on `master` (scaffold, providers, config, Prisma base schema, audit, health, docker-compose, CI, ADRs).
- **Phase 1 (Identity & Access):** ✅ done, merged to `master` — local + OIDC/SAML auth with JIT provisioning, self-registration + manager approval (SoD + expiry/escalation), deny-by-default RBAC guard with IDOR + negative tests, DB-backed sessions, brute-force protection, user-admin + web console.
- **Phase 2 (Master data & workflow engine):** ✅ done on `feat/phase-2-workflow`. Data-driven, versioned **workflow engine** (`packages/shared/workflow.ts` — tier routing, SLA business-day math, transition validation, evidence gate); vendor **categories** master data + admin API; **versioned workflow** admin API (draft → publish → archive, immutable published versions, stage-level permissions) with live route-preview; **BullMQ SLA/escalation jobs** (`apps/api/src/jobs`, gated by `VOP_JOBS_ENABLED`, repeatable sweep + manual `/maintenance/sweep`); **web designer UI** (categories admin, workflows list, per-workflow stage editor + route preview). Seed: 10 categories + published `standard-vendor` v1. Repo lives at `C:\dev\vop` (off OneDrive). **83 unit tests pass**; live-demoed. _Deferred (minor): per-entity-type field config — entity types remain the shared enum for now._
- **Phase 3 (Vendor onboarding):** ✅ done on `feat/phase-3-onboarding` (ready to merge). Risk model + Case data model (encrypted PAN/bank + blind indexes); **case lifecycle** — proposer raises a case, server-side risk tiering, duplicate detection, due-diligence checklist, workflow execution via the engine with stage-ownership + evidence gate + audit; **proposer intake form + case queue/detail web UI**; **document upload** — magic-byte validation + malware scan (ScanProvider; infected files never stored) + SHA-256 + opaque-key storage + audited streaming download. **95 unit tests**; live-demoed (case → approved; upload clean/spoofed/EICAR). **Scope decision (user):** external **vendor invite + OTP portal deferred** — the proposer fills all vendor details in-app. Added a `mock` scan driver for offline dev.
- **Phase 4 (Validations & risk):** ✅ done on `feat/phase-4-validations` (ready to merge). Shared `name-match` (normalize + Jaccard/Levenshtein + verdict) and `red-flags` (cross-checks + configurable rules engine). `VerificationService` + `CaseVerification` model: runs the (mock) PAN/GST/bank providers with retry/backoff (outage → pending, never blocks), computes name-match + cross-checks, assembles the red-flag context (employee email/bank matches, shared bank account across cases), evaluates red flags, feeds registry signals back into the risk model to **re-tier server-side**, and sets `reviewRequired`. Endpoints: `POST /cases/:id/verify`, `GET /cases/:id/verification`, `GET /review-queue`. Web: verification panel on the case + a manual review queue. **108 tests**; live-demoed (re-tier, name match, GSTIN check-digit → review, shared-bank red flag, review queue). Real aggregator adapter still a marked stub (needs vendor API docs — deferred).
- **Phase 5 (Audit, reporting & lifecycle):** ✅ done on `feat/phase-5-audit-lifecycle`. Auditor UI over the hash-chained log (`GET /audit` search, `/audit/verify` tamper check, `/audit/export.csv` — the export is audited); dashboards (`/stats/dashboard` pipeline/tier/overdue/review, scoped) + web dashboard with KPIs and a bar chart; **vendor lifecycle** — idempotent **ERP activation stub** fired on approval, in-app + email **notifications**, and **block/reactivate** with reason+audit+notify; `Notification` model + `/notifications`. 108 tests; web preview runs via `.claude/launch.json` (corepack). _Deferred (lighter): change-request re-approval for material fields + periodic re-validation._
- **Phase 6 (Hardening & deployment):** ✅ done, merged to `master`. **Chunk A** — hardened **Helm chart** (`infra/helm/vop`): non-root + read-only rootfs + dropped caps + seccomp RuntimeDefault, HPA, PDB, default-deny NetworkPolicy with explicit allows, secrets via pre-created `vop-secrets` (`existingSecret`, never in chart), pre-upgrade `prisma migrate deploy` Job. **Chunk B** — **Terraform**: on-prem module (`infra/terraform/onprem` — namespace with PSA `restricted` + `helm_release` on the local chart; `vop-secrets`/`vop-tls` created out-of-band via external-secrets/cert-manager, never in state) + azure/aws/gcp/modules README scaffolds (India residency). **STRIDE threat model** (`docs/security/THREAT_MODEL.md`); **runbooks** `backup-restore.md` (RPO 15m/RTO 2h, PITR, KEK DR, quarterly drill) + `incident-response.md` (CERT-In 6h, DPDP, evidence handling); **k6 perf test** (`perf/k6/onboarding.js`, 500 VUs / p95<500ms thresholds) + `performance.md`; **admin & user guides** (`docs/guides`); `SECURITY_CONTROLS.md` Phase-6 rows flipped to ✅. Prettier ignores Helm templates (Go-templated YAML). _Deferred (ADR assumptions): real verification aggregator adapter (needs sandbox creds); signed images/SLSA; HSM-backed KEK._

## Phase 1 notes

- **Verification on Windows/OneDrive:** OneDrive syncs `node_modules` and corrupts it (conflict-copy files, missing `@jest/core/build/cli`), so `jest` fails in-place though `tsc` works. Run tests from a copy outside OneDrive (e.g. `%TEMP%\vop-verify`) — or, better, move the repo out of OneDrive. This is an environment issue, not a code issue.
- Local break-glass login is gated by `VOP_LOCAL_LOGIN_ENABLED`; seed a password via `VOP_SEED_ADMIN_PASSWORD` (never hardcoded). SSO is the norm.
- SCIM 2.0 provisioning and access-recertification campaigns are designed but implemented later.

## Known local caveats

- **Windows + `next build`:** the `output: 'standalone'` step creates symlinks and fails with
  `EPERM` on Windows without Developer Mode (worse under OneDrive). Compilation/type-checking
  succeed; only the standalone copy fails. It works on Linux (the Docker image build and CI on
  ubuntu). To build the web app locally on Windows, enable Developer Mode or build in WSL/Docker.
- **pnpm via Corepack shim:** `corepack enable pnpm` needs admin to write the Node shim. Without
  it, run pnpm as `corepack pnpm <cmd>`. `turbo` shells out to `pnpm`, so the turbo-based root
  scripts (`pnpm build`, `pnpm test`) need `pnpm` on PATH — otherwise run per package with
  `corepack pnpm --filter <pkg> <script>`.

## Deferred / open (confirm before the relevant phase)

- Real verification aggregator + sandbox creds → before Phase 4.
- ERP target + payload → before Phase 5.
- Exact spend-band thresholds/approvers → before Phase 2 seed.
- Break-glass local-login policy specifics.

## Graphify Usage Rules

- Always use Graphify to understand the project architecture and code relationships before making significant code changes.
- Use Graphify to identify dependencies, impacted components, and related files.
- Before modifying existing functionality, inspect the relevant dependency graph.
- After significant changes, refresh or update the Graphify knowledge graph if supported.
- Avoid rebuilding or analyzing the entire graph unnecessarily.
- Use Graphify alongside normal code inspection and testing.
