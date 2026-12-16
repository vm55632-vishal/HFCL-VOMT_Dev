'use client';

import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '../lib/api';
import { Icon } from './icons';
import DocLink from './DocLink';
import { useModalBehavior } from './useModalBehavior';
import { Card, Field, Group, titleCase, toneOf, type VendorDetailsData } from './DetailParts';
import { TEAM_GROUPS } from '../lib/team-structure';
import {
  ADDRESS_OWNERSHIP_LABELS,
  AGENCY_FIELD_LABELS as AGENCY,
  AGENCY_INFRA_COUNTS,
  AGENCY_INFRA_LABELS,
  AGENCY_INVEST_LABEL,
  AGENCY_DCA_FIELDS,
  AGENCY_DCA_LABELS,
  AGENCY_PERF_FIELDS,
  AGENCY_PERF_LABELS,
  AGENCY_PERF_TITLE,
  categoryHasAgencyDetails,
  referencesTitle,
  AGENCY_REFERENCE_FIELDS,
  AGENCY_REFERENCE_LABELS,
  AGENCY_REFERENCES_TITLE,
  CONSTITUTION_LABELS,
  MANAGEMENT,
  PERSON_FIELD_LABELS,
  isConstitution,
  type AddressOwnership,
  type ManagementRole,
} from '@vop/shared';

// Re-exported so existing imports (`import VendorDetailsModal, { type VendorDetailsData }`) keep working.
export type { VendorDetailsData };

export interface ModalDoc {
  id: string;
  docType: string;
  filename: string;
  status: string;
  version: number;
  createdAt: string;
  sizeBytes: number;
  /** Absolute download URL (the caller knows the API base + case id). */
  href?: string;
}
export interface ModalActivity {
  at: string;
  action: string;
  fromStage: string | null;
  toStage: string | null;
  note: string | null;
}

const ISEC: [keyof VendorDetailsData, string][] = [
  ['isecItHardware', 'IT — Hardware'],
  ['isecItSoftware', 'IT — Software'],
  ['isecAccessSystem', "Access to HFCL's systems"],
  ['isecAccessNetwork', "Access to HFCL's IT network"],
  ['isecAccessApps', "Access to HFCL's applications"],
  ['isecAccessPii', 'Access to PII (customer / employee / partner)'],
];

type TabId = 'overview' | 'tax' | 'bank' | 'documents' | 'activity';

