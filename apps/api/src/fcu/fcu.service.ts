import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  FCU_OFFICE_PROOF_DOC_TYPE,
  FCU_RESIDENTIAL_PROOF_DOC_TYPE,
  PERMISSIONS,
  RoleKey,
  newId,
  vendorStateOf,
} from '@vop/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { FieldEncryptionService } from '../crypto/field-encryption.service';
import { DocumentsService, type UploadedFile } from '../documents/documents.service';
import { NotificationsService } from '../lifecycle/notifications.service';
import { principalCache } from '../auth/principal-cache';
import type { AuthUser } from '../auth/auth-user';

const CLOSED_STAGES = ['approved', 'rejected', 'cancelled'];

/** The proof document types an agency (or in-house FCU) attaches to a "Yes" address check. */
export const FCU_PROOF_DOC_TYPES = [FCU_RESIDENTIAL_PROOF_DOC_TYPE, FCU_OFFICE_PROOF_DOC_TYPE];

const isoDate = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
/** A YYYY-MM-DD string as a date (stored as a date column, so no time zone shift). */
const toDate = (s: string) => new Date(`${s}T00:00:00.000Z`);

export interface AgencyInput {
  name: string;
  contactEmail?: string | null;
  state?: string | null;
}

/**
 * FCU due diligence beyond the decision itself: the FCU vendor agencies (admin), handing a case's
 * address checks to an agency, and the agency's own view of the cases handed to it. An agency user
 * sees only what the field visit needs (vendor name, addresses, contacts) and only while the case
 * is with their agency.
 */
