# HFCL InfoSec requirements: VOMT on AWS

Source: HFCL InfoSec review of the VOMT migration (EY cloud to the HFCL AWS account). HFCL says
**every point must be met, with no exceptions** (rec. 27). This file tracks each point against the
current code.

**Scope for now:** keep the existing stack and components (Next.js, NestJS, PostgreSQL, Redis,
S3-compatible storage, ClamAV, Helm, Terraform). Points that need AWS services, such as the landing
zone, WAF, EKS controls, CloudTrail and the SIEM, are recorded here and delivered in the AWS
deployment phase. The code must not block them.

## Target environment (from InfoSec's understanding)

- **Hosting:** an HFCL-controlled AWS account, on EKS across multiple AZs. Production, UAT and dev are kept separate.
- **Data and storage:** RDS PostgreSQL, S3 for documents, Redis for caching. Containers and databases sit in private subnets.
- **Network edge:** traffic arrives over HTTPS, through AWS WAF and then an ALB.
- **Users:** internal users sign in with HFCL Entra ID SSO and MFA. External users (FCU agencies, EY support) come in as Entra ID guests.
- **Integrations:** SAP, Legality (e-sign), IDfy (PAN), EY Nexus (GST, bank, MSME), Digi KYC, FCU agencies and email.
- **Logging:** logs go to CloudWatch, then on to the HFCL SIEM/SOC.
- **Clients:** a responsive web app on desktop and mobile browsers. There is no native app.
- **Planned new features:** parallel approvals, enhanced validations, materiality assessment, vendor categorisation and mobile browser access.

## Status legend

- ✅ **Met:** done in code.
- 🟡 **Partial:** some of it is done, and the gap is stated.
- ❌ **Gap:** an application change is needed.
- ☁️ **AWS phase:** an infrastructure or platform control, delivered at AWS deployment.
- 📋 **Process:** an HFCL or operations process; we provide the evidence or hooks.

## Register

