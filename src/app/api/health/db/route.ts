import { NextRequest } from 'next/server';
import prisma from '@/lib/database/prisma';
import { createErrorResponse, createSuccessResponse } from '@/lib/auth/index';

export async function GET(request: NextRequest) {
  try {
    await prisma.$queryRaw`SELECT 1`;
    const userCount = await prisma.user.count();

    return createSuccessResponse('Database connection healthy', {
      status: 'connected',
      database: 'postgresql',
      userCount,
      timestamp: new Date().toISOString(),
    });
  } catch (error: any) {
    console.error('DB health check failed:', error);
    return createErrorResponse('Database connection failed: ' + (error.message || 'Unknown error'), 503);
  }
}
