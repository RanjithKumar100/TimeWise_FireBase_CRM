import { NextRequest } from 'next/server';
import { getAuthenticatedUser, createErrorResponse, createSuccessResponse } from '@/lib/auth/index';
import prisma from '@/lib/database/prisma';

// POST /api/mail-system/clear-notifications - Clear all notification logs
export async function POST(request: NextRequest) {
  try {
    const authUser = await getAuthenticatedUser(request);
    if (!authUser) return createErrorResponse('Authentication required', 401);
    if (authUser.role !== 'Developer') return createErrorResponse('Developer access required', 403);

    const { clearAll } = await request.json();

    if (clearAll) {
      const result = await prisma.notificationLog.deleteMany({});
      console.log(`🗑️ All notification logs cleared by ${authUser.name} (${authUser.userId})`);
      return createSuccessResponse('All notification logs cleared successfully', {
        deletedCount: result.count,
        clearedBy: authUser.name,
        clearedAt: new Date().toISOString(),
      });
    } else {
      const result = await prisma.notificationLog.deleteMany({ where: { emailSent: false } });
      console.log(`🗑️ Failed notification logs cleared by ${authUser.name} (${authUser.userId})`);
      return createSuccessResponse('Failed notification logs cleared successfully', {
        deletedCount: result.count,
        clearedBy: authUser.name,
        clearedAt: new Date().toISOString(),
      });
    }
  } catch (error: any) {
    console.error('Clear notifications error:', error);
    return createErrorResponse(error.message || 'Internal server error', 500);
  }
}
