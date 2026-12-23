import { createSchema, partnerSchema, rcLimitSchema, referenceSchema } from './cases.controller';

const partner = {
  name: 'Anil Sharma',
  dob: '1980-04-15',
  maritalStatus: 'Single',
  gender: 'Male',
  fatherName: 'Ram Sharma',
  pan: 'ABCDE1234F',
  address: '12 MG Road, Mumbai',
  mobile: '9819349395',
  pincode: '400101',
};

const messages = (
  schema: { safeParse: (v: unknown) => { success: boolean; error?: unknown } },
  v: unknown,
) => {
  const r = schema.safeParse(v) as { success: boolean; error?: { issues: { message: string }[] } };
  return r.success ? [] : (r.error?.issues.map((i) => i.message) ?? []);
};

describe('partnerSchema', () => {
  it('accepts a complete, valid partner', () => {
    expect(partnerSchema.safeParse(partner).success).toBe(true);
  });
  it('accepts a married partner with a spouse name', () => {
    expect(
      partnerSchema.safeParse({ ...partner, maritalStatus: 'Married', spouseName: 'Sita' }).success,
    ).toBe(true);
  });
  it('rejects a malformed date of birth, mobile and pin code', () => {
    expect(messages(partnerSchema, { ...partner, dob: '15-04-1980' })).toContain(
      'Date of birth must be a valid date.',
    );
    expect(messages(partnerSchema, { ...partner, mobile: '12345' })).toContain(
      'Mobile must be a 10-digit Indian number.',
    );
    expect(messages(partnerSchema, { ...partner, pincode: '4001' })).toContain(
      'Pin code must be 6 digits.',
    );
  });
  it('rejects a future date of birth', () => {
    expect(messages(partnerSchema, { ...partner, dob: '2999-01-01' })).toContain(
      'Date of birth must be a past date.',
    );
  });
  it('leaves which fields are mandatory to the role (only formats here)', () => {
    expect(partnerSchema.safeParse({ name: 'Anil Sharma' }).success).toBe(true);
  });
  it('rejects an invalid PAN', () => {
    expect(messages(partnerSchema, { ...partner, pan: 'BAD' })).toContain('Enter a valid PAN.');
  });
});

