import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  PERMISSIONS,
  WORKFLOW_ACTIONS,
  REVIEW_STAGES,
  type ReviewStage,
  validatePan,
  validateGstin,
  validateIfsc,
  validateSwift,
  validateContactNumber,
  CONSTITUTIONS,
  MANAGEMENT,
  PERSON_FIELD_LABELS,
  managementRole,
  personFieldRequired,
  categoryIsForeign,
  ADDRESS_OWNERSHIPS,
  AGENCY_TEXT_MAX,
  isGateStage,
  type GateStage,
  AGENCY_COUNT_MAX,
  AGENCY_PERF_FIELDS,
  AGENCY_REFERENCE_FIELDS,
  AGENCY_REFERENCE_LABELS,
  AGENCY_REFERENCE_MAX,
  AGENCY_REFERENCES_MAX,
  AGENCY_REFERENCES_MIN,
  type AgencyPerfField,
  categoryHasAgencyDetails,
} from '@vop/shared';
import { CurrentUser, type AuthUser } from '../auth/auth-user';
import { RequirePermissions } from '../authz/permissions.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { PanCheckService } from '../verification/pan-check.service';
import { AgreementService } from '../agreement/agreement.service';
import { BULK_ACTIONS, CasesService, type CaseCreateInput, type DraftInput } from './cases.service';
import { TEAM_OVERRIDE_KEYS } from './team-structure.service';
import { parseFrom } from '../common/period';

const phone = (what: string) =>
  z
    .string()
    .trim()
    .regex(/^[0-9+\-\s()]{6,15}$/, `Enter a valid ${what}.`)
    .optional();

// Management structure — one row per proprietor / partner / director / Karta. All personal data;
// stored encrypted. Which fields are required depends on the constitution (checked on the case).
export const partnerSchema = z
  .object({
    name: z.string().trim().min(1).max(200),
    // Which fields are mandatory depends on the role (checked on the case); here only the formats.
    dob: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date of birth must be a valid date.')
      .refine((d) => !Number.isNaN(Date.parse(d)) && new Date(d) < new Date(), {
        message: 'Date of birth must be a past date.',
      })
      .optional(),
    maritalStatus: z.enum(['Single', 'Married', 'Divorced', 'Widowed']).optional(),
    gender: z.enum(['Male', 'Female', 'Other']).optional(),
    fatherName: z.string().trim().max(200).optional(),
    spouseName: z.string().trim().max(200).optional(),
    pan: z
      .string()
      .refine((v) => validatePan(v).valid, 'Enter a valid PAN.')
      .optional(),
    address: z.string().trim().max(500).optional(),
    mobile: z
      .string()
      .regex(/^[6-9]\d{9}$/, 'Mobile must be a 10-digit Indian number.')
      .optional(),
    residencePhone: phone('residence phone number'),
    contact: phone('contact number'),
    officeAddress: z.string().trim().max(500).optional(),
    pincode: z
      .string()
      .regex(/^\d{6}$/, 'Pin code must be 6 digits.')
      .optional(),
  })
  .strict();

// A draft may be saved half-finished: only the category is required and values are stored as typed
// (format checks run when the case is submitted).
const optStr = (max = 500) => z.string().max(max).optional();
// Changes the proposer made to their team structure for this case (only known fields; emails checked).
const teamOverridesSchema = z
  .record(z.enum(TEAM_OVERRIDE_KEYS), z.string().trim().max(200))
  .superRefine((o, ctx) => {
    for (const [k, v] of Object.entries(o)) {
      if (k.endsWith('Email') && v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [k],
          message: 'Enter a valid email address.',
        });
      }
    }
  });
const draftPartnerSchema = z
  .object({
    name: optStr(200),
    dob: optStr(10),
    maritalStatus: optStr(20),
    gender: optStr(20),
    fatherName: optStr(200),
    spouseName: optStr(200),
    pan: optStr(10),
    address: optStr(500),
    mobile: optStr(10),
    residencePhone: optStr(20),
    contact: optStr(20),
    officeAddress: optStr(500),
    pincode: optStr(6),
  })
  .strict();
const draftReferenceSchema = z
  .object({
    contactName: optStr(200),
    businessName: optStr(200),
    registeredAddress: optStr(500),
    contactNumber: optStr(20),
    email: optStr(200),
  })
  .strict();