@Injectable()
export class FcuService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly crypto: FieldEncryptionService,
    private readonly documents: DocumentsService,
    private readonly notifications: NotificationsService,
  ) {}

  // ---------- Agencies (admin) ----------

  async listAgencies(activeOnly = false) {
    const agencies = await this.prisma.fcuAgency.findMany({
      where: activeOnly ? { active: true } : {},
      orderBy: [{ state: 'asc' }, { name: 'asc' }],
    });
    if (activeOnly) {
      return agencies.map((a) => ({
        id: a.id,
        name: a.name,
        state: a.state,
        contactEmail: a.contactEmail,
      }));
    }
    const users = await this.prisma.user.findMany({
      where: { fcuAgencyId: { in: agencies.map((a) => a.id) } },
      select: { id: true, name: true, email: true, fcuAgencyId: true },
      orderBy: { name: 'asc' },
    });
    return agencies.map((a) => ({
      id: a.id,
      name: a.name,
      contactEmail: a.contactEmail,
      state: a.state,
      active: a.active,
      users: users
        .filter((u) => u.fcuAgencyId === a.id)
        .map((u) => ({ id: u.id, name: u.name, email: u.email })),
    }));
  }

  async createAgency(actor: AuthUser, input: AgencyInput) {
    try {
      const a = await this.prisma.fcuAgency.create({
        data: {
          id: newId(),
          entityId: actor.entityId ?? '', // filled from the request's company by the scope layer
          name: input.name.trim(),
          contactEmail: input.contactEmail?.trim() || null,
          state: input.state?.trim() || null,
        },
      });
      await this.audit.append({
        action: 'fcu_agency.create',
        entityType: 'FcuAgency',
        entityId: a.id,
        actorId: actor.id,
        detail: { name: a.name },
      });
      return a;
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new ConflictException('An agency with this name already exists.');
      }
      throw e;
    }
  }

  async updateAgency(
    actor: AuthUser,
    id: string,
    changes: {
      name?: string;
      contactEmail?: string | null;
      state?: string | null;
      active?: boolean;
    },
  ) {
    await this.agency(id);
    const a = await this.prisma.fcuAgency.update({
      where: { id },
      data: {
        ...(changes.name !== undefined ? { name: changes.name.trim() } : {}),
        ...(changes.contactEmail !== undefined
          ? { contactEmail: changes.contactEmail?.trim() || null }
          : {}),
        ...(changes.state !== undefined ? { state: changes.state?.trim() || null } : {}),
        ...(changes.active !== undefined ? { active: changes.active } : {}),
      },
    });
    await this.audit.append({
      action: 'fcu_agency.update',
      entityType: 'FcuAgency',
      entityId: id,
      actorId: actor.id,
      detail: { ...changes },
    });
    return a;
  }

  /** Link an existing user to an agency and give them the FCU vendor role in this company. */
  async addAgencyUser(actor: AuthUser, agencyId: string, email: string) {
    const agency = await this.agency(agencyId);
    const user = await this.prisma.user.findUnique({
      where: { email: email.trim().toLowerCase() },
      select: { id: true, name: true, email: true, fcuAgencyId: true },
    });
    if (!user) {
      throw new NotFoundException(
        'No user with this email. They need to sign in once (or be provisioned) first.',
      );
    }
    if (user.fcuAgencyId && user.fcuAgencyId !== agencyId) {
      throw new ConflictException('This user already belongs to another FCU agency.');
    }
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: user.id }, data: { fcuAgencyId: agencyId } }),
      this.prisma.userEntityRole.upsert({
        where: {
          userId_entityId_roleKey: {
            userId: user.id,
            entityId: agency.entityId,
            roleKey: RoleKey.FcuVendor,
          },
        },
        create: {
          id: newId(),
          userId: user.id,
          entityId: agency.entityId,
          roleKey: RoleKey.FcuVendor,
        },
        update: {},
      }),
    ]);
    principalCache.invalidateUser(user.id);
    await this.audit.append({
      action: 'fcu_agency.user_add',
      entityType: 'FcuAgency',
      entityId: agencyId,
      actorId: actor.id,
      detail: { userId: user.id },
    });
    return { id: user.id, name: user.name, email: user.email };
  }

  async removeAgencyUser(actor: AuthUser, agencyId: string, userId: string) {
    const agency = await this.agency(agencyId);
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { fcuAgencyId: true },
    });
    if (!user || user.fcuAgencyId !== agencyId) throw new NotFoundException('User not found.');
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { fcuAgencyId: null } }),
      this.prisma.userEntityRole.deleteMany({
        where: { userId, entityId: agency.entityId, roleKey: RoleKey.FcuVendor },
      }),
    ]);
    principalCache.invalidateUser(userId);
    await this.audit.append({
      action: 'fcu_agency.user_remove',
      entityType: 'FcuAgency',
      entityId: agencyId,
      actorId: actor.id,
      detail: { userId },
    });
    return { removed: true };
  }

  private async agency(id: string) {
    const a = await this.prisma.fcuAgency.findUnique({ where: { id } });
    if (!a) throw new NotFoundException('Agency not found.');
    return a;
  }

  // ---------- FCU review (FCU team) ----------

  private assertFcu(actor: AuthUser) {
    if (!actor.roles.includes('fcu') && !actor.permissions.has(PERMISSIONS.WorkflowManage)) {
      throw new ForbiddenException('Only the FCU team can do this.');
    }
  }

  /** The FCU review's set-up: process owner, dates, who conducts the checks and their answers. */
  async reviewState(actor: AuthUser, caseId: string) {
    this.assertFcu(actor);
    const row = await this.prisma.caseFcu.findUnique({ where: { caseId } });
    if (!row) throw new NotFoundException('This case has no FCU review.');
    const [owner, agency, submittedBy, general] = await Promise.all([
      row.processOwnerId
        ? this.prisma.user.findUnique({
            where: { id: row.processOwnerId },
            select: { name: true },
          })
        : null,
      row.agencyId
        ? this.prisma.fcuAgency.findUnique({
            where: { id: row.agencyId },
            select: { id: true, name: true, state: true, contactEmail: true },
          })
        : null,
      row.agencySubmittedById
        ? this.prisma.user.findUnique({
            where: { id: row.agencySubmittedById },
            select: { name: true },
          })
        : null,
      this.prisma.caseGeneral.findUnique({
        where: { caseId },
        select: { addressState: true, gstin: true },
      }),
    ]);
    // The vendor's state as the proposer gave it (or from the GSTIN), unless already handed off.
    return {
      status: row.status,
      vendorState: row.vendorState ?? vendorStateOf(general?.addressState, general?.gstin),
      processOwnerName: owner?.name ?? null,
      initiatedOn: isoDate(row.initiatedOn),
      conductedBy: row.conductedBy,
      agency,
      handoffOn: isoDate(row.handoffOn),
      agencyStatus: row.agencyStatus,
      residentialCheck: row.residentialCheck,
      officeCheck: row.officeCheck,
      agencySubmittedAt: row.agencySubmittedAt,
      agencySubmittedByName: submittedBy?.name ?? null,
    };
  }

  /** Hand the address checks to an FCU vendor agency (or to another one, while it is pending). */
  async handOff(
    actor: AuthUser,
    caseId: string,
    input: { vendorState: string; agencyId: string; initiatedOn: string; handoffOn: string },
  ) {
    this.assertFcu(actor);
    if (input.handoffOn < input.initiatedOn) {
      throw new BadRequestException('The hand-off date cannot be before the initiation date.');
    }
    const [c, row, agency] = await Promise.all([
      this.prisma.case.findUnique({ where: { id: caseId }, select: { ref: true, stage: true } }),
      this.prisma.caseFcu.findUnique({ where: { caseId } }),
      this.prisma.fcuAgency.findUnique({ where: { id: input.agencyId } }),
    ]);
    if (!c || !row) throw new NotFoundException('Case not found.');
    if (row.status !== 'pending' || CLOSED_STAGES.includes(c.stage)) {
      throw new BadRequestException('This case is not awaiting the FCU review.');
    }
    if (!agency || !agency.active) throw new BadRequestException('Choose an active FCU vendor.');
    if (agency.state && agency.state !== input.vendorState) {
      throw new BadRequestException(`${agency.name} does not cover ${input.vendorState}.`);
    }

    await this.prisma.caseFcu.update({
      where: { caseId },
      data: {
        processOwnerId: actor.id,
        initiatedOn: toDate(input.initiatedOn),
        conductedBy: 'agency',
        agencyId: agency.id,
        handoffOn: toDate(input.handoffOn),
        vendorState: input.vendorState,
        agencyStatus: 'assigned',
        residentialCheck: null,
        officeCheck: null,
        agencySubmittedAt: null,
        agencySubmittedById: null,
      },
    });
    await this.audit.append({
      action: 'case.fcu_handoff',
      entityType: 'Case',
      entityId: caseId,
      actorId: actor.id,
      detail: {
        ref: c.ref,
        agency: agency.name,
        vendorState: input.vendorState,
        initiatedOn: input.initiatedOn,
        handoffOn: input.handoffOn,
      },
    });
    // Tell the agency's people; a failed notification never blocks the hand-off.
    const people = await this.prisma.user.findMany({
      where: { fcuAgencyId: agency.id, status: 'ACTIVE' },
      select: { id: true },
    });
    await Promise.all(
      people.map((p) =>
        this.notifications
          .notify(
            p.id,
            'FCU check assigned',
            `Case ${c.ref} needs address checks.`,
            `/fcu-agency/${caseId}`,
          )
          .catch(() => undefined),
      ),
    );
    return this.reviewState(actor, caseId);
  }

  // ---------- The agency's own work ----------

  private async agencyOf(actor: AuthUser): Promise<string> {
    const u = await this.prisma.user.findUnique({
      where: { id: actor.id },
      select: { fcuAgencyId: true },
    });
    if (!u?.fcuAgencyId) throw new ForbiddenException('You are not linked to an FCU agency.');
    return u.fcuAgencyId;
  }

  /** The case's FCU row, if (and only if) it is handed to this user's agency. */
  private async assigned(actor: AuthUser, caseId: string) {
    const agencyId = await this.agencyOf(actor);
    const row = await this.prisma.caseFcu.findUnique({
      where: { caseId },
      include: { case: { select: { ref: true, stage: true } } },
    });
    // Only while the checks are with the agency: once handed back (or the FCU review is over),
    // the case leaves the agency's view.
    if (
      !row ||
      row.agencyId !== agencyId ||
      row.agencyStatus !== 'assigned' ||
      row.status !== 'pending'
    ) {
      throw new NotFoundException('Case not found.');
    }
    return row;
  }

  async agencyCases(actor: AuthUser) {
    const agencyId = await this.agencyOf(actor);
    const rows = await this.prisma.caseFcu.findMany({
      // Only what still needs the agency; a case drops off once they hand it back.
      where: { agencyId, agencyStatus: 'assigned', status: 'pending' },
      orderBy: { handoffOn: 'desc' },
      select: {
        caseId: true,
        handoffOn: true,
        agencyStatus: true,
        agencySubmittedAt: true,
        case: { select: { ref: true, general: { select: { legalName: true, tradeName: true } } } },
      },
    });
    return rows.map((r) => ({
      id: r.caseId,
      ref: r.case.ref,
      vendorName: r.case.general?.tradeName || r.case.general?.legalName || '',
      handoffOn: isoDate(r.handoffOn),
      status: r.agencyStatus,
      submittedAt: r.agencySubmittedAt,
    }));
  }

  /** Only what the field visit needs: names, addresses and contact numbers. */
  async agencyCase(actor: AuthUser, caseId: string) {
    const row = await this.assigned(actor, caseId);
    const [g, partners, docs] = await Promise.all([
      this.prisma.caseGeneral.findUnique({
        where: { caseId },
        select: {
          legalName: true,
          tradeName: true,
          businessAddress: true,
          addressCity: true,
          addressState: true,
          addressPostalCode: true,
          contactName: true,
          contactPhone: true,
        },
      }),
      this.prisma.partnerDetail.findMany({
        where: { caseId },
        orderBy: { position: 'asc' },
        select: {
          role: true,
          name: true,
          residenceAddressEnc: true,
          mobileEnc: true,
          pincode: true,
        },
      }),
      this.agencyDocs(caseId, actor),
    ]);
    const people = await Promise.all(
      partners.map(async (p) => ({
        role: p.role,
        name: p.name,
        address: await this.crypto.decryptFromString(p.residenceAddressEnc).catch(() => ''),
        pincode: p.pincode,
        mobile: p.mobileEnc ? await this.crypto.decryptFromString(p.mobileEnc).catch(() => '') : '',
      })),
    );
    const office =
      g?.businessAddress?.trim() ||
      [g?.addressCity, g?.addressState, g?.addressPostalCode].filter(Boolean).join(', ');
    return {
      id: caseId,
      ref: row.case.ref,
      vendorName: g?.tradeName || g?.legalName || '',
      legalName: g?.legalName ?? '',
      officeAddress: office,
      contactName: g?.contactName ?? '',
      contactPhone: g?.contactPhone ?? '',
      people,
      handoffOn: isoDate(row.handoffOn),
      status: row.agencyStatus,
      residentialCheck: row.residentialCheck,
      officeCheck: row.officeCheck,
      submittedAt: row.agencySubmittedAt,
      documents: docs,
    };
  }

  private async agencyDocs(caseId: string, actor: AuthUser) {
    const docs = await this.prisma.document.findMany({
      where: { caseId, docType: { in: FCU_PROOF_DOC_TYPES } },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        docType: true,
        filename: true,
        sizeBytes: true,
        status: true,
        createdAt: true,
        uploadedById: true,
      },
    });
    return docs.map(({ uploadedById, ...d }) => ({ ...d, mine: uploadedById === actor.id }));
  }

  private assertOpen(row: {
    agencyStatus: string | null;
    status: string;
    case: { stage: string };
  }) {
    if (row.agencyStatus !== 'assigned' || row.status !== 'pending') {
      throw new BadRequestException('This case has already been handed back.');
    }
    if (CLOSED_STAGES.includes(row.case.stage)) {
      throw new BadRequestException('This case is closed.');
    }
  }

  async agencyUpload(actor: AuthUser, caseId: string, docType: string, file: UploadedFile) {
    if (!FCU_PROOF_DOC_TYPES.includes(docType)) {
      throw new BadRequestException('Unknown document type.');
    }
    const row = await this.assigned(actor, caseId);
    this.assertOpen(row);
    return this.documents.store(actor, caseId, docType, file, undefined, { source: 'fcu_review' });
  }

  async agencyRemove(actor: AuthUser, caseId: string, docId: string) {
    const row = await this.assigned(actor, caseId);
    this.assertOpen(row);
    const doc = await this.prisma.document.findUnique({
      where: { id: docId },
      select: { caseId: true, docType: true },
    });
    if (!doc || doc.caseId !== caseId || !FCU_PROOF_DOC_TYPES.includes(doc.docType)) {
      throw new NotFoundException('File not found.');
    }
    return this.documents.removeFiles(actor, caseId, row.case.stage, [docId]);
  }

  /** The agency's answers; a "Yes" needs at least one proof document. Hands the case back to FCU. */
  async agencySubmit(
    actor: AuthUser,
    caseId: string,
    answers: { residentialAddressCheck: boolean; officeAddressCheck: boolean },
  ) {
    const row = await this.assigned(actor, caseId);
    this.assertOpen(row);
    await this.assertProofs(caseId, answers);
    await this.prisma.caseFcu.update({
      where: { caseId },
      data: {
        residentialCheck: answers.residentialAddressCheck,
        officeCheck: answers.officeAddressCheck,
        agencyStatus: 'submitted',
        agencySubmittedAt: new Date(),
        agencySubmittedById: actor.id,
      },
    });
    await this.audit.append({
      action: 'case.fcu_agency_submit',
      entityType: 'Case',
      entityId: caseId,
      actorId: actor.id,
      detail: {
        ref: row.case.ref,
        residentialAddressCheck: answers.residentialAddressCheck ? 'Yes' : 'No',
        officeAddressCheck: answers.officeAddressCheck ? 'Yes' : 'No',
      },
    });
    if (row.processOwnerId) {
      await this.notifications
        .notify(
          row.processOwnerId,
          'FCU check handed back',
          `The FCU vendor has completed the address checks for ${row.case.ref}.`,
          `/cases/${caseId}`,
        )
        .catch(() => undefined);
    }
    return { submitted: true, ref: row.case.ref };
  }

  /** Every check answered "Yes" must have at least one clean proof document. */
  async assertProofs(
    caseId: string,
    answers: { residentialAddressCheck: boolean; officeAddressCheck: boolean },
  ) {
    const counts = await this.prisma.document.groupBy({
      by: ['docType'],
      where: { caseId, docType: { in: FCU_PROOF_DOC_TYPES }, status: 'CLEAN' },
      _count: { _all: true },
    });
    const has = (t: string) => counts.some((c) => c.docType === t && c._count._all > 0);
    if (answers.residentialAddressCheck && !has(FCU_RESIDENTIAL_PROOF_DOC_TYPE)) {
      throw new BadRequestException(
        'Upload a supporting document for the residential address check.',
      );
    }
    if (answers.officeAddressCheck && !has(FCU_OFFICE_PROOF_DOC_TYPE)) {
      throw new BadRequestException('Upload a supporting document for the office address check.');
    }
  }
}