describe('management structure by type of constitution', () => {
  const base = {
    categoryKey: 'vendor_others_domestic',
    legalName: 'Acme Traders',
    businessAddress: '1 Main Road',
    addressCountry: 'India',
    addressState: 'Delhi',
    addressCity: 'Delhi',
    addressPostalCode: '110001',
    addressOwnership: 'owned',
    incorporationDate: '2015-04-01',
    signatoryName: 'Ravi Kumar',
    signatoryPan: 'ABCPK1234F',
    signatoryMobile: '9876543210',
    signatoryEmail: 'ravi@acme.example.com',
    contactName: 'Asha Rao',
    contactEmail: 'asha@acme.example.com',
    contactPhone: '9876501234',
    references: [
      {
        contactName: 'A',
        businessName: 'B',
        registeredAddress: 'C',
        contactNumber: '9819349395',
        email: 'a@b.com',
      },
      {
        contactName: 'D',
        businessName: 'E',
        registeredAddress: 'F',
        contactNumber: '9819349396',
        email: 'd@e.com',
      },
    ],
    isecItHardware: false,
    isecItSoftware: false,
    isecAccessSystem: false,
    isecAccessNetwork: false,
    isecAccessApps: false,
    isecAccessPii: false,
  };
  const { mobile: _mobile, ...person } = partner;
  const paths = (v: unknown) => {
    const r = createSchema.safeParse(v);
    return r.success ? [] : r.error.issues.map((i) => i.path.join('.'));
  };

  it('requires two trade references, except from a collection agency', () => {
    // A complete proprietorship case, otherwise valid.
    const ok = {
      ...base,
      constitution: 'sole_proprietorship',
      partners: [{ ...person, residencePhone: '01342255667' }],
    };
    expect(paths(ok)).toEqual([]);
    expect(paths({ ...ok, references: [base.references[0]] })).toEqual(['references']);
    const agency = { ...ok, categoryKey: 'vendor_collection', references: [] };
    expect(paths(agency)).not.toContain('references');
  });
  it('requires the type of constitution', () => {
    expect(paths({ ...base, partners: [] })).toContain('constitution');
  });
  it('asks the proprietor for a residence phone, not a mobile', () => {
    const proprietor = { ...base, constitution: 'sole_proprietorship' };
    expect(paths({ ...proprietor, partners: [person] })).toEqual(['partners.0.residencePhone']);
    expect(
      paths({ ...proprietor, partners: [{ ...person, residencePhone: '01342255667' }] }),
    ).toEqual([]);
  });
  it('needs the partners of a firm, with their mobile numbers', () => {
    const firm = { ...base, constitution: 'partnership' };
    expect(paths({ ...firm, partners: [] })).toEqual(['partners']);
    expect(paths({ ...firm, partners: [person] })).toEqual(['partners.0.mobile']);
    expect(paths({ ...firm, partners: [partner, partner] })).toEqual([]);
  });
  it('needs only the first five director columns', () => {
    const company = { ...base, constitution: 'private_limited' };
    expect(paths({ ...company, partners: [partner] })).toEqual(['partners.0.officeAddress']);
    expect(
      paths({
        ...company,
        partners: [
          {
            name: 'Subhro Bhaduri',
            gender: 'Male',
            fatherName: 'Santiram Bhaduri',
            officeAddress: '5 Park Street, Kolkata',
            pan: 'ACXPB2045K',
          },
        ],
      }),
    ).toEqual([]);
    expect(paths({ ...company, partners: [{ name: 'X' }] })).toEqual([
      'partners.0.gender',
      'partners.0.fatherName',
      'partners.0.officeAddress',
      'partners.0.pan',
    ]);
  });
  it("does not need a married partner's spouse name", () => {
    const firm = { ...base, constitution: 'partnership' };
    expect(
      paths({ ...firm, partners: [{ ...partner, maritalStatus: 'Married' }, partner] }),
    ).toEqual([]);
  });
  it('takes exactly one Karta for an HUF', () => {
    const karta = { ...person, residencePhone: '01342255667' };
    const huf = { ...base, constitution: 'huf' };
    expect(paths({ ...huf, partners: [karta] })).toEqual([]);
    expect(paths({ ...huf, partners: [karta, karta] })).toEqual(['partners']);
  });
  it('requires the signatory and SPOC details, well formed', () => {
    const v = { ...base, constitution: 'charitable_trust', partners: [] };
    expect(
      paths({
        ...v,
        signatoryPan: undefined,
        signatoryMobile: undefined,
        contactEmail: undefined,
        contactPhone: undefined,
      }),
    ).toEqual(['signatoryPan', 'signatoryMobile', 'contactEmail', 'contactPhone']);
    expect(paths({ ...v, contactPhone: '12345' })).toEqual(['contactPhone']);
    expect(paths({ ...v, contactEmail: 'nope' })).toEqual(['contactEmail']);
  });
  it('lets a foreign signatory go without a PAN, with international numbers', () => {
    const v = {
      ...base,
      categoryKey: 'vendor_foreign_creditor',
      constitution: 'other',
      partners: [],
      signatoryPan: '',
      signatoryMobile: '+44 20 7946 0958',
      contactPhone: '+1 415 555 0132',
      natureOfService: 'Consulting',
      signAgreement: 'yes',
      bankHolderName: 'Globex GmbH',
      bankAccount: 'DE89370400440532013000',
      swiftCode: 'DEUTDEFF',
    };
    expect(paths(v)).toEqual([]);
  });
  it('asks for no people for other constitutions', () => {
    expect(paths({ ...base, constitution: 'charitable_trust', partners: [] })).toEqual([]);
  });

  it('needs the date of incorporation / commencement, not in the future', () => {
    const v = { ...base, constitution: 'charitable_trust', partners: [] };
    const { incorporationDate: _omit, ...without } = v;
    expect(paths(without)).toEqual(['incorporationDate']);
    const nextYear = `${new Date().getFullYear() + 1}-01-01`;
    expect(paths({ ...v, incorporationDate: nextYear })).toEqual(['incorporationDate']);
    expect(paths({ ...v, incorporationDate: '01/04/2015' })).toEqual(['incorporationDate']);
    expect(paths({ ...v, incorporationDate: '2015-04-01' })).toEqual([]);
  });

  it('needs the registered address ownership: owned, leased or rented', () => {
    const v = { ...base, constitution: 'charitable_trust', partners: [] };
    const { addressOwnership: _omit, ...without } = v;
    expect(paths(without)).toEqual(['addressOwnership']);
    expect(createSchema.safeParse({ ...v, addressOwnership: 'mortgaged' }).success).toBe(false);
    for (const o of ['owned', 'leased', 'rented']) {
      expect(paths({ ...v, addressOwnership: o })).toEqual([]);
    }
  });
  it('asks a collection agency whether it is related to the Hero group; no one else', () => {
    const v = { ...base, constitution: 'charitable_trust', partners: [] };
    const agency = { ...v, categoryKey: 'vendor_collection' };
    const agencyOk = {
      ...agency,
      agencyRelatedParty: 'No',
      agencyReferences: [
        {
          name: 'Ravi',
          occupation: 'Banker',
          company: 'ABC Ltd',
          phone: '9876543210',
          feedback: 'Good',
        },
      ],
    };
    expect(paths(agencyOk)).toEqual([]);
    expect(paths(agency)).toEqual(['agencyRelatedParty', 'agencyReferences']);
    expect(
      paths({
        ...agency,
        agencyRelatedParty: 'No',
        agencyReferences: [{ name: 'Ravi', phone: '98' }],
      }),
    ).toEqual([
      'agencyReferences.0.occupation',
      'agencyReferences.0.company',
      'agencyReferences.0.feedback',
    ]);
    expect(
      paths({
        ...agency,
        agencyRelatedParty: 'No',
        agencyLoanProducts: ['EL', 'PL'],
        agencyBuckets: ['12+'],
        agencyAdditional: 'yes',
        agencyReason: 'Coverage in Pune',
        agencyManagers: 2,
        agencyCollectors: 0,
        agencyCanInvest: 'Yes, a dialler',
        agencyDcaPersonMet: 'Mr. Rao, owner',
        agencyDcaOwnership: 'Rented',
        agencyPerfEfficiency1to2: 85,
        agencyPerfTurnover12plus: 0,
        agencyReferences: [
          {
            name: 'Ravi',
            occupation: 'Banker',
            company: 'ABC Ltd',
            phone: '9876543210',
            feedback: 'Good',
          },
        ],
      }),
    ).toEqual([]);
    expect(paths(v)).toEqual([]);
    expect(createSchema.safeParse({ ...agencyOk, agencyPerfSettlement3to6: 101 }).success).toBe(
      false,
    );
    for (const bad of [-1, 2.5, '3']) {
      expect(createSchema.safeParse({ ...agencyOk, agencyFax: bad }).success).toBe(false);
    }
    expect(createSchema.safeParse({ ...agencyOk, agencyAdditional: 'maybe' }).success).toBe(false);
    expect(createSchema.safeParse({ ...agencyOk, agencyLoanProducts: 'EL' }).success).toBe(false);
  });
});

