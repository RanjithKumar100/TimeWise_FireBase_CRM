import { NextRequest } from 'next/server';
import prisma from '@/lib/database/prisma';
import { getAuthenticatedUser, createErrorResponse, createSuccessResponse } from '@/lib/auth/index';
import { parseAPIDate } from '@/lib/utils/date';
import fs from 'fs';
import path from 'path';

const readSystemConfig = () => {
  try {
    const p = path.join(process.cwd(), 'config/system-config.json');
    if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {}
  return { editTimeLimit: 3 };
};

function canEditLog(log: any, userId: string, userRole: string): boolean {
  if (userRole === 'Admin') return true;
  if (log.userId !== userId) return false;
  const config = readSystemConfig();
  const diff = Math.floor((Date.now() - new Date(log.date).getTime()) / 86400000);
  return diff >= 0 && diff <= (config.editTimeLimit || 3);
}

async function isLeaveDay(date: Date): Promise<boolean> {
  const s = new Date(date); s.setHours(0, 0, 0, 0);
  const e = new Date(date); e.setHours(23, 59, 59, 999);
  return !!(await prisma.leave.findFirst({ where: { date: { gte: s, lte: e } } }));
}

export async function GET(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const authUser = await getAuthenticatedUser(request);
    if (!authUser) return createErrorResponse('Authentication required', 401);

    const workLog = await prisma.workLog.findFirst({ where: { logId: params.id } });
    if (!workLog) return createErrorResponse('Work log not found', 404);
    if (authUser.role !== 'Admin' && workLog.userId !== authUser.userId) return createErrorResponse('Access denied', 403);

    const canEdit = canEditLog(workLog, authUser.userId, authUser.role);
    return createSuccessResponse('Work log retrieved successfully', {
      workLog: {
        id: workLog.logId, date: workLog.date, verticle: workLog.verticle, country: workLog.country,
        task: workLog.task, taskDescription: workLog.taskDescription,
        hours: workLog.hours + workLog.minutes / 60, timeHours: workLog.hours, timeMinutes: workLog.minutes,
        employeeId: workLog.userId, employeeName: workLog.userName, employeeEmail: workLog.userEmail,
        employeeRole: workLog.userRole, createdAt: workLog.createdAt, updatedAt: workLog.updatedAt,
        canEdit, canDelete: canEdit,
      },
    });
  } catch (error) {
    console.error('Get work log error:', error);
    return createErrorResponse('Internal server error', 500);
  }
}

export async function PUT(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const authUser = await getAuthenticatedUser(request);
    if (!authUser) return createErrorResponse('Authentication required', 401);

    const workLog = await prisma.workLog.findFirst({ where: { logId: params.id } });
    if (!workLog) return createErrorResponse('Work log not found', 404);

    if (!canEditLog(workLog, authUser.userId, authUser.role)) {
      const config = readSystemConfig();
      return createErrorResponse(`Edit window expired. You can only edit entries within the last ${config.editTimeLimit || 3} days.`, 403);
    }

    const { date, verticle, country, task, taskDescription, hours, minutes } = await request.json();
    const updateData: any = {};

    if (date) {
      const newDate = parseAPIDate(date);
      if (await isLeaveDay(newDate) && authUser.role !== 'Admin') {
        return createErrorResponse('Cannot create entries on leave days', 400);
      }
      updateData.date = newDate;
    }

    if (verticle) {
      const config = readSystemConfig();
      if (config.availableVerticles && !config.availableVerticles.includes(verticle)) {
        return createErrorResponse('Invalid verticle specified', 400);
      }
      updateData.verticle = verticle;
    }
    if (country) updateData.country = country.trim();
    if (task) updateData.task = task.trim();
    if (taskDescription !== undefined) {
      if (taskDescription.trim().length === 0) return createErrorResponse('Task description cannot be empty', 400);
      if (taskDescription.trim().split(/\s+/).filter((w: string) => w.length > 0).length < 3) {
        return createErrorResponse('Task description must contain at least 3 words', 400);
      }
      updateData.taskDescription = taskDescription.trim();
    }

    if (hours !== undefined && minutes !== undefined) {
      const fh = Math.floor(Number(hours)); const fm = Math.floor(Number(minutes));
      if (fh < 0 || fh > 24 || fm < 0 || fm > 59) return createErrorResponse('Invalid time format.', 400);
      if (fh * 60 + fm < 30) return createErrorResponse('Minimum time is 30 minutes', 400);

      const checkDate = date ? parseAPIDate(date) : workLog.date;
      const s = new Date(checkDate); s.setHours(0, 0, 0, 0);
      const e = new Date(checkDate); e.setHours(23, 59, 59, 999);
      const others = await prisma.workLog.findMany({
        where: { userId: authUser.userId, date: { gte: s, lte: e }, NOT: { logId: params.id }, status: 'approved' },
      });
      const total = others.reduce((sum, l) => sum + l.hours + l.minutes / 60, 0);
      if (total + fh + fm / 60 > 24) return createErrorResponse('Cannot exceed 24 hours per day.', 400);
      updateData.hours = fh; updateData.minutes = fm;
    }

    const updated = await prisma.workLog.update({ where: { id: workLog.id }, data: updateData });

    return createSuccessResponse('Work log updated successfully', {
      workLog: {
        id: updated.logId, date: updated.date, verticle: updated.verticle, country: updated.country,
        task: updated.task, taskDescription: updated.taskDescription,
        hours: updated.hours + updated.minutes / 60, timeHours: updated.hours, timeMinutes: updated.minutes,
        employeeId: updated.userId, employeeName: updated.userName, employeeEmail: updated.userEmail,
        employeeRole: updated.userRole, createdAt: updated.createdAt, updatedAt: updated.updatedAt,
        canEdit: canEditLog(updated, authUser.userId, authUser.role),
        canDelete: canEditLog(updated, authUser.userId, authUser.role),
      },
    });
  } catch (error) {
    console.error('Update work log error:', error);
    return createErrorResponse('Internal server error', 500);
  }
}