| #   | Requirement (summary)                                                                                               | Status  | Current state / what's needed                                                                                                                                                                                                                                   |
| --- | ------------------------------------------------------------------------------------------------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | HFCL AWS landing zone; prod, UAT and dev segregated with no cross-env connectivity                                  | ☁️      | Helm values are per environment and `infra/terraform/aws` is a scaffold. Needs separate accounts or VPCs per environment. Config is env-only, with no hardcoded tenant or URL (already a rule).                                                                 |
| 2   | WAF in front: OWASP rules, IP reputation, bot control, rate limits, geo restriction                                 | ☁️ / 🟡 | WAF and ALB come at AWS deployment. App-level rate limiting (Nest throttler) and login brute-force protection already exist.                                                                                                                                    |
| 3   | Private subnets; inbound and outbound limited to approved destinations and ports                                    | ☁️ / 🟡 | The Helm chart has a default-deny NetworkPolicy with explicit allows. VPC, subnets and egress rules (NAT or proxy allow-list) come at AWS deployment.                                                                                                           |
| 4   | SAST, DAST, SCA, API testing and pen test; authn, authz, input validation and rate limiting enforced                | 🟡      | CI runs Semgrep (SAST), Trivy, a ZAP baseline (DAST) and gitleaks. There is deny-by-default RBAC, IDOR checks, zod validation on every body, and throttling. Still needed: an API security test and a pen test before go-live.                                  |
| 5   | EKS: image scanning, runtime protection, K8s audit logs, workload identity, network policies                        | ☁️ / 🟡 | The chart runs as non-root, with a read-only root filesystem, dropped capabilities, seccomp and NetworkPolicy, and CI uses Trivy. Still needed: ECR scanning, GuardDuty EKS runtime, control-plane audit logs, and IRSA or Pod Identity instead of static keys. |
| 6   | RDS, Redis and S3: encryption, least privilege, no internet exposure, audit logging                                 | ☁️ / 🟡 | The audit table is append-only, and the app DB role cannot UPDATE or DELETE it. Still needed: KMS at rest, TLS to RDS and Redis, Redis AUTH, S3 Block Public Access and bucket policies, and pgaudit.                                                           |
| 7   | Classify, encrypt and mask PAN, bank, KYC and documents; define retention and deletion                              | 🟡      | Envelope field encryption plus blind indexes, and masking in the UI, API and logs, are in place. ❌ Data classification labels, and a retention and deletion policy with a purge job, are still missing.                                                        |
| 8   | CloudTrail, WAF, ALB, EKS, app, API, auth and DB security logs sent to the HFCL SOC                                 | ☁️ / 🟡 | The app writes pino JSON logs with correlation ids, and auth events are audited. Still needed: CloudWatch shipping and a SIEM integration, plus an agreed event schema.                                                                                         |
| 9   | Integrations follow HFCL API standards; evaluate the enterprise API gateway; restrict egress                        | 🟡      | The adapter pattern for every provider, with mock and stub adapters, already exists. Still needed: auth and logging per integration, and egress through the approved gateway or proxy.                                                                          |
| 10  | **Maker-checker** for changes to bank, PAN, GST and payment info; tamper-resistant audit                            | ❌      | The hash-chained audit log already exists. There is no maker-checker flow for changing material vendor fields after onboarding. This is the "change-request re-approval" that was deferred in Phase 5.                                                          |
| 11  | Malware scan before use, file-type limits, upload limits, quarantine, secure access                                 | ✅ / 🟡 | ClamAV runs before storage, so infected files are never stored. There is magic-byte validation, a `VOP_MAX_UPLOAD_MB` limit, opaque storage keys and audited download. Still needed: an explicit quarantine bucket or prefix in S3 for the AWS layout.          |
| 12  | Vulnerability and patch management; critical and high findings fixed before prod                                    | 📋 / 🟡 | Trivy runs in CI. Still needed: fail the build on CRITICAL or HIGH findings, and take part in the HFCL patch cycle.                                                                                                                                             |
| 13  | CI/CD security: code, dependency, secret and container scans; controlled prod deploys                               | 🟡      | The scans are in CI. Still needed: gated production deploys with approvals and protected environments, and signed images.                                                                                                                                       |
| 14  | Data migration EY to HFCL: secure transfer, integrity checks, reconciliation, revoke EY access, confirm EY deletion | 📋 / ❌ | Still needed: a migration runbook and scripts (checksums and record counts), the hash-chain verify after import, and the deletion certificate from EY.                                                                                                          |
| 15  | Backup and DR aligned to HFCL BCP; RPO and RTO approved and tested                                                  | 🟡      | `docs/runbooks/backup-restore.md` sets RPO 15 min and RTO 2 h, with PITR and a quarterly drill. The business has to approve these numbers and a test has to run on AWS.                                                                                         |
| 16  | **SSO only, using SAML**                                                                                            | ❌      | SAML exists (`saml.service.ts`) but is optional, and the app also has OIDC, local login and a Supabase driver. Still needed: SAML with Entra ID as the only production method, and OIDC, local and Supabase turned off by config in prod.                       |
| 17  | **IdP- and SP-initiated** SSO                                                                                       | 🟡      | SP-initiated flow exists. Still needed: IdP-initiated (unsolicited response), with replay protection on the assertion ID, audience, recipient and NotOnOrAfter.                                                                                                 |
| 18  | **No direct login** that bypasses SSO                                                                               | 🟡      | `VOP_LOCAL_LOGIN_ENABLED` defaults to false. Still needed: config refuses `true` when NODE_ENV=production, and the UI hides the form.                                                                                                                           |
| 19  | Access only for users with an Active Directory identity                                                             | 🟡      | JIT provisioning comes from the IdP. Still needed: reject any login whose identity isn't from the HFCL Entra tenant. External FCU and EY users enter as Entra guests, and self-registration is turned off in prod.                                              |
| 20  | Access only from **HFCL hybrid-joined devices**                                                                     | ☁️ / 📋 | This is enforced by Entra Conditional Access (compliant or hybrid-joined device) on the app registration. The app trusts the SAML assertion.                                                                                                                    |
| 21  | **SCIM** provisioning and deprovisioning from Entra ID                                                              | ❌      | This was designed and deferred in Phase 1. Still needed: a SCIM 2.0 `/scim/v2/Users` (and Groups) endpoint with bearer-token auth, where disable kills sessions immediately.                                                                                    |
| 22  | Privileged access (servers, app, DB, K8s, AWS) through PAM / CyberArk, with logging                                 | 📋 / ☁️ | No shared admin credentials are used. Still needed: app admin roles mapped to Entra groups governed by PAM.                                                                                                                                                     |
| 23  | Periodic access recertification; revoke at once on role change or exit                                              | 🟡      | Role expiry and escalation exist. Still needed: a recertification campaign or report (designed and deferred), with SCIM (21) handling instant revoke.                                                                                                           |
| 24  | Application service accounts onboarded to PAM                                                                       | 📋      | The DB, Redis and S3 credentials come from the SecretsProvider, so they can be rotated from the vault. Still needed: point it at AWS Secrets Manager or the CyberArk-backed store.                                                                              |
| 25  | **Restrict document and data download for remote users**                                                            | ❌      | Downloads are permission-gated and audited, but nothing tells remote users apart from others. Still needed: a policy input saying the user is remote (from an IdP claim or network zone), and blocking download or export for them.                             |
| 26  | **View-only by default**; download only on need-to-know with authorisation                                          | ❌      | Today `DocumentDownload` returns `Content-Disposition: attachment`. Still needed: a separate `DocumentView` permission (inline, no-store, watermark), with `DocumentDownload` granted by exception. CSV and other exports follow the same rule.                 |
| 27  | All recommendations fully adhered to                                                                                | 📋      | Tracked in this register. Every ❌ must be closed before production.                                                                                                                                                                                            |

## Application gaps to build (existing stack)

These are the ❌ and 🟡 items the code can close now, without any AWS dependency.

1. **SAML-only production auth** (16, 17, 18, 19): IdP-initiated plus SP-initiated SAML. Local, OIDC and Supabase login cannot be turned on in prod, and the tenant is checked.
2. **View-only documents and a download policy** (25, 26): a `DocumentView` permission with an inline viewer and no-store. Download and export need explicit permission, and are blocked for remote users.
3. **Maker-checker for material vendor data** (10): a change request on bank, PAN, GST or payment fields needs approval by a different user before it takes effect, and is audited.
4. **SCIM 2.0** (21) and an **access recertification** report (23).
5. **Retention and deletion policy** plus a purge job, and data classification tags (7).
6. **Migration toolkit** (14): import with checksums and reconciliation reports.
7. **CI gate**: fail the build on CRITICAL or HIGH vulnerabilities, and gate production deploys (12, 13).

## Build rules from now on

- Every new feature is checked against this register, and its row is updated here.
- No new login path. Anything auth-related assumes Entra ID SAML is the only production identity source.
- Any new document or data output (file, CSV, PDF, report) is **view-first**: download sits behind its own permission and the remote-user rule.
- Any edit to bank, PAN, GST or payment data after onboarding goes through maker-checker.
- Any new outbound integration goes through a provider adapter, so egress can be routed through the HFCL gateway or proxy.
