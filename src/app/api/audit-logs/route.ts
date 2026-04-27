import { NextRequest } from 'next/server';
import prisma from '@/lib/database/prisma';
import { getAuthenticatedUser, createErrorResponse, createSuccessResponse } from '@/lib/auth/index';

export async function GET(request: NextRequest) {
  try {
    const authUser = await getAuthenticatedUser(request);
    if (!authUser) return createErrorResponse('Authentication required', 401);
    if (authUser.role !== 'Admin') return createErrorResponse('Admin access required', 403);

    const { searchParams } = new URL(request.url);
    const page = parseInt(searchParams.get('page') || '1', 10);
    const limit = parseInt(searchParams.get('limit') || '50', 10);
    const action = searchParams.get('action');
    const entityType = searchParams.get('entityType');
    const performedByRole = searchParams.get('performedByRole');
    const startDate = searchParams.get('startDate');
    const endDate = searchParams.get('endDate');

    const where: any = {};
    if (action && action !== 'all') where.action = action;
    if (entityType && entityType !== 'all') where.entityType = entityType;
    if (performedByRole && performedByRole !== 'all') where.performedByRole = performedByRole;
    if (startDate || endDate) {
      where.createdAt = {};
      if (startDate) where.createdAt.gte = new Date(startDate);
      if (endDate) where.createdAt.lte = new Date(endDate);
    }

    const skip = (page - 1) * limit;

    const [total, auditLogs] = await Promise.all([
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take: limit }),
    ]);

    return createSuccessResponse('Audit logs retrieved successfully', {
      auditLogs: auditLogs.map(log => ({
        logId: log.logId, action: log.action, entityType: log.entityType, entityId: log.entityId,
        performedBy: log.performedBy, performedByName: log.performedByName, performedByRole: log.performedByRole,
        details: log.details, ipAddress: log.ipAddress, userAgent: log.userAgent,
        createdAt: log.createdAt.toISOString(),
      })),
      pagination: {
        page, limit, total, totalPages: Math.ceil(total / limit),
        hasNext: page < Math.ceil(total / limit), hasPrev: page > 1,
      },
    });
  } catch (error) {
    console.error('Get audit logs error:', error);
    return createErrorResponse('Internal server error', 500);
  }
}
