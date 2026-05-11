/**
 * create-admin.js — TimeWise admin seeder (PostgreSQL / Prisma)
 *
 * Usage:  node scripts/database/create-admin.js
 *    or:  npm run db:seed
 *
 * Requires DATABASE_URL in .env.local
 */

'use strict';

require('dotenv').config({ path: '.env.local' });
const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');

const prisma = new PrismaClient();

const ADMINS = [
  { name: 'LOF Administrator', email: 'admin@lof.internal',     password: 'Lof@Admin2024', role: 'Admin' },
  { name: 'Developer',         email: 'developer@lof.internal', password: 'Dev@2024',       role: 'Developer' },
];

async function main() {
  console.log('\n🌱  TimeWise — Create Admin Accounts (PostgreSQL)');
  console.log('──────────────────────────────────────────────────');

  for (const u of ADMINS) {
    const existing = await prisma.user.findFirst({ where: { email: u.email } });
    if (existing) {
      console.log(`  ⏭️   Already exists: ${u.email} (${existing.role})`);
      continue;
    }
    const hashed = await bcrypt.hash(u.password, 12);
    const created = await prisma.user.create({
      data: { name: u.name, email: u.email, password: hashed, role: u.role, isActive: true },
    });
    console.log(`  ✅  Created ${created.role}: ${created.email}`);
  }

  const total = await prisma.user.count();
  console.log(`\n✔   Done — ${total} total users in timesheet database.\n`);
}

main()
  .catch(e => { console.error('❌  Error:', e.message); process.exit(1); })
  .finally(() => prisma.$disconnect());
