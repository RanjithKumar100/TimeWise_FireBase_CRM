/**
 * seed.ts — TimeWise database seeder (Prisma / PostgreSQL)
 *
 * Creates default Admin and Developer accounts so the app is
 * usable right after `prisma db push`.
 *
 * Called by /api/seed (dev only) and scripts/database/create-admin.js
 */

import prisma from './prisma';
import bcrypt from 'bcryptjs';

const DEFAULT_USERS = [
  {
    name:     'LOF Administrator',
    email:    'admin@lof.internal',
    password: 'Lof@Admin2024',
    role:     'Admin' as const,
  },
  {
    name:     'Developer',
    email:    'developer@lof.internal',
    password: 'Dev@2024',
    role:     'Developer' as const,
  },
];

export async function seedDatabase(): Promise<{ users: number; workLogs: number }> {
  console.log('🌱 Seeding TimeWise PostgreSQL database...');

  let usersCreated = 0;

  for (const u of DEFAULT_USERS) {
    const exists = await prisma.user.findFirst({
      where: { email: u.email },
    });

    if (!exists) {
      const hashed = await bcrypt.hash(u.password, 12);
      await prisma.user.create({
        data: {
          name:     u.name,
          email:    u.email,
          password: hashed,
          role:     u.role,
          isActive: true,
        },
      });
      console.log(`  ✅ Created ${u.role}: ${u.email}`);
      usersCreated++;
    } else {
      console.log(`  ⏭️  Already exists: ${u.email}`);
    }
  }

  const workLogs = await prisma.workLog.count();
  console.log(`🌱 Seed done — ${usersCreated} new users, ${workLogs} existing work logs.`);

  return { users: usersCreated, workLogs };
}
