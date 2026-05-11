import { NextRequest } from 'next/server';
import prisma from '@/lib/database/prisma';
import { getAuthenticatedUser, createErrorResponse, createSuccessResponse } from '@/lib/auth/index';
import { parseAPIDate } from '@/lib/utils/date';
import { verticleCompanyWhere } from '@/lib/company-filter';
import fs from 'fs';
import path from 'path';

const readSystemConfig = () => {
  try {
    const configFilePath = path.join(process.cwd(), 'config/system-config.json');
    if (fs.existsSync(configFilePath)) return JSON.parse(fs.readFileSync(configFilePath, 'utf8'));
  } catch {}
  return { maxHoursPerDay: 24, allowPastDateEntry: true, allowFutureDate: false, editTimeLimit: 3 };
};

function validateEditWindow(recordDate: Date, userRole: string) {
  if (userRole === 'Admin') return { isValid: true };
  const systemConfig = readSystemConfig();
  const editTimeLimit = systemConfig.editTimeLimit || 3;
  const now = new Date();
  const limitDaysAgo = new Date();
  limitDaysAgo.setDate(now.getDate() - editTimeLimit);
  if (recordDate < limitDaysAgo) return { isValid: false, message: `You can only enter/edit data within the last ${editTimeLimit} days.` };
  if (recordDate > now && !systemConfig.allowFutureDate) return { isValid: false, message: 'You cannot create entries for future dates.' };
  return { isValid: true };
}

async function isLeaveDay(date: Date): Promise<boolean> {
  const startOfDay = new Date(date); startOfDay.setHours(0, 0, 0, 0);
  const endOfDay = new Date(date); endOfDay.setHours(23, 59, 59, 999);
  const leave = await prisma.leave.findFirst({ where: { date: { gte: startOfDay, lte: endOfDay } } });
  return !!leave;
}

