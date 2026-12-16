import { BadRequestException } from '@nestjs/common';
import { DropdownsService } from './dropdowns.service';

const opt = (listKey: string, value: string, active = true) => ({
  id: `${listKey}-${value}`,
  listKey,
  value,
  sortOrder: 10,
  active,
});
const OPTIONS = [
  opt('loan_product', 'EL'),
  opt('loan_product', 'PL'),
  opt('loan_product', 'OLD', false),
  opt('bucket', '12+'),
  opt('related_party', 'Yes'),
  opt('related_party', 'No'),
  opt('appointed_for', 'Plan A'),
];

function service() {
  const prisma = { dropdownOption: { findMany: jest.fn().mockResolvedValue(OPTIONS) } };
  return new DropdownsService(prisma as never, { append: jest.fn() } as never);
}

describe('DropdownsService.assertAgency', () => {
  const base = { categoryKey: 'vendor_collection', agencyRelatedParty: 'No' };

  it('accepts options from the dropdown master', async () => {
    await expect(
      service().assertAgency({
        ...base,
        agencyLoanProducts: ['EL', 'PL'],
        agencyBuckets: ['12+'],
        agencyAppointedFor: 'Plan A',
      }),
    ).resolves.toBeUndefined();
  });

  it('refuses a value that is not in its list, or one that was retired', async () => {
    await expect(
      service().assertAgency({ ...base, agencyLoanProducts: ['EL', 'XYZ'] }),
    ).rejects.toThrow(BadRequestException);
    await expect(service().assertAgency({ ...base, agencyLoanProducts: ['OLD'] })).rejects.toThrow(
      /Loan product: "OLD"/,
    );
    // An option from another list does not count.
    await expect(service().assertAgency({ ...base, agencyBuckets: ['EL'] })).rejects.toThrow(
      BadRequestException,
    );
    await expect(service().assertAgency({ ...base, agencyRelatedParty: 'Maybe' })).rejects.toThrow(
      BadRequestException,
    );
  });

  it('lets a resubmitted case keep an option that has since been retired', async () => {
    await expect(
      service().assertAgency(
        { ...base, agencyLoanProducts: ['OLD'] },
        { agencyLoanProducts: ['OLD'] },
      ),
    ).resolves.toBeUndefined();
  });

  it('checks nothing for other categories', async () => {
    await expect(
      service().assertAgency({
        categoryKey: 'vendor_others_domestic',
        agencyLoanProducts: ['XYZ'],
      }),
    ).resolves.toBeUndefined();
  });
});