function bytes(n: number): string {
  if (n >= 1_048_576) return `${(n / 1_048_576).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}
function prettyDocType(key: string): string {
  return key
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}
function fmtDate(iso: string): string {
  const d = new Date(iso);
  return isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function VendorDetailsModal({
  data,
  docs,
  activity,
  caseId,
  onClose,
}: {
  data: VendorDetailsData;
  /** When set, a PDF download is recorded in the case's audit log. */
  caseId?: string;
  docs?: ModalDoc[];
  activity?: ModalActivity[];
  onClose: () => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useModalBehavior({ panelRef, initialFocusRef: closeRef, onClose });

  const r = data.registry ?? {};
  const gst = r.gst?.details;
  const msme = r.msme?.details;
  const bank = r.bank?.details;
  const bankMatch = r.bank?.nameMatch;
  const pan = r.pan?.fields;
  const panStatus = pan?.panStatus ?? r.pan?.status ?? undefined;
  const gstVerified = !!(r.gst?.verified || /active|verified/i.test(gst?.gstStatus ?? ''));
  // Columns follow the people asked about (proprietor / partner / director / Karta).
  const mgmtRole = data.partners?.[0]?.role as ManagementRole | undefined;
  const mgmt = MANAGEMENT[mgmtRole && mgmtRole in MANAGEMENT ? mgmtRole : 'partner'];

  const tabs = useMemo<{ id: TabId; label: string; count?: number }[]>(
    () => [
      { id: 'overview', label: 'Overview' },
      { id: 'tax', label: 'Tax Details' },
      { id: 'bank', label: 'Bank Details' },
    ],
    [],
  );
  const [tab, setTab] = useState<TabId>('overview');

  // Download as PDF: every section is shown at once and the browser's print dialog saves it
  // (Save as PDF). The print styles show only this dialog. The PDF holds exactly what is on
  // screen, masked the same way, and the download is audited.
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    if (!printing) return;
    const title = document.title;
    document.title = `${data.ref ?? 'Vendor'} - ${data.legalName ?? 'vendor details'}`;
    document.body.classList.add('vdm-printing');
    const done = () => {
      document.title = title;
      document.body.classList.remove('vdm-printing');
      setPrinting(false);
    };
    window.addEventListener('afterprint', done, { once: true });
    const t = setTimeout(() => window.print(), 50);
    return () => {
      clearTimeout(t);
      window.removeEventListener('afterprint', done);
    };
  }, [printing, data.ref, data.legalName]);
  function downloadPdf() {
    if (caseId) void apiFetch(`/cases/${caseId}/export-log`, { method: 'POST' }).catch(() => {});
    setPrinting(true);
  }

  return (
    <div
      className="vdm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        className="vdm__panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="vd-title"
      >
        <div className="vdm__grab" aria-hidden="true" />

        <header className="vdm__head">
          <span className="vdm__headicon" aria-hidden="true">
            <Icon name="building" size={22} />
          </span>
          <div className="vdm__title">
            <h2 id="vd-title">Vendor Details</h2>
            <p className="vdm__subtitle">View complete vendor information and documents</p>
          </div>
          <button
            type="button"
            className="btn btn--sm btn--ghost vdm__pdf"
            onClick={downloadPdf}
            disabled={printing}
          >
            <Icon name="download" size={16} /> Download PDF
          </button>
          <button
            ref={closeRef}
            type="button"
            className="vdm__close"
            onClick={onClose}
            aria-label="Close"
          >
            <Icon name="close" size={20} />
          </button>
        </header>

        {/* Summary card — always visible */}
        <div className="vdm__summary">
          <div className="vdm__sumhead">
            <div className="vdm__sumname">
              <strong title={data.legalName}>{data.legalName ?? 'Vendor'}</strong>
              {data.tradeName && <span className="vdm__sumtrade">{data.tradeName}</span>}
            </div>
            <div className="vdm__badges">
              {gstVerified && (
                <span className="vdm__pbadge vdm__pbadge--ok">
                  <Icon name="check" size={14} /> GST Verified
                </span>
              )}
            </div>
          </div>
          <div className="vdm__sumrows">
            {data.contactEmail && (
              <span className="vdm__sumcontact">
                <Icon name="inbox" size={15} /> {data.contactEmail}
              </span>
            )}
            {data.contactPhone && (
              <span className="vdm__sumcontact">
                <Icon name="user" size={15} /> {data.contactPhone}
              </span>
            )}
            {data.businessAddress && (
              <span className="vdm__sumcontact vdm__sumcontact--wide">
                <Icon name="tag" size={15} /> {data.businessAddress}
              </span>
            )}
          </div>
          <div className="vdm__sumgrid">
            <div>
              <dt>Trade Name</dt>
              <dd>{data.tradeName ?? '—'}</dd>
            </div>
            <div>
              <dt>Category</dt>
              <dd>{data.categoryKey ?? '—'}</dd>
            </div>
          </div>
        </div>

        <nav className="vdm__nav" aria-label="Vendor detail sections" role="tablist">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`vdtab-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls={`vdpanel-${t.id}`}
              className={`vdm__navbtn${tab === t.id ? ' is-active' : ''}`}
              onClick={() => setTab(t.id)}
            >
              {t.label}
              {t.count != null && <span className="vdm__tabcount">{t.count}</span>}
            </button>
          ))}
        </nav>

        <div className="vdm__body">
          {/* OVERVIEW */}
          <div role="tabpanel" id="vdpanel-overview" hidden={!printing && tab !== 'overview'}>
            <h3 className="vdm__printtitle">Overview</h3>
            <Card title="Vendor identity" icon="user">
              <Field label="Legal name" value={data.legalName} />
              <Field label="Trade name" value={data.tradeName} />
              <Field label="Business address" value={data.businessAddress} wide />
              <Field label="City" value={data.addressCity} />
              <Field label="State" value={data.addressState} />
              <Field
                label={
                  !data.addressCountry || /^india$/i.test(data.addressCountry.trim())
                    ? 'PIN code'
                    : 'Zip code'
                }
                value={data.addressPostalCode}
              />
              <Field label="Country" value={data.addressCountry} />
              <Field
                label="Date of incorporation / commencement of business"
                value={
                  data.incorporationDate
                    ? new Date(`${data.incorporationDate}T00:00:00`).toLocaleDateString('en-IN', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                      })
                    : null
                }
              />
              <Field
                label="Ownership status of the registered address"
                value={
                  data.addressOwnership
                    ? (ADDRESS_OWNERSHIP_LABELS[data.addressOwnership as AddressOwnership] ??
                      data.addressOwnership)
                    : null
                }
              />
              {data.natureOfService && (
                <Field label="Type of services" value={data.natureOfService} wide />
              )}
              <Group>Business SPOC</Group>
              <Field label="Contact person" value={data.contactName} />
              <Field label="Email" value={data.contactEmail} />
              <Field label="Phone" value={data.contactPhone} />
              {data.signAgreement && (
                <Field
                  label="Proceed with signing the vendor agreement"
                  value={data.signAgreement === 'yes' ? 'Yes' : 'No'}
                  wide
                />
              )}
              <Group>Authorised signatory</Group>
              <Field label="Name (as per Aadhaar)" value={data.signatoryName} />
              <Field label="PAN" value={data.signatoryPan} mono />
              <Field label="Mobile" value={data.signatoryMobile} />
              <Field label="Email" value={data.signatoryEmail} />
            </Card>

            {data.partners && data.partners.length > 0 && (
              <Card
                title={
                  mgmt.single
                    ? `Management structure — ${mgmt.noun}`
                    : `Management structure — ${mgmt.noun}s (${data.partners.length})`
                }
                icon="user"
              >
                {data.constitution && isConstitution(data.constitution) && (
                  <Field
                    label="Type of constitution"
                    value={CONSTITUTION_LABELS[data.constitution]}
                  />
                )}
                {mgmt.single ? (
                  // One proprietor / Karta: field by field, as in the questionnaire.
                  mgmt.fields.map((k) => (
                    <Field
                      key={k}
                      label={PERSON_FIELD_LABELS[k]}
                      value={data.partners?.[0]?.[k]}
                      mono={k === 'pan'}
                      wide={/address/i.test(k)}
                    />
                  ))
                ) : (
                  <div style={{ gridColumn: '1 / -1', overflowX: 'auto' }}>
                    <table className="partners__tbl" style={{ minWidth: 1100 }}>
                      <thead>
                        <tr>
                          {mgmt.fields.map((k) => (
                            <th key={k}>{PERSON_FIELD_LABELS[k]}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {data.partners.map((p, i) => (
                          <tr key={p.id ?? i}>
                            {mgmt.fields.map((k) => (
                              <td key={k}>
                                {k === 'pan' ? <code>{p.pan ?? '—'}</code> : p[k] || '—'}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            )}

            {data.references && data.references.length > 0 && (
              <Card
                title={`${referencesTitle(data.categoryKey)} (${data.references.length})`}
                icon="user"
              >
                <div style={{ gridColumn: '1 / -1', overflowX: 'auto' }}>
                  <table className="partners__tbl" style={{ minWidth: 800 }}>
                    <thead>
                      <tr>
                        <th>Contact name</th>
                        <th>Legal name of the business</th>
                        <th>Contact number</th>
                        <th>Email ID</th>
                        <th>Registered address</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.references.map((r, i) => (
                        <tr key={r.id ?? i}>
                          <td>{r.contactName}</td>
                          <td>{r.businessName}</td>
                          <td>{r.contactNumber}</td>
                          <td>{r.email}</td>
                          <td>{r.registeredAddress}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            )}

            {data.rcLimits && data.rcLimits.length > 0 && (
              <Card title={`RC limit (${data.rcLimits.length})`} icon="bank">
                <div style={{ gridColumn: '1 / -1', overflowX: 'auto' }}>
                  <table className="partners__tbl" style={{ minWidth: 1000 }}>
                    <thead>
                      <tr>
                        <th>Name of the financer</th>
                        <th>RC limit (INR)</th>
                        <th>Number of vehicles</th>
                        <th>Sanction loan limit</th>
                        <th>Credit limit (figures)</th>
                        <th>Credit limit (words)</th>
                        <th>Remarks</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.rcLimits.map((r, i) => (
                        <tr key={r.id ?? i}>
                          <td>{r.financerName}</td>
                          <td>{r.rcLimit ? Number(r.rcLimit).toLocaleString('en-IN') : '—'}</td>
                          <td>{r.numberOfVehicles || '—'}</td>
                          <td>
                            {r.sanctionLoanLimit
                              ? Number(r.sanctionLoanLimit).toLocaleString('en-IN')
                              : '—'}
                          </td>
                          <td>
                            {r.creditLimitFigures
                              ? Number(r.creditLimitFigures).toLocaleString('en-IN')
                              : '—'}
                          </td>
                          <td>{r.creditLimitWords || '—'}</td>
                          <td>{r.remarks || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            )}

            {data.teamStructure && (
              <Card title="Team structure" icon="user">
                {TEAM_GROUPS.map((g) => (
                  <Fragment key={g.title}>
                    <Group>{g.title}</Group>
                    {g.fields.map((fd) => (
                      <Field key={fd.key} label={fd.label} value={data.teamStructure?.[fd.key]} />
                    ))}
                  </Fragment>
                ))}
              </Card>
            )}

            <Card title="Information security questionnaire" icon="lock">
              {ISEC.map(([key, label]) => (
                <Field
                  key={key}
                  label={label}
                  value={data[key] === undefined ? undefined : data[key] ? 'Yes' : 'No'}
                  badge
                  invert
                />
              ))}
            </Card>

            {categoryHasAgencyDetails(data.categoryKey) && (
              <Card title="Agency details" icon="briefcase">
                <Field
                  label={AGENCY.agencyLoanProducts}
                  value={data.agencyLoanProducts?.join(', ')}
                />
                <Field label={AGENCY.agencyBuckets} value={data.agencyBuckets?.join(', ')} />
                <Field label={AGENCY.agencyProducts} value={data.agencyProducts?.join(', ')} />
                <Field label={AGENCY.agencyRelatedParty} value={data.agencyRelatedParty} />
                <Field label={AGENCY.agencyAppointedFor} value={data.agencyAppointedFor} />
                <Field
                  label={AGENCY.agencyAdditional}
                  value={
                    data.agencyAdditional ? (data.agencyAdditional === 'yes' ? 'Yes' : 'No') : null
                  }
                />
                <Field label={AGENCY.agencyOtherBusiness} value={data.agencyOtherBusiness} wide />
                <Field label={AGENCY.agencyTargets} value={data.agencyTargets} wide />
                <Field label={AGENCY.agencyLocations} value={data.agencyLocations} wide />
                <Field label={AGENCY.agencyReason} value={data.agencyReason} wide />
              </Card>
            )}

            {categoryHasAgencyDetails(data.categoryKey) &&
              (data.agencyReferences?.length ?? 0) > 0 && (
                <Card
                  title={`${AGENCY_REFERENCES_TITLE} (${data.agencyReferences!.length})`}
                  icon="user"
                >
                  <div style={{ gridColumn: '1 / -1', overflowX: 'auto' }}>
                    <table className="partners__tbl" style={{ minWidth: 800 }}>
                      <thead>
                        <tr>
                          {AGENCY_REFERENCE_FIELDS.map((k) => (
                            <th key={k}>{AGENCY_REFERENCE_LABELS[k]}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {data.agencyReferences!.map((r, i) => (
                          <tr key={i}>
                            {AGENCY_REFERENCE_FIELDS.map((k) => (
                              <td key={k}>{r[k]}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Card>
              )}

            {categoryHasAgencyDetails(data.categoryKey) && (
              <Card title="Infrastructure of agency" icon="building">
                {AGENCY_INFRA_COUNTS.map((k) => (
                  <Field
                    key={k}
                    label={AGENCY_INFRA_LABELS[k]}
                    value={data[k] == null ? null : String(data[k])}
                  />
                ))}
                <Field label={AGENCY_INVEST_LABEL} value={data.agencyCanInvest} wide />
              </Card>
            )}

            {categoryHasAgencyDetails(data.categoryKey) && (
              <Card title="DCA analysis" icon="search">
                {AGENCY_DCA_FIELDS.map((k) => (
                  <Field key={k} label={AGENCY_DCA_LABELS[k]} value={data[k]} wide />
                ))}
              </Card>
            )}

            {categoryHasAgencyDetails(data.categoryKey) && (
              <Card title={AGENCY_PERF_TITLE} icon="chart">
                {AGENCY_PERF_FIELDS.map((k) => {
                  const v = (data as unknown as Record<string, unknown>)[k];
                  return (
                    <Field
                      key={k}
                      label={AGENCY_PERF_LABELS[k]}
                      value={v == null ? null : `${String(v)}%`}
                    />
                  );
                })}
              </Card>
            )}
          </div>

          {/* TAX DETAILS */}
          <div role="tabpanel" id="vdpanel-tax" hidden={!printing && tab !== 'tax'}>
            <h3 className="vdm__printtitle">Tax details</h3>
            <Card
              title="PAN"
              icon="receipt"
              aside={panStatus ? <StatusPill value={panStatus} /> : undefined}
            >
              <Field label="PAN" value={data.pan} mono />
              <Field label="Name as per PAN" value={pan?.name} />
              {pan?.category && <Field label="PAN category" value={pan.category} title />}
              {r.pan?.nameMatch !== undefined && (
                <>
                  <Field label="Name match" value={r.pan.nameMatch ? 'Matched' : 'Not matched'} />
                  <Field label="Date match" value={r.pan.dobMatch ? 'Matched' : 'Not matched'} />
                  <Field
                    label="Verified on"
                    value={
                      r.pan.completedAt
                        ? new Date(r.pan.completedAt).toLocaleString('en-IN')
                        : undefined
                    }
                  />
                </>
              )}
              <Field label="PAN–Aadhaar link" value={pan?.aadhaarStatus} badge />
            </Card>

            <Card
              title="GST registration"
              icon="receipt"
              aside={gst?.gstStatus ? <StatusPill value={gst.gstStatus} /> : undefined}
            >
              <Field label="GSTIN" value={data.gstin} mono />
              <Field label="GST legal name" value={gst?.legalName} />
              <Field label="GST trade name" value={gst?.tradeName} />
              <Field label="Constitution of business" value={gst?.constitutionOfBusiness} title />
              <Field label="Taxpayer type" value={gst?.taxPayerType} title />
              <Field label="Registration date" value={gst?.registrationDate} />
              <Field label="Principal place of business" value={gst?.principalAddress} wide />
              <Field
                label="State / city / pincode"
                value={[gst?.state, gst?.city, gst?.pincode].filter(Boolean).join(' · ')}
              />
              <Field
                label="Latest filing"
                value={
                  gst?.latestFiling
                    ? [
                        gst.latestFiling.gstType,
                        gst.latestFiling.monthOfFiling,
                        gst.latestFiling.filingYear,
                        gst.latestFiling.dateOfFiling && `filed ${gst.latestFiling.dateOfFiling}`,
                      ]
                        .filter(Boolean)
                        .join(' · ')
                    : undefined
                }
                wide
              />
            </Card>

            {msme && (
              <Card title="MSME / Udyam registration" icon="factory">
                <Field label="Udyam number" value={msme.udyamNumber} mono />
                <Field label="Registration date" value={msme.registrationDate} />
                <Field label="Enterprise type" value={msme.enterpriseType} title />
                <Field label="Organisation type" value={msme.organizationType} title />
                <Field label="Enterprise name" value={msme.officialName} />
                <Field label="Major activity" value={msme.majorActivity} title />
              </Card>
            )}
          </div>

          {/* BANK DETAILS */}
          <div role="tabpanel" id="vdpanel-bank" hidden={!printing && tab !== 'bank'}>
            <h3 className="vdm__printtitle">Bank details</h3>
            <Card title="Bank account" icon="bank">
              <Field label="Bank" value={data.bankName} />
              <Field label="Branch" value={data.branch} />
              {data.bankHolderName && <Field label="Account holder" value={data.bankHolderName} />}
              {data.swiftCode ? (
                <Field label="SWIFT code" value={data.swiftCode} mono />
              ) : (
                <Field label="IFSC" value={data.ifsc} mono />
              )}
              <Field label="Account number" value={data.bankAccount} mono />
            </Card>

            {/* What the bank-account verification returned, like the PAN / GST / MSME cards. */}
            {bank && (
              <Card
                title="Bank account verification"
                icon="bank"
                aside={
                  bank.active !== undefined ? (
                    <StatusPill value={bank.active ? 'Active' : 'Inactive'} />
                  ) : undefined
                }
              >
                <Field label="Account holder as per bank" value={bank.holderName} />
                <Field label="Account status" value={bank.activeStatus} title />
                <Field label="IFSC" value={bank.ifsc} mono />
                <Field label="Account number" value={bank.accountNumber} mono />
                {bankMatch && (
                  <Field
                    label="Name match"
                    value={`${bankMatch.score}% with ${bankMatch.matchedAgainst ?? 'vendor name'} · ${bankMatch.matched ? 'Matched' : 'Not matched'}`}
                    wide
                  />
                )}
                {bank.active === false && bank.reason && (
                  <Field label="Reason" value={bank.reason} wide />
                )}
              </Card>
            )}
          </div>

          {/* DOCUMENTS */}
          {docs && (
            <div role="tabpanel" id="vdpanel-documents" hidden={!printing && tab !== 'documents'}>
              <h3 className="vdm__printtitle">Documents</h3>
              <Card title={`Documents (${docs.length})`} icon="folder">
                <div className="vdm__docs">
                  {docs.map((d) => {
                    const clean = d.status === 'CLEAN';
                    return (
                      <div key={d.id} className="vdm__doc">
                        <span className="vdm__docico">
                          <Icon name="doc" size={18} />
                        </span>
                        <div className="vdm__docmain">
                          <div className="vdm__docname">{prettyDocType(d.docType)}</div>
                          <div className="vdm__docmeta">
                            {d.filename} · v{d.version} · {bytes(d.sizeBytes)} ·{' '}
                            {fmtDate(d.createdAt)}
                          </div>
                        </div>
                        <span className={`vdm__badge vdm__badge--${clean ? 'ok' : 'bad'}`}>
                          <span className="vdm__dot" />
                          {clean ? 'Verified' : d.status}
                        </span>
                        {d.href && (
                          <DocLink
                            className="btn btn--sm btn--ghost"
                            href={d.href}
                            filename={d.filename}
                          >
                            <Icon name="download" size={14} /> Download
                          </DocLink>
                        )}
                      </div>
                    );
                  })}
                  {docs.length === 0 && <p className="vdm__empty">No documents uploaded.</p>}
                </div>
              </Card>
            </div>
          )}

          {/* ACTIVITY */}
          {activity && (
            <div role="tabpanel" id="vdpanel-activity" hidden={!printing && tab !== 'activity'}>
              <h3 className="vdm__printtitle">Activity</h3>
              <Card title="Activity log" icon="clock">
                <ul className="timeline" style={{ margin: 0 }}>
                  {activity.map((a, i) => (
                    <li key={i}>
                      <span className="muted">{new Date(a.at).toLocaleString()}</span>
                      {' · '}
                      <strong>{a.action.replace(/_/g, ' ')}</strong>
                      {a.fromStage && a.toStage && a.fromStage !== a.toStage && (
                        <>
                          {' '}
                          ({a.fromStage} → {a.toStage})
                        </>
                      )}
                      {a.note && <> · {a.note}</>}
                    </li>
                  ))}
                  {activity.length === 0 && <li className="muted">No activity recorded yet.</li>}
                </ul>
              </Card>
            </div>
          )}

          <div className="vdm__secure">
            <span className="vdm__secureico">
              <Icon name="shield" size={18} />
            </span>
            <div>
              <strong>Your data is secure</strong>
              <p>
                Sensitive information like PAN, bank details and other personal data is encrypted
                and only shown to authorised users (masked otherwise).
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Small coloured status pill used in a card header (e.g. "Verified"/"Active"). */
function StatusPill({ value }: { value: string }) {
  const tone = toneOf(value);
  return (
    <span className={`vdm__badge vdm__badge--${tone}`}>
      <span className="vdm__dot" />
      {titleCase(value)}
    </span>
  );
}