const rcLimitAmount = z.number().min(0).max(9_999_999_999_999);
const draftRcLimitSchema = z
  .object({
    financerName: optStr(200),
    rcLimit: rcLimitAmount.nullable().optional(),
    numberOfVehicles: z.number().int().min(0).max(100_000).nullable().optional(),
    remarks: optStr(500),
  })
  .strict();
// DCA performance per bucket: whole-number percentages, all optional.
const agencyPerfShape = Object.fromEntries(
  AGENCY_PERF_FIELDS.map((k) => [k, z.number().int().min(0).max(100).optional()]),
) as Record<AgencyPerfField, z.ZodOptional<z.ZodNumber>>;

// A reference given by the agency. Columns are checked as filled on submit (superRefine).
const agencyReferenceSchema = z
  .object(
    Object.fromEntries(
      AGENCY_REFERENCE_FIELDS.map((k) => [
        k,
        z.string().trim().max(AGENCY_REFERENCE_MAX[k]).optional(),
      ]),
    ) as Record<(typeof AGENCY_REFERENCE_FIELDS)[number], z.ZodOptional<z.ZodString>>,
  )
  .strict();

const draftSchema = z
  .object({
    categoryKey: z.string().min(1),
    subCategoryKey: optStr(100),
    legalName: optStr(200),
    tradeName: optStr(200),
    businessAddress: optStr(500),
    addressCountry: optStr(100),
    addressState: optStr(100),
    addressCity: optStr(100),
    addressPostalCode: optStr(12),
    constitution: optStr(40),
    contactName: optStr(200),
    contactEmail: optStr(200),
    contactPhone: optStr(30),
    signatoryName: optStr(200),
    signatoryEmail: optStr(200),
    signatoryMobile: optStr(20),
    signatoryPan: optStr(12),
    pan: optStr(12),
    gstin: optStr(20),
    ifsc: optStr(15),
    swiftCode: optStr(11),
    bankHolderName: optStr(200),
    signAgreement: optStr(3),
    kycMode: optStr(10),
    agreementMode: optStr(10),
    addressOwnership: optStr(10),
    incorporationDate: optStr(10),
    panHolderName: optStr(200),
    panDob: optStr(10),
    bankAccount: optStr(30),
    bankName: optStr(200),
    branch: optStr(200),
    businessUnit: optStr(200),
    costCentre: optStr(200),
    spend: z.number().int().min(0).optional(),
    contractMonths: z.number().int().min(0).optional(),
    natureOfService: optStr(500),
    justification: optStr(4000),
    coiDeclared: z.boolean().optional(),
    coiDetails: optStr(1000),
    dataAccess: optStr(200),
    systemAccess: optStr(200),
    subcontract: optStr(200),
    delivery: optStr(200),
    screening: optStr(200),
    conflict: optStr(200),
    litigation: optStr(200),
    insurance: optStr(200),
    certifications: optStr(200),
    isecItHardware: z.boolean().optional(),
    isecItSoftware: z.boolean().optional(),
    isecAccessSystem: z.boolean().optional(),
    isecAccessNetwork: z.boolean().optional(),
    isecAccessApps: z.boolean().optional(),
    isecAccessPii: z.boolean().optional(),
    // Agency details (Vendor Collection only; options from the dropdown master, checked on save).
    agencyLoanProducts: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
    agencyBuckets: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
    agencyProducts: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
    agencyRelatedParty: z.string().trim().max(60).optional(),
    agencyAppointedFor: z.string().trim().max(60).optional(),
    agencyAdditional: z.enum(['yes', 'no', '']).optional(),
    agencyOtherBusiness: z.string().trim().max(AGENCY_TEXT_MAX).optional(),
    agencyReason: z.string().trim().max(AGENCY_TEXT_MAX).optional(),
    agencyTargets: z.string().trim().max(AGENCY_TEXT_MAX).optional(),
    agencyLocations: z.string().trim().max(AGENCY_TEXT_MAX).optional(),
    // Infrastructure of the agency (whole numbers).
    agencyManagers: z.number().int().min(0).max(AGENCY_COUNT_MAX).optional(),
    agencyTelecallers: z.number().int().min(0).max(AGENCY_COUNT_MAX).optional(),
    agencyCollectors: z.number().int().min(0).max(AGENCY_COUNT_MAX).optional(),
    agencyBackOffice: z.number().int().min(0).max(AGENCY_COUNT_MAX).optional(),
    agencyComputers: z.number().int().min(0).max(AGENCY_COUNT_MAX).optional(),
    agencyPhoneLines: z.number().int().min(0).max(AGENCY_COUNT_MAX).optional(),
    agencyFax: z.number().int().min(0).max(AGENCY_COUNT_MAX).optional(),
    agencyVehicles: z.number().int().min(0).max(AGENCY_COUNT_MAX).optional(),
    agencyCanInvest: z.string().trim().max(AGENCY_TEXT_MAX).optional(),
    // DCA analysis (free text).
    agencyDcaPersonMet: z.string().trim().max(AGENCY_TEXT_MAX).optional(),
    agencyDcaStayingSince: z.string().trim().max(AGENCY_TEXT_MAX).optional(),
    agencyDcaOwnership: z.string().trim().max(AGENCY_TEXT_MAX).optional(),
    agencyDcaPermanentAddress: z.string().trim().max(AGENCY_TEXT_MAX).optional(),
    agencyDcaOrgProcess: z.string().trim().max(AGENCY_TEXT_MAX).optional(),
    ...agencyPerfShape,
    agencyReferences: z.array(agencyReferenceSchema).max(AGENCY_REFERENCES_MAX).optional(),
    partners: z.array(draftPartnerSchema).max(50).optional(),
    references: z.array(draftReferenceSchema).max(10).optional(),
    rcLimits: z.array(draftRcLimitSchema).max(20).optional(),
    teamOverrides: teamOverridesSchema.optional(),
    proposerId: z.string().trim().min(1).max(40).optional(),
  })
  .strict();