describe('referenceSchema', () => {
  const ref = {
    contactName: 'Ravi Kumar',
    businessName: 'Kumar Motors',
    registeredAddress: '5 Link Road, Pune',
    contactNumber: '+91 98765 43210',
    email: 'ravi@kumarmotors.example.com',
  };
  it('accepts a valid reference', () => {
    expect(referenceSchema.safeParse(ref).success).toBe(true);
  });
  it('rejects a bad email and a bad contact number', () => {
    expect(messages(referenceSchema, { ...ref, email: 'nope' })).toContain(
      'Enter a valid email address.',
    );
    expect(messages(referenceSchema, { ...ref, contactNumber: 'abc' })).toContain(
      'Enter a valid contact number.',
    );
  });
  it('needs the contact name, business name and number', () => {
    expect(
      referenceSchema.safeParse({
        contactName: 'Prabhakar',
        businessName: 'CRIF',
        contactNumber: '9819349395',
        email: '',
      }).success,
    ).toBe(true);
    expect(
      referenceSchema.safeParse({ contactName: 'Prabhakar', contactNumber: '9819349395' }).success,
    ).toBe(false);
    expect(referenceSchema.safeParse({ contactNumber: '9819349395' }).success).toBe(false);
    expect(referenceSchema.safeParse({ contactName: 'Prabhakar' }).success).toBe(false);
  });
  it('accepts an international number written with spaces (foreign vendors)', () => {
    for (const contactNumber of ['+44 20 7946 0958', '+1 (415) 555-0132', '9819349395']) {
      expect(referenceSchema.safeParse({ ...ref, contactNumber }).success).toBe(true);
    }
  });
  it('rejects too few or too many digits', () => {
    for (const contactNumber of ['+1 234', '+1 234 567 890 123 45']) {
      expect(referenceSchema.safeParse({ ...ref, contactNumber }).success).toBe(false);
    }
  });
});

describe('rcLimitSchema', () => {
  it('accepts a valid RC limit row', () => {
    expect(
      rcLimitSchema.safeParse({
        financerName: 'ABC Finance',
        rcLimit: 1500000,
        numberOfVehicles: 3,
      }).success,
    ).toBe(true);
  });
  it('requires a whole number of vehicles of at least 1', () => {
    expect(
      rcLimitSchema.safeParse({ financerName: 'X', rcLimit: 1, numberOfVehicles: 0 }).success,
    ).toBe(false);
    expect(
      rcLimitSchema.safeParse({ financerName: 'X', rcLimit: 1, numberOfVehicles: 1.5 }).success,
    ).toBe(false);
  });
});