export async function DELETE(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const authUser = await getAuthenticatedUser(request);
    if (!authUser) return createErrorResponse('Authentication required', 401);

    const workLog = await prisma.workLog.findFirst({ where: { logId: params.id } });
    if (!workLog) return createErrorResponse('Work log not found', 404);
    if (authUser.role !== 'Admin' && workLog.userId !== authUser.userId) {
      return createErrorResponse('You can only reject your own entries', 403);
    }
    if (authUser.role !== 'Admin' && !canEditLog(workLog, authUser.userId, authUser.role)) {
      const config = readSystemConfig();
      return createErrorResponse(`Reject window expired. You can only reject entries within the last ${config.editTimeLimit || 3} days.`, 403);
    }

    const rejected = await prisma.workLog.update({ where: { id: workLog.id }, data: { status: 'rejected' } });

    if (authUser.role === 'Admin' && authUser.userId !== rejected.userId) {
      await prisma.notificationLog.create({
        data: {
          userId: rejected.userId, userEmail: rejected.userEmail, userName: rejected.userName,
          notificationType: 'entry_rejected',
          rejectedEntry: {
            entryId: rejected.logId, date: rejected.date, task: rejected.task,
            hours: rejected.hours, minutes: rejected.minutes,
            rejectedBy: authUser.userId, rejectedByName: authUser.name || 'Admin',
          },
          sentAt: new Date(), emailSent: false, isRead: false,
        },
      });
    }

    return createSuccessResponse('Work log rejected successfully', {
      workLog: { id: rejected.logId, status: rejected.status, date: rejected.date, userId: rejected.userId, userName: rejected.userName },
    });
  } catch (error) {
    console.error('Reject work log error:', error);
    return createErrorResponse('Internal server error', 500);
  }
}

export async function PATCH(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const authUser = await getAuthenticatedUser(request);
    if (!authUser) return createErrorResponse('Authentication required', 401);
    if (authUser.role !== 'Admin') return createErrorResponse('Only administrators can permanently delete entries', 403);

    const { action } = await request.json();
    if (action !== 'permanent_delete') return createErrorResponse('Invalid action.', 400);

    const workLog = await prisma.workLog.findFirst({ where: { logId: params.id } });
    if (!workLog) return createErrorResponse('Work log not found', 404);
    if (workLog.status !== 'rejected') return createErrorResponse('Only rejected entries can be permanently deleted', 400);

    const deleted = await prisma.workLog.delete({ where: { id: workLog.id } });

    return createSuccessResponse('Work log permanently deleted successfully', {
      workLog: { id: deleted.logId, date: deleted.date, userId: deleted.userId, userName: deleted.userName },
    });
  } catch (error) {
    console.error('Permanent delete error:', error);
    return createErrorResponse('Internal server error', 500);
  }
}
