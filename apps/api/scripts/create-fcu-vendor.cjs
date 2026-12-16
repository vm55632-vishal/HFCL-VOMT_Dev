// Create the FCU vendor role, a sample FCU vendor for every Indian state in every company (dummy
// names and example.com emails), and a demo agency login (fcuvendor@vop.local) linked to the HFCL
// Karnataka one. Idempotent; does NOT run the full destructive seed.
// Mirrors create-reviewers.cjs. Run from apps/api: node scripts/create-fcu-vendor.cjs
const fs = require('fs');
const path = require('path');
const { PrismaClient } = require('@prisma/client');
const { ROLES, RoleKey, newId, INDIAN_STATES } = require('@vop/shared');
const { createClient } = require('@supabase/supabase-js');

// Load apps/api/.env for anything not already set (never printed).
const envFile = path.join(__dirname, '..', '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([^#=][^=]*)=(.*)$/.exec(line);
    if (m && process.env[m[1].trim()] === undefined) process.env[m[1].trim()] = m[2];
  }
}

const EMAIL = 'fcuvendor@vop.local';
const NAME = 'FCU Vendor (Demo Agency)';
const AGENCY = 'Demo FCU Agency';
const AGENCY_STATE = 'Karnataka';
const ENTITY = 'HFCL';

/** A dummy agency name and email for a state (never a real firm). */
const sample = (state) => {
  const slug = state.toLowerCase().replace(/[^a-z]+/g, '');
  return {
    name: `${state} Field Verification Services`,
    contactEmail: `fcu.${slug}@example.com`,
  };
};

(async () => {
  const prisma = new PrismaClient();
  const def = ROLES[RoleKey.FcuVendor];

  // 1) Role (and refresh the FCU role, whose permissions are unchanged but harmless to re-sync)
  await prisma.role.upsert({
    where: { key: def.key },
    create: {
      id: newId(),
      key: def.key,
      label: def.label,
      description: def.description,
      builtIn: true,
      permissions: [...def.permissions],
    },
    update: { label: def.label, description: def.description, permissions: [...def.permissions] },
  });

  // 2) One sample FCU vendor per state, in every company
  const entities = await prisma.entity.findMany({ select: { id: true, code: true } });
  let added = 0;
  for (const e of entities) {
    const existing = await prisma.fcuAgency.findMany({
      where: { entityId: e.id },
      select: { name: true },
    });
    const have = new Set(existing.map((a) => a.name.toLowerCase()));
    const rows = INDIAN_STATES.map((state) => ({ state, ...sample(state) }))
      .filter((a) => !have.has(a.name.toLowerCase()))
      .map((a) => ({ id: newId(), entityId: e.id, ...a }));
    if (rows.length) await prisma.fcuAgency.createMany({ data: rows });
    added += rows.length;
  }
  console.log(`OK  ${added} sample FCU vendors added (${INDIAN_STATES.length} states per company)`);

  // 3) The demo agency (HFCL, Karnataka) for the demo login
  const entity = await prisma.entity.findUnique({ where: { code: ENTITY } });
  if (!entity) throw new Error(`No company ${ENTITY}.`);
  let agency = await prisma.fcuAgency.findFirst({ where: { entityId: entity.id, name: AGENCY } });
  if (!agency) {
    agency = await prisma.fcuAgency.create({
      data: {
        id: newId(),
        entityId: entity.id,
        name: AGENCY,
        state: AGENCY_STATE,
        contactEmail: 'fcu.demo@example.com',
      },
    });
  } else {
    agency = await prisma.fcuAgency.update({
      where: { id: agency.id },
      data: { state: AGENCY_STATE, contactEmail: agency.contactEmail || 'fcu.demo@example.com' },
    });
  }

  // 4) App user linked to the agency, with the role in HFCL only
  const user = await prisma.user.upsert({
    where: { email: EMAIL },
    create: {
      id: newId(),
      email: EMAIL,
      name: NAME,
      status: 'ACTIVE',
      authMethod: 'OIDC',
      fcuAgencyId: agency.id,
    },
    update: { name: NAME, status: 'ACTIVE', fcuAgencyId: agency.id },
  });
  await prisma.userEntityRole.upsert({
    where: {
      userId_entityId_roleKey: { userId: user.id, entityId: entity.id, roleKey: def.key },
    },
    create: { id: newId(), userId: user.id, entityId: entity.id, roleKey: def.key },
    update: {},
  });

  // 5) Supabase auth user (same password as the other demo logins)
  const url = process.env.VOP_SUPABASE_URL;
  const serviceRole = process.env.VOP_SUPABASE_SERVICE_ROLE_KEY;
  const password = process.env.VOP_SEED_SUPABASE_PASSWORD;
  if (url && serviceRole && password) {
    const admin = createClient(url, serviceRole, { auth: { persistSession: false } });
    let existingId = null;
    for (let page = 1; ; page++) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
      if (error) throw error;
      const found = data.users.find((u) => u.email && u.email.toLowerCase() === EMAIL);
      if (found) {
        existingId = found.id;
        break;
      }
      if (data.users.length < 1000) break;
    }
    if (existingId) {
      await admin.auth.admin.updateUserById(existingId, {
        password,
        email_confirm: true,
        user_metadata: { name: NAME },
      });
    } else {
      const { error } = await admin.auth.admin.createUser({
        email: EMAIL,
        password,
        email_confirm: true,
        user_metadata: { name: NAME },
      });
      if (error) throw error;
    }
    console.log(`OK  ${def.key} -> login ${EMAIL} (${AGENCY}, ${ENTITY})`);
  } else {
    console.log(`OK  ${def.key} (role + local user; set the Supabase password manually)`);
  }

  await prisma.$disconnect();
  console.log('Done.');
})().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