// Trade references: the proposer must supply at least two to submit a case.
export const referenceSchema = z
  .object({
    contactName: z.string().trim().min(1, 'Enter the contact name.').max(200),
    // Contact name, business name and number are required; the address and email are optional.
    businessName: z.string().trim().min(1, 'Enter the legal name of the business.').max(200),
    registeredAddress: z.string().trim().max(500).optional(),
    // Indian or international (with + and country code): 7 to 15 digits; spaces, - and () allowed.
    contactNumber: z
      .string()
      .trim()
      .regex(/^[0-9+\-\s()]{7,20}$/, 'Enter a valid contact number.')
      .refine((v) => {
        const digits = v.replace(/\D/g, '').length;
        return digits >= 7 && digits <= 15;
      }, 'Enter a valid contact number.'),
    email: z.preprocess(
      (v) => (typeof v === 'string' && !v.trim() ? undefined : v),
      z.string().trim().email('Enter a valid email address.').max(200).optional(),
    ),
  })
  .strict();

// RC (revolving credit) limits held with financers. Optional; each row needs a financer and amount.
export const rcLimitSchema = z
  .object({
    financerName: z.string().trim().min(1, 'Enter the name of the financer.').max(200),
    rcLimit: rcLimitAmount,
    numberOfVehicles: z
      .number({ invalid_type_error: 'Enter the number of vehicles.' })
      .int('Number of vehicles must be a whole number.')
      .min(1, 'Enter the number of vehicles.')
      .max(100_000),
    remarks: z.string().trim().max(500).optional(),
  })
  .strict();

