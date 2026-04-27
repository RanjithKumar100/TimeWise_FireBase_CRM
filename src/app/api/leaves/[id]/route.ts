import { NextRequest } from 'next/server';
import prisma from '@/lib/database/prisma';
import { getAuthenticatedUser, createErrorResponse, createSuccessResponse } from '@/lib/auth/index';

export async function GET(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const authUser = await getAuthenticatedUser(request);
    if (!authUser) return createErrorResponse('Authentication required', 401);
    if (authUser.role !== 'Admin') return createErrorResponse('Admin access required', 403);

    const leave = await prisma.leave.findUnique({ where: { id: params.id } });
    if (!leave) return createErrorResponse('Leave date not found', 404);

    return createSuccessResponse('Leave date retrieved successfully', { leave });
  } catch (error) {
    console.error('Get leave error:', error);
    return createErrorResponse('Internal server error', 500);
  }
}

export async function DELETE(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const authUser = await getAuthenticatedUser(request);
    if (!authUser) return createErrorResponse('Authentication required', 401);
    if (authUser.role !== 'Admin') return createErrorResponse('Admin access required', 403);

    const leave = await prisma.leave.findUnique({ where: { id: params.id } });
    if (!leave) return createErrorResponse('Leave date not found', 404);

    const deletedLeave = await prisma.leave.delete({ where: { id: params.id } });
    return createSuccessResponse('Leave date deleted successfully', { leave: deletedLeave });
  } catch (error) {
    console.error('Delete leave error:', error);
    return createErrorResponse('Internal server error', 500);
  }
}
