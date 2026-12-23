import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { GATE_STAGES, PERMISSIONS } from '@vop/shared';
import { ownedBy } from '../cases/case-ownership';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthUser } from '../auth/auth-user';

export interface DashboardStats {
  scope: 'all' | 'own';
  total: number;
  active: number;
  overdue: number;
  reviewRequired: number;
  byStage: { stage: string; count: number }[];
  byTier: { tier: string; count: number }[];
  /** Open cases waiting at each review step right now (gates, parallel reviews, Operation, SAP). */
  pipeline: { stage: string; count: number }[];
  /** Cases raised in each of the last 8 weeks (oldest first), by where they stand now. */
  weekly: {
    weekStart: string;
    total: number;
    active: number;
    approved: number;
    rejected: number;
  }[];
}

const CLOSED = ['approved', 'rejected', 'cancelled'];
const WEEKS = 8;
const SEQUENTIAL = ['operation', 'ey', 'ncm', 'legal', 'sap'];
/** Collection agencies pass these gates (the case's stage) before the parallel reviews. */
const GATES: readonly string[] = GATE_STAGES;

@Injectable()
export class StatsService {
  constructor(private readonly prisma: PrismaService) {}

  /** `from`: only cases raised on or after this date (the dashboard's period filter). */
  async dashboard(actor: AuthUser, from?: Date): Promise<DashboardStats> {
    const canAll = actor.permissions.has(PERMISSIONS.VendorReadAll);
    // Drafts are unsubmitted work in progress, not part of the onboarding pipeline.
    const scope: Prisma.CaseWhereInput = {
      stage: { not: 'draft' },
      ...(from ? { createdAt: { gte: from } } : {}),
      ...(canAll ? {} : { OR: [...ownedBy(actor.id), { assigneeId: actor.id }] }),
    };

    const [total, byStageRaw, byTierRaw, overdue, active, reviewRequired] = await Promise.all([
      this.prisma.case.count({ where: scope }),
      this.prisma.case.groupBy({ by: ['stage'], where: scope, _count: { _all: true } }),
      this.prisma.case.groupBy({ by: ['tier'], where: scope, _count: { _all: true } }),
      this.prisma.case.count({
        where: {
          ...scope,
          onHold: false,
          dueAt: { lt: new Date() },
          // stage is already restricted (no drafts) by scope, so combine instead of overwriting it
          AND: [{ stage: { notIn: ['approved', 'rejected', 'cancelled'] } }],
        },
      }),
      this.prisma.case.count({
        where: { ...scope, AND: [{ stage: { notIn: ['approved', 'rejected', 'cancelled'] } }] },
      }),
      this.prisma.caseVerification.count({
        where: { reviewRequired: true, ...(canAll ? {} : { case: scope }) },
      }),
    ]);

    // Where open cases are waiting: a parallel review is pending on its own table while the case is
    // in review; the sequential steps are the case's current stage.
    const open: Prisma.CaseWhereInput = { ...scope, AND: [{ stage: { notIn: CLOSED } }] };
    const reviewing: Prisma.CaseWhereInput = { ...scope, AND: [{ stage: 'review' }] };
    const since = new Date();
    since.setHours(0, 0, 0, 0);
    since.setDate(since.getDate() - since.getDay() - 7 * (WEEKS - 1)); // Sunday, 8 weeks back
    const [fcu, infosec, legal, bySequential, recent] = await Promise.all([
      this.prisma.case.count({ where: { ...reviewing, fcuStage: { status: 'pending' } } }),
      this.prisma.case.count({ where: { ...reviewing, infosecStage: { status: 'pending' } } }),
      this.prisma.case.count({ where: { ...reviewing, legalStage: { status: 'pending' } } }),
      this.prisma.case.groupBy({
        by: ['stage'],
        where: { ...open, stage: { in: [...GATES, ...SEQUENTIAL] } },
        _count: { _all: true },
      }),
      this.prisma.case.findMany({
        where: { ...scope, AND: [{ createdAt: { gte: from && from > since ? from : since } }] },
        select: { createdAt: true, stage: true },
        take: 5000,
      }),
    ]);
    const seq = (s: string) => bySequential.find((r) => r.stage === s)?._count._all ?? 0;
    const pipeline = [
      ...GATES.map((s) => ({ stage: s, count: seq(s) })),
      { stage: 'fcu', count: fcu },
      { stage: 'infosec', count: infosec },
      { stage: 'legal', count: legal },
      ...SEQUENTIAL.map((s) => ({ stage: s, count: seq(s) })),
    ];
    const weekly = Array.from({ length: WEEKS }, (_, i) => {
      const d = new Date(since);
      d.setDate(d.getDate() + 7 * i);
      return {
        weekStart: d.toISOString().slice(0, 10),
        total: 0,
        active: 0,
        approved: 0,
        rejected: 0,
      };
    });
    for (const c of recent) {
      const i = Math.floor((c.createdAt.getTime() - since.getTime()) / (7 * 864e5));
      const w = weekly[i];
      if (!w) continue;
      w.total++;
      if (c.stage === 'approved') w.approved++;
      else if (c.stage === 'rejected') w.rejected++;
      else if (c.stage !== 'cancelled') w.active++;
    }

    return {
      scope: canAll ? 'all' : 'own',
      pipeline,
      weekly,
      total,
      active,
      overdue,
      reviewRequired,
      byStage: byStageRaw
        .map((r) => ({ stage: r.stage, count: r._count._all }))
        .sort((a, b) => b.count - a.count),
      byTier: byTierRaw.map((r) => ({ tier: r.tier, count: r._count._all })),
    };
  }
}