export const createSchema = z
  .object({
    categoryKey: z.string().min(1),
    partners: z.array(partnerSchema).max(50).optional(),
    // At least two, except for a collection agency, whose references are agencyReferences.
    references: z.array(referenceSchema).max(10).default([]),
    rcLimits: z.array(rcLimitSchema).max(20).optional(),
    teamOverrides: teamOverridesSchema.optional(),
    proposerId: z.string().trim().min(1).max(40).optional(),
    subCategoryKey: z.string().optional(),
    legalName: z.string().min(1),
    tradeName: z.string().optional(),
    businessAddress: z.string().max(500).optional(),
    addressCountry: z.string().trim().max(100).optional(),
    addressState: z.string().trim().max(100).optional(),
    addressCity: z.string().trim().max(100).optional(),
    addressPostalCode: z.string().trim().max(12).optional(),
    constitution: z.enum(CONSTITUTIONS, {
      errorMap: () => ({ message: 'Select the type of constitution.' }),
    }),
    contactName: z.string().optional(),
    contactEmail: z.string().trim().email('Enter a valid email address.').optional(),
    contactPhone: z.string().optional(),
    signatoryName: z.string().max(200).optional(),
    signatoryEmail: z.string().email('Enter a valid email address.').optional(),
    signatoryMobile: z.string().trim().max(20).optional(),
    signatoryPan: z.string().optional(),
    // Checked against the PAN verification when the case is submitted.
    panHolderName: z.string().max(200).optional(),
    panDob: z.string().max(10).optional(),
    pan: z.string().optional(),
    gstin: z.string().optional(),
    ifsc: z.string().optional(),
    swiftCode: z.string().trim().optional(),
    bankHolderName: z.string().trim().max(200).optional(),
    signAgreement: z.enum(['yes', 'no']).optional(),
    /** KYC route for a domestic vendor; absent means digital (Digi KYC). */
    kycMode: z.enum(['digital', 'manual']).optional(),
    /** How the vendor agreement will be signed: digitally (e-sign) or manually. */
    agreementMode: z.enum(['digital', 'manual']).optional(),
    /** Registered address: owned, leased or rented (required on submit). */
    addressOwnership: z.enum(ADDRESS_OWNERSHIPS).optional(),
    /** Date of incorporation / commencement of business (required on submit). */
    incorporationDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter the date of incorporation / commencement of business.')
      .refine((d) => !Number.isNaN(Date.parse(d)) && new Date(d) <= new Date(), {
        message: 'The date of incorporation / commencement of business cannot be in the future.',
      })
      .optional(),
    bankAccount: z.string().optional(),
    bankName: z.string().optional(),
    branch: z.string().optional(),
    businessUnit: z.string().optional(),
    costCentre: z.string().optional(),
    spend: z.number().int().min(0).optional(),
    contractMonths: z.number().int().min(0).optional(),
    natureOfService: z.string().optional(),
    justification: z.string().max(4000).optional(),
    coiDeclared: z.boolean().optional(),
    coiDetails: z.string().optional(),
    dataAccess: z.string().optional(),
    systemAccess: z.string().optional(),
    subcontract: z.string().optional(),
    delivery: z.string().optional(),
    screening: z.string().optional(),
    conflict: z.string().optional(),
    litigation: z.string().optional(),
    insurance: z.string().optional(),
    certifications: z.string().optional(),
    // information-security questionnaire — all required; any true routes to InfoSec review
    isecItHardware: z.boolean(),
    isecItSoftware: z.boolean(),
    isecAccessSystem: z.boolean(),
    isecAccessNetwork: z.boolean(),
    isecAccessApps: z.boolean(),
    isecAccessPii: z.boolean(),
    // Agency details (Vendor Collection only; options from the dropdown master, checked on save).
    agencyLoanProducts: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
    agencyBuckets: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
    agencyProducts: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
    agencyRelatedParty: z.string().trim().max(60).optional(),
    agencyAppointedFor: z.string().trim().max(60).optional(),
    agencyAdditional: z.enum(['yes', 'no']).optional(),
    agencyOtherBusiness: z.string().trim().max(AGENCY_TEXT_MAX).optional(),
    agencyReason: z.string().trim().max(AGENCY_TEXT_MAX).optional(),
    agencyTargets: z.string().trim().max(AGENCY_TEXT_MAX).optional(),
    agencyLocations: z.string().trim().max(AGENCY_TEXT_MAX).optional(),
    // Infrastructure of the agency (whole numbers).
    agencyManagers: z.number().int().min(0).max(AGENCY_COUNT_MAX).optional(),
    agencyTelecallers: z.number().int().min(0).max(AGENCY_COUNT_MAX).optional(),
    agencyCollectors: z.number().int().min(0).max(AGENCY_COUNT_MAX).optional(),
    agencyBackOffice: z.number().int().min(0).max(AGENCY_COUNT_MAX).optional(),
    agencyComputers: z.number().int().min(0).max(AGENCY_COUNT_MAX).optional(),
    agencyPhoneLines: z.number().int().min(0).max(AGENCY_COUNT_MAX).optional(),
    agencyFax: z.number().int().min(0).max(AGENCY_COUNT_MAX).optional(),
    agencyVehicles: z.number().int().min(0).max(AGENCY_COUNT_MAX).optional(),
    agencyCanInvest: z.string().trim().max(AGENCY_TEXT_MAX).optional(),
    // DCA analysis (free text).
    agencyDcaPersonMet: z.string().trim().max(AGENCY_TEXT_MAX).optional(),
    agencyDcaStayingSince: z.string().trim().max(AGENCY_TEXT_MAX).optional(),
    agencyDcaOwnership: z.string().trim().max(AGENCY_TEXT_MAX).optional(),
    agencyDcaPermanentAddress: z.string().trim().max(AGENCY_TEXT_MAX).optional(),
    agencyDcaOrgProcess: z.string().trim().max(AGENCY_TEXT_MAX).optional(),
    ...agencyPerfShape,
    agencyReferences: z.array(agencyReferenceSchema).max(AGENCY_REFERENCES_MAX).optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (!categoryHasAgencyDetails(v.categoryKey) && v.references.length < 2) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['references'],
        message: 'At least two references are required.',
      });
    }
    // Agency details: the related-party question is required for a collection agency.
    if (categoryHasAgencyDetails(v.categoryKey) && !v.agencyRelatedParty) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['agencyRelatedParty'],
        message: 'Answer whether the agency is related to Hero FinCorp or any Hero group company.',
      });
    }
    // References given by the agency: required for a collection agency, every column filled.
    if (categoryHasAgencyDetails(v.categoryKey)) {
      const rows = v.agencyReferences ?? [];
      if (rows.length < AGENCY_REFERENCES_MIN) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['agencyReferences'],
          message: 'Add at least one reference given by the agency.',
        });
      }
      rows.forEach((r, i) => {
        for (const k of AGENCY_REFERENCE_FIELDS) {
          if (!r[k]) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              path: ['agencyReferences', i, k],
              message: `Reference given by agency ${i + 1}: enter the ${AGENCY_REFERENCE_LABELS[k].toLowerCase()}.`,
            });
          }
        }
      });
    }
    // Server-side format validation for statutory identifiers (defence in depth; the UI also checks).
    if (v.pan && !validatePan(v.pan).valid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['pan'],
        message: 'PAN must be five letters, four digits, then one letter (e.g. ABCDE1234F).',
      });
    }
    if (v.gstin) {
      const g = validateGstin(v.gstin, v.pan);
      if (!g.valid) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['gstin'], message: g.errors[0] });
      }
    }
    if (v.ifsc && !validateIfsc(v.ifsc).valid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['ifsc'],
        message: 'IFSC must be four letters, a zero, then six characters (e.g. HDFC0001234).',
      });
    }
    // Authorised signatory and business SPOC: required, and the numbers and email well formed.
    // A foreign vendor's signatory has no PAN and gives an international number.
    const foreignVendor = categoryIsForeign(v.categoryKey);
    const needed = [
      ['signatoryName', "Enter the signatory's name."],
      ...(foreignVendor ? [] : [['signatoryPan', "Enter the signatory's PAN."] as const]),
      ['signatoryMobile', "Enter the signatory's contact number."],
      ['signatoryEmail', "Enter the signatory's email."],
      ['contactName', 'Enter the SPOC name.'],
      ['contactEmail', 'Enter the SPOC email.'],
      ['contactPhone', 'Enter the SPOC phone number.'],
    ] as const;
    for (const [k, message] of needed) {
      if (!v[k]?.trim()) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [k], message });
    }
    if (v.contactPhone?.trim()) {
      const spoc = validateContactNumber(v.contactPhone, foreignVendor);
      if (!spoc.valid) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['contactPhone'], message: spoc.error! });
      }
    }
    if (v.signatoryMobile) {
      const phone = validateContactNumber(v.signatoryMobile, categoryIsForeign(v.categoryKey));
      if (!phone.valid) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['signatoryMobile'],
          message: phone.error!,
        });
      }
    }
    if (v.swiftCode && !validateSwift(v.swiftCode).valid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['swiftCode'],
        message: validateSwift(v.swiftCode).errors[0],
      });
    }
    // A foreign vendor's bank can't be verified: the holder name and SWIFT code are entered.
    if (categoryIsForeign(v.categoryKey)) {
      const need = [
        ['bankHolderName', 'Enter the account holder name.'],
        ['bankAccount', 'Enter the bank account number.'],
        ['swiftCode', 'Enter the SWIFT code.'],
      ] as const;
      for (const [k, message] of need) {
        if (!v[k]?.trim()) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [k], message });
      }
    }
    if (categoryIsForeign(v.categoryKey) && !v.signAgreement) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['signAgreement'],
        message: 'Answer whether to proceed with signing the vendor agreement.',
      });
    }
    if (categoryIsForeign(v.categoryKey) && !v.natureOfService?.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['natureOfService'],
        message: 'Enter the type of services.',
      });
    }
    if (!v.incorporationDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['incorporationDate'],
        message: 'Enter the date of incorporation / commencement of business.',
      });
    }
    if (!v.addressOwnership) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['addressOwnership'],
        message: 'Choose whether the registered address is owned, leased or rented.',
      });
    }
    // No GST registration: the address is not available from the GST registry, so it must be given.
    if (!v.gstin) {
      const need = [
        ['businessAddress', 'Enter the full address.'],
        ['addressCountry', 'Enter the country.'],
        ['addressState', 'Enter the state.'],
        ['addressCity', 'Enter the city.'],
        ['addressPostalCode', 'Enter the PIN / zip code.'],
      ] as const;
      for (const [k, message] of need) {
        if (!v[k]?.trim()) ctx.addIssue({ code: z.ZodIssueCode.custom, path: [k], message });
      }
    }
    if (v.addressPostalCode) {
      const india = !v.addressCountry || /^india$/i.test(v.addressCountry.trim());
      const ok = india
        ? /^[1-9]\d{5}$/.test(v.addressPostalCode)
        : /^[A-Za-z0-9][A-Za-z0-9 -]{1,10}$/.test(v.addressPostalCode);
      if (!ok) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['addressPostalCode'],
          message: india ? 'PIN code must be 6 digits.' : 'Enter a valid zip code.',
        });
      }
    }
    // Management structure: the people asked about follow the type of constitution.
    const role = managementRole(v.constitution);
    if (role) {
      const def = MANAGEMENT[role];
      const people = v.partners ?? [];
      if (people.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['partners'],
          message: `Enter the details of the ${def.noun.toLowerCase()}.`,
        });
      } else if (def.single && people.length > 1) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['partners'],
          message: `Enter the details of one ${def.noun.toLowerCase()} only.`,
        });
      }
      people.forEach((p, i) => {
        for (const k of def.fields) {
          if (p[k]?.trim() || !personFieldRequired(role, k, p.maritalStatus)) continue;
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['partners', i, k],
            message: `Enter the ${PERSON_FIELD_LABELS[k].toLowerCase()}.`,
          });
        }
      });
    }
    if (v.signatoryPan && !validatePan(v.signatoryPan).valid) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['signatoryPan'],
        message: 'PAN must be five letters, four digits, then one letter (e.g. ABCDE1234F).',
      });
    }
  });

