import { buildTrailSnapshot, describeTrailKey, diffTrailSnapshots } from './case-trail';

describe('case audit trail', () => {
  const base = buildTrailSnapshot({
    category: 'Dealer',
    general: {
      legalName: 'Acme Pvt Ltd',
      pan: 'ABCDE1234F',
      bankAccount: '123456789012',
      isecAccessPii: false,
      spend: 500000,
    },
    partners: [
      { role: 'director', values: { name: 'Asha', pan: 'PQRST6789K', dob: '1980-01-02' } },
      { role: 'director', values: { name: 'Ravi' } },
    ],
    references: [{ contactName: 'Mohan', contactNumber: '9876543210' }],
  });

  it('builds a flat snapshot without empty values', () => {
    expect(base['g.legalName']).toBe('Acme Pvt Ltd');
    expect(base['g.isecAccessPii']).toBe('No');
    expect(base['g.spend']).toBe('500000');
    expect(base['p.director.2.name']).toBe('Ravi');
    expect(base['r.1.contactNumber']).toBe('9876543210');
    expect('g.tradeName' in base).toBe(false);
  });

  it('lists every field entered on the first record (from blank)', () => {
    const changes = diffTrailSnapshots({}, base);
    expect(changes.find((c) => c.key === 'g.legalName')).toMatchObject({
      section: 'Vendor & tax',
      label: 'Legal name',
      from: '',
      to: 'Acme Pvt Ltd',
    });
  });

  it('records old and new values, and removed fields', () => {
    const next: Record<string, string> = { ...base, 'g.legalName': 'Acme Private Limited' };
    delete next['p.director.2.name'];
    const changes = diffTrailSnapshots(base, next);
    expect(changes).toEqual([
      expect.objectContaining({
        key: 'g.legalName',
        from: 'Acme Pvt Ltd',
        to: 'Acme Private Limited',
      }),
      expect.objectContaining({
        key: 'p.director.2.name',
        label: 'Director 2 · Name',
        from: 'Ravi',
        to: '',
      }),
    ]);
  });

  it('masks values that are encrypted at rest', () => {
    const next = {
      ...base,
      'g.pan': 'ABCDE9999F',
      'g.bankAccount': '999988887777',
      'p.director.1.dob': '1981-03-04',
    };
    const byKey = Object.fromEntries(diffTrailSnapshots(base, next).map((c) => [c.key, c]));
    expect(byKey['g.pan']).toMatchObject({ from: 'XXXXX1234F', to: 'XXXXX9999F' });
    expect(byKey['g.bankAccount']?.to).toBe('••••••••7777');
    expect(byKey['p.director.1.dob']?.from).not.toContain('1980');
    expect(byKey['p.director.1.dob']?.to).not.toContain('1981');
  });

  it('still shows a change when the masked values look the same', () => {
    const next = { ...base, 'g.bankAccount': '000000009012' };
    const [c] = diffTrailSnapshots(base, next);
    expect(c?.from).toContain('(previous)');
    expect(c?.to).toContain('(changed)');
  });

  it('records each reference given by the agency, labelled', () => {
    const snap = buildTrailSnapshot({
      general: { agencyBuckets: ['1', '12+'] },
      agencyReferences: [{ name: 'Ravi', occupation: 'Banker', phone: '98765' }],
    });
    expect(snap['g.ar']).toBeUndefined();
    expect(snap['ar.1.name']).toBe('Ravi');
    expect(snap['ar.1.phone']).toBe('98765');
    expect(snap['g.agencyBuckets']).toBe('1, 12+');
    expect(describeTrailKey('ar.1.phone')).toEqual({
      section: 'Reference given by agency',
      label: 'Reference 1 · Phone no.',
    });
  });

  it('labels keys by section', () => {
    expect(describeTrailKey('rc.2.numberOfVehicles')).toEqual({
      section: 'RC limit',
      label: 'RC limit 2 · Number of vehicles',
    });
    expect(describeTrailKey('t.hodEmail').label).toBe('HOD Contact Email');
  });
});
