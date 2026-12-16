-- Dropdown master: the options of the questionnaire's dropdowns, managed by admins at
-- /admin/dropdowns like the vendor categories. First used by the Agency details section (Vendor
-- Collection). The value is what a case stores; an option is retired by deactivating it, never
-- deleted or renamed, so earlier cases keep showing what was chosen.
-- Additive and idempotent; apply with:
--   prisma db execute --file prisma/sql/0020-dropdown-master.sql --schema prisma/schema.prisma
CREATE TABLE IF NOT EXISTS dropdown_option (
  id          char(26)    PRIMARY KEY,
  list_key    text        NOT NULL,
  value       text        NOT NULL,
  sort_order  integer     NOT NULL DEFAULT 100,
  active      boolean     NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dropdown_option_list_value_key UNIQUE (list_key, value)
);
CREATE INDEX IF NOT EXISTS dropdown_option_list_idx ON dropdown_option (list_key, active, sort_order);

INSERT INTO dropdown_option (id, list_key, value, sort_order) VALUES
  ('01M9NWX3MA3ANZR1KB7R61YRTJ', 'loan_product', 'EL', 10),
  ('01M9NWX3MANM2EBCVN92XJYJEF', 'loan_product', 'ETW', 20),
  ('01M9NWX3MA6VBZB2B739TK4X8W', 'loan_product', 'LPL', 30),
  ('01M9NWX3MACZBVNX80TKF5S9J4', 'loan_product', 'OMPL', 40),
  ('01M9NWX3MAG23ZCKBFHFST729E', 'loan_product', 'PL', 50),
  ('01M9NWX3MA4B1EPS9GKX5STTGA', 'loan_product', 'Simply', 60),
  ('01M9NWX3MAE40BD2N0NE83Y404', 'loan_product', 'TW', 70),
  ('01M9NWX3MAX6GXB3DDGJ5272MR', 'loan_product', 'UC', 80),
  ('01M9NWX3MABXY6G53CQ269R8VP', 'loan_product', 'X', 90),
  ('01M9NWX3MA5KH3FQPAZ9T8HTC4', 'bucket', '1', 10),
  ('01M9NWX3MADGHW57Q9P35W3WXE', 'bucket', '2', 20),
  ('01M9NWX3MAD5XEDG781MF7CW02', 'bucket', '3', 30),
  ('01M9NWX3MA4PKF1GV4VSJBVAX4', 'bucket', '10', 40),
  ('01M9NWX3MADR77WY64DDKK508A', 'bucket', '11', 50),
  ('01M9NWX3MA2663XGSCR6Z57QNJ', 'bucket', '12', 60),
  ('01M9NWX3MAARN6A1WPYD2CB7GZ', 'bucket', '12+', 70),
  ('01M9NWX3MAMB4JW5MTRQGX7YT9', 'bucket', 'X', 80),
  ('01M9NWX3MA2MPGJ5R3N75TTQD6', 'related_party', 'Yes', 10),
  ('01M9NWX3MADSXYD692HRZRBYWA', 'related_party', 'No', 20),
  ('01M9NWX3MAA98S6QDBVHM227WH', 'appointed_for', 'Plan A', 10),
  ('01M9NWX3MA2AR2SP7EBED2YWVZ', 'appointed_for', 'Plan B', 20),
  ('01M9NWX3MA4AEM917YA2VWAWMN', 'appointed_for', 'Both', 30),
  ('01M9NWX3MA62T1B9HWGK5562F3', 'agency_product', 'CD', 10),
  ('01M9NWX3MAX0SBG593P0FQH4DC', 'agency_product', 'EL', 20),
  ('01M9NWX3MA3VQE94DJQNCHBJDM', 'agency_product', 'ETW', 30),
  ('01M9NWX3MAFM6WP37TF23MDX35', 'agency_product', 'LPL', 40),
  ('01M9NWX3MA5SVXZMWWR36HRBBJ', 'agency_product', 'NEW', 50),
  ('01M9NWX3MACHNA0K4JXP7JPA1A', 'agency_product', 'TWL', 60),
  ('01M9NWX3MAW538G54PDJNYETK3', 'agency_product', 'UCL', 70)
ON CONFLICT (list_key, value) DO NOTHING;

-- The agency details a Vendor Collection case records (null / empty for every other category).
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS agency_loan_products text[] NOT NULL DEFAULT '{}';
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS agency_buckets text[] NOT NULL DEFAULT '{}';
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS agency_products text[] NOT NULL DEFAULT '{}';
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS agency_related_party text;
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS agency_other_business text;
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS agency_additional text;
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS agency_appointed_for text;
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS agency_reason text;
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS agency_targets text;
ALTER TABLE case_general ADD COLUMN IF NOT EXISTS agency_locations text;
