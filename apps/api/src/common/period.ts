import { BadRequestException } from '@nestjs/common';

/** Optional start of the period (YYYY-MM-DD, inclusive); cases raised before it are left out. */
export function parseFrom(from?: string): Date | undefined {
  if (!from) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || isNaN(Date.parse(from))) {
    throw new BadRequestException('Use a date for "from" (YYYY-MM-DD).');
  }
  return new Date(`${from}T00:00:00.000Z`);
}
