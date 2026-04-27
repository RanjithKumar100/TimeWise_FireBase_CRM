import { NextRequest } from 'next/server';
import prisma from '@/lib/database/prisma';
import { getAuthenticatedUser, createErrorResponse, createSuccessResponse } from '@/lib/auth/index';
import { parseAPIDate } from '@/lib/utils/date';

export async function GET(request: NextRequest) {
  try {
    const authUser = await getAuthenticatedUser(request);
    if (!authUser) return createErrorResponse('Authentication required', 401);

    const { searchParams } = new URL(request.url);
    const startDate = searchParams.get('startDate');
    const endDate = searchParams.get('endDate');

    const where: any = {};
    if (startDate || endDate) {
      where.date = {};
      if (startDate) where.date.gte = new Date(startDate);
      if (endDate) where.date.lte = new Date(endDate);
    }

    const leaves = await prisma.leave.findMany({ where, orderBy: { date: 'asc' } });
    return createSuccessResponse('Leave dates retrieved successfully', { leaves });
  } catch (error) {
    console.error('Get leaves error:', error);
    return createErrorResponse('Internal server error', 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const authUser = await getAuthenticatedUser(request);
    if (!authUser) return createErrorResponse('Authentication required', 401);
    if (authUser.role !== 'Admin') return createErrorResponse('Admin access required', 403);

    const { date, description } = await request.json();
    if (!date) return createErrorResponse('Date is required', 400);

    const leaveDate = parseAPIDate(date);
    if (isNaN(leaveDate.getTime())) return createErrorResponse('Invalid date format', 400);

    const startOfDay = new Date(leaveDate);
    startOfDay.setHours(0, 0, 0, 0);
    const endOfDay = new Date(leaveDate);
    endOfDay.setHours(23, 59, 59, 999);

    const existingLeave = await prisma.leave.findFirst({ where: { date: { gte: startOfDay, lte: endOfDay } } });
    if (existingLeave) return createErrorResponse('Leave date already exists', 400);

    const leave = await prisma.leave.create({
      data: { date: leaveDate, description: description?.trim() || null, createdBy: authUser.userId },
    });

    return createSuccessResponse('Leave date created successfully', { leave });
  } catch (error) {
    console.error('Create leave error:', error);
    return createErrorResponse('Internal server error', 500);
  }
}
