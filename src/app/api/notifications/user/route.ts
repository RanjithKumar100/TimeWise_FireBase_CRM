import { NextRequest } from 'next/server';
import prisma from '@/lib/database/prisma';
import { getAuthenticatedUser, createErrorResponse, createSuccessResponse } from '@/lib/auth/index';

function formatNotificationMessage(notification: any): string {
  switch (notification.notificationType) {
    case 'entry_rejected': {
      const e = notification.rejectedEntry as any;
      return `Your timesheet entry for ${e?.task} on ${new Date(e?.date).toLocaleDateString()} was rejected by ${e?.rejectedByName}`;
    }
    case 'missing_timesheet': {
      const count = notification.missingDates?.length || 0;
      return `You have ${count} missing timesheet ${count === 1 ? 'entry' : 'entries'}`;
    }
    case 'deadline_reminder':
      return 'Deadline reminder: Please complete your timesheet entries';
    case 'urgent_reminder':
      return 'Urgent: Complete your timesheet entries immediately';
    default:
      return 'You have a new notification';
  }
}

export async function GET(request: NextRequest) {
  try {
    const authUser = await getAuthenticatedUser(request);
    if (!authUser) return createErrorResponse('Authentication required', 401);

    const { searchParams } = new URL(request.url);
    const page = parseInt(searchParams.get('page') || '1');
    const limit = parseInt(searchParams.get('limit') || '20');
    const unreadOnly = searchParams.get('unreadOnly') === 'true';
    const skip = (page - 1) * limit;

    const where: any = { userId: authUser.userId };
    if (unreadOnly) where.isRead = false;

    const [notifications, totalCount] = await Promise.all([
      prisma.notificationLog.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take: limit }),
      prisma.notificationLog.count({ where }),
    ]);

    const formatted = notifications.map(n => ({
      id: n.notificationId, type: n.notificationType,
      message: formatNotificationMessage(n), date: n.createdAt, isRead: n.isRead,
      data: n.notificationType === 'entry_rejected' ? n.rejectedEntry : { missingDates: n.missingDates, daysRemaining: n.daysRemaining },
    }));

    return createSuccessResponse('User notifications retrieved successfully', {
      notifications: formatted,
      pagination: { page, limit, totalCount, totalPages: Math.ceil(totalCount / limit), hasMore: page * limit < totalCount },
    });
  } catch (error) {
    console.error('Get notifications error:', error);
    return createErrorResponse('Internal server error', 500);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const authUser = await getAuthenticatedUser(request);
    if (!authUser) return createErrorResponse('Authentication required', 401);

    const { notificationIds, markAsRead = true } = await request.json();
    if (!notificationIds || !Array.isArray(notificationIds)) {
      return createErrorResponse('Invalid notification IDs provided', 400);
    }

    const result = await prisma.notificationLog.updateMany({
      where: { notificationId: { in: notificationIds }, userId: authUser.userId },
      data: { isRead: markAsRead, readAt: markAsRead ? new Date() : null },
    });

    return createSuccessResponse('Notifications updated successfully', { updated: result.count });
  } catch (error) {
    console.error('Update notifications error:', error);
    return createErrorResponse('Internal server error', 500);
  }
}
