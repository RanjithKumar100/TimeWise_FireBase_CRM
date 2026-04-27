/**
 * MongoDB connector — deprecated.
 * TimeWise now uses PostgreSQL via Prisma.
 * This file is kept as a stub to satisfy any legacy imports during transition.
 */

// No-op async function that resolves immediately (no MongoDB connection needed)
async function dbConnect(): Promise<void> {
  // noop — database is now PostgreSQL via Prisma
}

export async function checkConnection(): Promise<boolean> {
  return true;
}

export function getConnectionStats() {
  return { type: 'postgresql', status: 'managed by Prisma' };
}

export default dbConnect;
