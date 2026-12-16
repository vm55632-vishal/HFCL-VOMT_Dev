import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  AGENCY_FIELD_LABELS,
  AGENCY_MULTI_FIELDS,
  AGENCY_SINGLE_FIELDS,
  DROPDOWN_LIST_KEYS,
  categoryHasAgencyDetails,
  newId,
  type DropdownList,
} from '@vop/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { TtlCache } from '../common/ttl-cache';

export interface DropdownOptionView {
  id: string;
  listKey: string;
  value: string;
  sortOrder: number;
  active: boolean;
}

/**
 * The dropdown master: the options of the questionnaire's dropdowns, one list per field. Anyone
 * signed in reads the active options (the form needs them); admins add, reorder and (de)activate
 * them, and every change is audited.
 */
@Injectable()
export class DropdownsService {
  private readonly cache = new TtlCache<DropdownOptionView[]>(30_000);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Every option (admins), or the active ones (the form), in display order. */
  list(includeInactive = false): Promise<DropdownOptionView[]> {
    return this.cache.get(includeInactive ? 'all' : 'active', () =>
      this.prisma.dropdownOption.findMany({
        where: includeInactive ? {} : { active: true },
        orderBy: [{ listKey: 'asc' }, { sortOrder: 'asc' }, { value: 'asc' }],
        select: { id: true, listKey: true, value: true, sortOrder: true, active: true },
      }),
    );
  }

  /** Active options grouped by list, for the form. */
  async grouped(): Promise<Record<DropdownList, string[]>> {
    const out = Object.fromEntries(DROPDOWN_LIST_KEYS.map((k) => [k, [] as string[]])) as Record<
      DropdownList,
      string[]
    >;
    for (const o of await this.list()) out[o.listKey as DropdownList]?.push(o.value);
    return out;
  }

  async create(
    input: { listKey: DropdownList; value: string; sortOrder?: number },
    actorId: string,
  ) {
    const value = input.value.trim();
    const exists = await this.prisma.dropdownOption.findUnique({
      where: { listKey_value: { listKey: input.listKey, value } },
    });
    if (exists) throw new BadRequestException(`"${value}" is already in this list.`);
    const created = await this.prisma.dropdownOption.create({
      data: { id: newId(), listKey: input.listKey, value, sortOrder: input.sortOrder ?? 100 },
    });
    this.cache.clear();
    await this.audit.append({
      action: 'dropdown.create',
      entityType: 'DropdownOption',
      entityId: created.id,
      actorId,
      detail: { listKey: input.listKey, value },
    });
    return created;
  }

  /** Reorder or (de)activate an option. The value itself never changes: cases store it. */
  async update(id: string, changes: { sortOrder?: number; active?: boolean }, actorId: string) {
    const before = await this.prisma.dropdownOption.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Option not found.');
    const after = await this.prisma.dropdownOption.update({
      where: { id },
      data: { sortOrder: changes.sortOrder, active: changes.active },
    });
    this.cache.clear();
    await this.audit.append({
      action: 'dropdown.update',
      entityType: 'DropdownOption',
      entityId: id,
      actorId,
      detail: {
        listKey: before.listKey,
        value: before.value,
        ...(changes.active !== undefined ? { active: changes.active } : {}),
        ...(changes.sortOrder !== undefined ? { sortOrder: changes.sortOrder } : {}),
      },
    });
    return after;
  }

  /**
   * The agency details a case gives must come from the dropdown master. A value the case already
   * holds stays valid after an admin deactivates that option, so a resubmission isn't refused.
   */
  async assertAgency(
    input: { categoryKey: string } & Partial<Record<string, unknown>>,
    held: Partial<Record<string, unknown>> = {},
  ): Promise<void> {
    if (!categoryHasAgencyDetails(input.categoryKey)) return;
    const all = await this.list(true);
    const allowed = (list: string, field: string, v: string) =>
      all.some((o) => o.listKey === list && o.value === v && o.active) ||
      ([] as unknown[]).concat(held[field] ?? []).includes(v);
    const bad: string[] = [];
    for (const [field, list] of Object.entries(AGENCY_MULTI_FIELDS)) {
      for (const v of (input[field] as string[] | undefined) ?? []) {
        if (!allowed(list, field, v))
          bad.push(`${AGENCY_FIELD_LABELS[field as keyof typeof AGENCY_FIELD_LABELS]}: "${v}"`);
      }
    }
    for (const [field, list] of Object.entries(AGENCY_SINGLE_FIELDS)) {
      const v = input[field] as string | undefined;
      if (v && !allowed(list, field, v))
        bad.push(`${AGENCY_FIELD_LABELS[field as keyof typeof AGENCY_FIELD_LABELS]}: "${v}"`);
    }
    if (bad.length) {
      throw new BadRequestException(
        `Choose from the listed options. Not available: ${bad.join('; ')}.`,
      );
    }
  }
}