export async function GET(request: NextRequest) {
  try {
    const authUser = await getAuthenticatedUser(request);
    if (!authUser) return createErrorResponse('Authentication required', 401);

    const { searchParams } = new URL(request.url);
    const page = parseInt(searchParams.get('page') || '1');
    const limit = parseInt(searchParams.get('limit') || '50');
    const skip = (page - 1) * limit;
    const personalOnly = searchParams.get('personalOnly') === 'true';

    // ── Company filter (mirrors Horilla's CompanyMiddleware) ──────────────────
    const companySlug = searchParams.get('company');
    const where: any = { status: 'approved', ...verticleCompanyWhere(companySlug) };

    if ((authUser.role !== 'Admin' && authUser.role !== 'Inspection') || personalOnly) {
      where.userId = authUser.userId;
    }

    const verticleFilter = searchParams.get('verticle');
    if (verticleFilter) where.verticle = verticleFilter;

    const startDate = searchParams.get('startDate');
    const endDate = searchParams.get('endDate');
    if (startDate || endDate) {
      where.date = {};
      if (startDate) where.date.gte = new Date(startDate);
      if (endDate) where.date.lte = new Date(endDate);
    }

    const [workLogs, totalCount] = await Promise.all([
      prisma.workLog.findMany({ where, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }], skip, take: limit }),
      prisma.workLog.count({ where }),
    ]);

    const systemConfig = readSystemConfig();
    const editTimeLimit = systemConfig.editTimeLimit || 3;

    const enrichedWorkLogs = workLogs.map(log => {
      const daysDiff = Math.floor((Date.now() - new Date(log.date).getTime()) / 86400000);
      const canEdit = log.status !== 'rejected' && (
        authUser.role === 'Admin' || (log.userId === authUser.userId && daysDiff >= 0 && daysDiff <= editTimeLimit)
      );
      return {
        id: log.logId, date: log.date, verticle: log.verticle, country: log.country,
        task: log.task, taskDescription: log.taskDescription,
        hours: log.hours + log.minutes / 60, timeHours: log.hours, timeMinutes: log.minutes,
        status: log.status, employeeId: log.userId, employeeName: log.userName,
        employeeEmail: log.userEmail, employeeRole: log.userRole,
        createdAt: log.createdAt, updatedAt: log.updatedAt, canEdit, canDelete: canEdit,
      };
    });

    return createSuccessResponse('Work logs retrieved successfully', {
      workLogs: enrichedWorkLogs,
      pagination: { page, limit, totalCount, totalPages: Math.ceil(totalCount / limit) },
    });
  } catch (error) {
    console.error('Get work logs error:', error);
    return createErrorResponse('Internal server error', 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const authUser = await getAuthenticatedUser(request);
    if (!authUser) return createErrorResponse('Authentication required', 401);

    const body = await request.json();
    const { date, verticle, country, task, taskDescription, hours, minutes } = body;

    if (!date || !verticle || !country || !task || hours === undefined || minutes === undefined) {
      return createErrorResponse('Date, verticle, country, task, hours, and minutes are required', 400);
    }
    if (!taskDescription || taskDescription.trim().length === 0) {
      return createErrorResponse('Task description is required', 400);
    }
    const wordCount = taskDescription.trim().split(/\s+/).filter((w: string) => w.length > 0).length;
    if (wordCount < 3) return createErrorResponse('Task description must contain at least 3 words', 400);

    const systemConfig = readSystemConfig();
    if (systemConfig.availableVerticles && !systemConfig.availableVerticles.includes(verticle)) {
      return createErrorResponse('Invalid verticle specified', 400);
    }

    const finalHours = Math.floor(Number(hours));
    const finalMinutes = Math.floor(Number(minutes));
    if (finalHours < 0 || finalHours > 24 || finalMinutes < 0 || finalMinutes > 59) {
      return createErrorResponse('Invalid time format. Hours: 0-24, Minutes: 0-59', 400);
    }
    if (finalHours * 60 + finalMinutes < 30) return createErrorResponse('Minimum time is 30 minutes', 400);

    const recordDate = parseAPIDate(date);
    const validation = validateEditWindow(recordDate, authUser.role);
    if (!validation.isValid) return createErrorResponse(validation.message || 'Invalid date', 400);

    if (await isLeaveDay(recordDate) && authUser.role !== 'Admin') {
      return createErrorResponse('Cannot create timesheet entries on company leave days.', 400);
    }

    const startOfDay = new Date(recordDate); startOfDay.setHours(0, 0, 0, 0);
    const endOfDay = new Date(recordDate); endOfDay.setHours(23, 59, 59, 999);

    const existingLogs = await prisma.workLog.findMany({
      where: { userId: authUser.userId, date: { gte: startOfDay, lte: endOfDay }, status: 'approved' },
    });
    const totalHoursForDay = existingLogs.reduce((sum, l) => sum + l.hours + l.minutes / 60, 0);
    const convertedHours = finalHours + finalMinutes / 60;
    if (totalHoursForDay + convertedHours > systemConfig.maxHoursPerDay) {
      return createErrorResponse(`Cannot exceed ${systemConfig.maxHoursPerDay} hours per day.`, 400);
    }

    const user = await prisma.user.findFirst({
      where: { userId: authUser.userId }, select: { name: true, email: true, role: true },
    });

    const workLog = await prisma.workLog.create({
      data: {
        userId: authUser.userId,
        userName: user?.name || authUser.name,
        userEmail: user?.email || authUser.email,
        userRole: user?.role || authUser.role,
        date: recordDate, verticle, country: country.trim(),
        task: task.trim(), taskDescription: taskDescription.trim(),
        hours: finalHours, minutes: finalMinutes, status: 'approved',
      },
    });

    return createSuccessResponse('Work log created successfully', {
      workLog: {
        id: workLog.logId, date: workLog.date, verticle: workLog.verticle, country: workLog.country,
        task: workLog.task, taskDescription: workLog.taskDescription,
        hours: workLog.hours + workLog.minutes / 60, timeHours: workLog.hours, timeMinutes: workLog.minutes,
        employeeId: workLog.userId, employeeName: workLog.userName, employeeEmail: workLog.userEmail,
        employeeRole: workLog.userRole, createdAt: workLog.createdAt, updatedAt: workLog.updatedAt,
        canEdit: true, canDelete: true,
      },
    });
  } catch (error) {
    console.error('Create work log error:', error);
    return createErrorResponse('Internal server error', 500);
  }
}