// One action applied to several cases from the case list. Each case is checked individually.
const bulkSchema = z
  .object({
    action: z.enum(BULK_ACTIONS),
    ids: z.array(z.string().min(1).max(40)).min(1).max(100),
    note: z.string().trim().max(2000).optional(),
  })
  .strict();

const actionSchema = z
  .object({ action: z.enum(WORKFLOW_ACTIONS), note: z.string().max(2000).optional() })
  .strict();
const infosecDecisionSchema = z
  .object({
    decision: z.enum(['approve', 'reject', 'sendback']),
    note: z.string().max(2000).optional(),
  })
  .strict();
// FCU due-diligence findings, captured on the FCU review screen.
const fcuFindingsSchema = z
  .object({
    /** When FCU started the review (YYYY-MM-DD). */
    initiatedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    /** Who conducted the address checks; for an agency the agency's own answers are used. */
    conductedBy: z.enum(['inhouse', 'agency']),
    residentialAddressCheck: z.boolean(),
    officeAddressCheck: z.boolean(),
    overallFinding: z.enum(['positive', 'negative']),
    comment: z.string().max(4000).optional(),
  })
  .strict();
const stageDecisionSchema = z
  .object({
    decision: z.enum(['approve', 'reject', 'sendback']),
    note: z.string().max(2000).optional(),
    agreement: z.string().max(20000).optional(),
    fcu: fcuFindingsSchema.optional(),
  })
  .strict();
