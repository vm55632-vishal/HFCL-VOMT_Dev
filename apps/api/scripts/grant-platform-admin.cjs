// Give the Platform Admin role every permission its built-in definition now lists (case documents,
// sensitive fields, audit export...). Adds only: permissions an admin added to the role are kept.
// Idempotent. Run from apps/api: node scripts/grant-platform-admin.cjs
const fs = require('fs');
const path = require('path');
const { PrismaClient } = require('@prisma/client');
const { ROLES, RoleKey } = require('@vop/shared');

const envFile = path.join(__dirname, '..', '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([^#=][^=]*)=(.*)$/.exec(line);
    if (m && process.env[m[1].trim()] === undefined) process.env[m[1].trim()] = m[2];
  }
}

(async () => {
  const prisma = new PrismaClient();
  // The product admin roles: new permissions in the role catalogue (e.g. branding:manage) are added
  // to the copies already in the database. Idempotent.
  for (const key of [RoleKey.PlatformAdmin, RoleKey.SuperAdmin]) {
    const def = ROLES[key];
    const role = await prisma.role.findUnique({ where: { key: def.key } });
    if (!role) {
      console.log(`SKIP ${def.key}: not in the database (run the seed first)`);
      continue;
    }
    const merged = [...new Set([...role.permissions, ...def.permissions])];
    const added = merged.filter((p) => !role.permissions.includes(p));
    await prisma.role.update({
      where: { key: def.key },
      data: { permissions: merged, description: def.description },
    });
    console.log(
      added.length ? `OK  ${def.key} added: ${added.join(', ')}` : `OK  ${def.key}: nothing to add`,
    );
  }
  await prisma.$disconnect();
})().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
