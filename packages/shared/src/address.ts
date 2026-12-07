/** Ownership of the vendor's registered address, asked on the vendor form. */
export const ADDRESS_OWNERSHIPS = ['owned', 'leased', 'rented'] as const;
export type AddressOwnership = (typeof ADDRESS_OWNERSHIPS)[number];

export const ADDRESS_OWNERSHIP_LABELS: Record<AddressOwnership, string> = {
  owned: 'Owned',
  leased: 'Leased',
  rented: 'Rented',
};

export const isAddressOwnership = (v: unknown): v is AddressOwnership =>
  typeof v === 'string' && (ADDRESS_OWNERSHIPS as readonly string[]).includes(v);