const legalCorrectionSchema = z.object({ note: z.string().trim().min(1).max(2000) }).strict();

const sapDecisionSchema = z
  .object({
    decision: z.enum(['approve', 'reject']),
    note: z.string().max(2000).optional(),
  })
  .strict();
const commentSchema = z.object({ body: z.string().min(1).max(4000) }).strict();
const checklistSchema = z.object({ itemId: z.string().min(1), done: z.boolean() }).strict();

@ApiTags('cases')
@Controller('cases')
export class CasesController {
  constructor(
    private readonly cases: CasesService,
    private readonly agreements: AgreementService,
    private readonly panChecks: PanCheckService,
  ) {}

  @Post()
  @RequirePermissions(PERMISSIONS.VendorCreate)
  @ApiOperation({
    summary:
      'Raise a vendor onboarding case directly. Refused: a case is submitted from its draft once Digi KYC is completed.',
  })
  create(
    @CurrentUser() _actor: AuthUser,
    @Body(new ZodValidationPipe(createSchema)) _body: CaseCreateInput,
  ) {
    // Digi KYC runs on the saved draft and must be completed before the case is submitted
    // (PATCH /cases/:id), so a case can no longer be raised without one.
    throw new BadRequestException('Complete Digi KYC before submitting the case.');
  }

  @Post('bulk')
  @ApiOperation({
    summary:
      'Hold, resume, cancel, reopen or delete several cases at once (each checked on its own)',
  })
  bulk(
    @CurrentUser() actor: AuthUser,
    @Body(new ZodValidationPipe(bulkSchema)) body: z.infer<typeof bulkSchema>,
  ) {
    return this.cases.bulk(actor, body.action, body.ids, body.note);
  }

  @Post('drafts')
  @RequirePermissions(PERMISSIONS.VendorCreate)
  @ApiOperation({ summary: 'Start a draft case (autosave; private to the proposer)' })
  async createDraft(
    @CurrentUser() actor: AuthUser,
    @Body(new ZodValidationPipe(draftSchema)) body: DraftInput,
    @Query('trigger') trigger?: string,
  ) {
    const res = await this.cases.createDraft(actor, body);
    // A "Save draft" click is recorded in the audit trail; autosaves are not.
    if (trigger === 'save') await this.cases.recordDraftSave(actor, res.id);
    return res;
  }

  @Put(':id/draft')
  @RequirePermissions(PERMISSIONS.VendorCreate)
  @ApiOperation({ summary: 'Save an own draft case (autosave, or ?trigger=save for the button)' })
  async saveDraft(
    @CurrentUser() actor: AuthUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(draftSchema)) body: DraftInput,
    @Query('trigger') trigger?: string,
  ) {
    const res = await this.cases.updateDraftContent(actor, id, body);
    // A "Save draft" click is recorded in the audit trail with what changed; autosaves are not.
    if (trigger === 'save') await this.cases.recordDraftSave(actor, id);
    return res;
  }

  @Delete(':id/draft')
  @RequirePermissions(PERMISSIONS.VendorCreate)
  @ApiOperation({ summary: 'Discard an own draft case' })
  discardDraft(@CurrentUser() actor: AuthUser, @Param('id') id: string) {
    return this.cases.deleteDraft(actor, id);
  }

  @Get()
  @ApiOperation({ summary: 'List cases (own for proposers, all for reviewers)' })
  list(
    @CurrentUser() actor: AuthUser,
    @Query('stage') stage?: string,
    @Query('tier') tier?: string,
    @Query('q') q?: string,
    @Query('queue') queue?: string,
    @Query('ref') ref?: string,
    @Query('status') status?: string,
    @Query('from') from?: string,
    @Query('search') search?: string,
  ) {
    return this.cases.list(actor, {
      stage,
      tier,
      q,
      queue,
      ref,
      status,
      from: parseFrom(from),
      search,
    });
  }

  @Get(':id/audit-trail')
  @ApiOperation({
    summary: "The case's audit trail: who, when, button, stage moves and old → new values",
  })
  auditTrail(@CurrentUser() actor: AuthUser, @Param('id') id: string) {
    return this.cases.auditTrail(actor, id);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Read a case (masked unless vendor:view_sensitive)' })
  get(@CurrentUser() actor: AuthUser, @Param('id') id: string) {
    return this.cases.get(actor, id);
  }

  @Patch(':id')
  @RequirePermissions(PERMISSIONS.VendorEdit)
  @ApiOperation({ summary: 'Edit and resubmit an own draft case (proposer)' })
  async update(
    @CurrentUser() actor: AuthUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(createSchema)) body: CaseCreateInput,
  ) {
    // The form shows the status, but the server decides: PAN, name and date verified together.
    await this.panChecks.assertForSubmit(id, body, categoryIsForeign(body.categoryKey));
    return this.cases.updateDraft(actor, id, body);
  }

  @Post(':id/action')
  @ApiOperation({ summary: 'Workflow action: submit/advance/return/reject/hold/resume/reopen' })
  action(
    @CurrentUser() actor: AuthUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(actionSchema)) body: z.infer<typeof actionSchema>,
  ) {
    return this.cases.action(actor, id, body.action, body.note);
  }

  @Post(':id/infosec-decision')
  @RequirePermissions(PERMISSIONS.WorkflowStageApprove)
  @ApiOperation({ summary: 'InfoSec review decision: approve / reject / send back (with remark)' })
  infosecDecision(
    @CurrentUser() actor: AuthUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(infosecDecisionSchema)) body: z.infer<typeof infosecDecisionSchema>,
  ) {
    return this.cases.infosecDecision(actor, id, body.decision, body.note);
  }

  @Post(':id/stage/:stage/decision')
  @RequirePermissions(PERMISSIONS.WorkflowStageApprove)
  @ApiOperation({
    summary:
      'Stage decision (Evaluation Card, SCM, InfoSec, FCU, Operation or Legal): approve/reject/sendback',
  })
  async stageDecision(
    @CurrentUser() actor: AuthUser,
    @Param('id') id: string,
    @Param('stage') stage: string,
    @Body(new ZodValidationPipe(stageDecisionSchema)) body: z.infer<typeof stageDecisionSchema>,
  ) {
    if (!REVIEW_STAGES.includes(stage as ReviewStage) && !isGateStage(stage)) {
      throw new BadRequestException('Unknown review stage.');
    }
    const result = await this.cases.stageDecision(
      actor,
      id,
      stage as ReviewStage | GateStage,
      body.decision,
      body.note,
      {
        agreement: body.agreement,
        fcu: body.fcu,
      },
    );
    // Legal approved: the agreement is now signed (manual upload by the proposer, or e-sign).
    if (stage === 'legal' && body.decision === 'approve') {
      await this.agreements.startAfterLegal(actor, id);
    }
    return result;
  }

  @Post(':id/legal/correction')
  @RequirePermissions(PERMISSIONS.WorkflowStageApprove)
  @ApiOperation({
    summary:
      'Legal asks for corrections to the agreement (comment required); sent back to the proposer',
  })
  legalCorrection(
    @CurrentUser() actor: AuthUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(legalCorrectionSchema)) body: z.infer<typeof legalCorrectionSchema>,
  ) {
    return this.cases.legalCorrection(actor, id, body.note);
  }

  @Post(':id/draft-agreement/submit')
  @RequirePermissions(PERMISSIONS.VendorEdit)
  @ApiOperation({
    summary: 'Proposer sends the uploaded draft vendor agreement to Legal for approval',
  })
  submitDraftAgreement(@CurrentUser() actor: AuthUser, @Param('id') id: string) {
    return this.cases.submitDraftAgreement(actor, id);
  }

  @Post(':id/sap-decision')
  @RequirePermissions(PERMISSIONS.WorkflowStageApprove)
  @ApiOperation({
    summary: 'SAP confirmation (final stage): approve activates the vendor / reject',
  })
  async sapDecision(
    @CurrentUser() actor: AuthUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(sapDecisionSchema)) body: z.infer<typeof sapDecisionSchema>,
  ) {
    // The vendor is activated only once its agreement is signed.
    if (body.decision === 'approve') await this.agreements.assertReadyForSap(id);
    return this.cases.sapDecision(actor, id, body.decision, body.note);
  }

  @Post(':id/comment')
  @ApiOperation({ summary: 'Add a comment to a case' })
  comment(
    @CurrentUser() actor: AuthUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(commentSchema)) body: z.infer<typeof commentSchema>,
  ) {
    return this.cases.comment(actor, id, body.body);
  }

  @Post(':id/export-log')
  @HttpCode(204)
  @ApiOperation({ summary: 'Audit that the vendor details were downloaded as a PDF' })
  async exportLog(@CurrentUser() actor: AuthUser, @Param('id') id: string) {
    await this.cases.logExport(actor, id);
  }

  @Post(':id/checklist')
  @ApiOperation({ summary: 'Sign off / clear a due-diligence checklist item' })
  checklist(
    @CurrentUser() actor: AuthUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(checklistSchema)) body: z.infer<typeof checklistSchema>,
  ) {
    return this.cases.tickChecklist(actor, id, body.itemId, body.done);
  }
}
