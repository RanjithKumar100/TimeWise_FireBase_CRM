import { NextRequest } from 'next/server';
import { getAuthenticatedUser, createErrorResponse, createSuccessResponse } from '@/lib/auth/index';
import prisma from '@/lib/database/prisma';
import os from 'os';

function formatNotificationType(type: string): string {
  const typeMap: Record<string, string> = {
    missing_timesheet: 'Missing Timesheet',
    deadline_reminder: 'Deadline Reminder',
    urgent_reminder: 'Urgent Reminder',
    entry_rejected: 'Entry Rejected',
  };
  return typeMap[type] || type;
}

// GET /api/monitoring - Get live system monitoring data
export async function GET(request: NextRequest) {
  try {
    const authUser = await getAuthenticatedUser(request);
    if (!authUser) return createErrorResponse('Authentication required', 401);
    if (authUser.role !== 'Developer') return createErrorResponse('Developer access required', 403);

    const { searchParams } = new URL(request.url);
    const timeRange = searchParams.get('range') || '24h';

    const now = new Date();
    let startTime = new Date();
    switch (timeRange) {
      case '1h':  startTime = new Date(now.getTime() - 60 * 60 * 1000); break;
      case '6h':  startTime = new Date(now.getTime() - 6 * 60 * 60 * 1000); break;
      case '24h': startTime = new Date(now.getTime() - 24 * 60 * 60 * 1000); break;
      case '7d':  startTime = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000); break;
      default:    startTime = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    }

    const [
      totalUsers, activeUsers,
      totalWorklogs, recentWorklogs,
      totalNotifications, successfulNotifications, failedNotifications,
      recentNotifications, recentAuditLogs, notificationTypeData,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.user.count({ where: { isActive: true } }),
      prisma.workLog.count(),
      prisma.workLog.count({ where: { createdAt: { gte: startTime } } }),
      prisma.notificationLog.count({ where: { sentAt: { gte: startTime } } }),
      prisma.notificationLog.count({ where: { sentAt: { gte: startTime }, emailSent: true } }),
      prisma.notificationLog.count({ where: { sentAt: { gte: startTime }, emailSent: false } }),
      prisma.notificationLog.findMany({
        where: { sentAt: { gte: startTime } },
        orderBy: { sentAt: 'desc' },
        take: 15,
      }),
      prisma.auditLog.findMany({
        where: { createdAt: { gte: startTime } },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
      prisma.notificationLog.groupBy({
        by: ['notificationType'],
        where: { sentAt: { gte: startTime } },
        _count: { _all: true },
        _sum: { emailSent: true } as any,
      }),
    ]);

    const successRate = totalNotifications > 0
      ? ((successfulNotifications / totalNotifications) * 100).toFixed(1)
      : '100.0';

    // Build notification type chart
    const notificationTypesChart = notificationTypeData.map((item: any) => ({
      type: formatNotificationType(item.notificationType),
      total: item._count._all,
      successful: 0, // groupBy with conditional sum not directly supported — placeholder
      failed: 0,
    }));

    // Build hourly email activity chart (simple bucket fill)
    const bucketSize = timeRange === '1h' ? 5 : timeRange === '6h' ? 30 : 60; // minutes
    const bucketCount = timeRange === '1h' ? 12 : timeRange === '6h' ? 12 : 24;
    const buckets: Record<string, { time: string; sent: number; failed: number }> = {};
    for (let i = 0; i < bucketCount; i++) {
      const time = new Date(now.getTime() - (bucketCount - i) * bucketSize * 60 * 1000);
      const key = time.toISOString().substring(0, 16);
      buckets[key] = {
        time: time.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
        sent: 0, failed: 0,
      };
    }
    recentNotifications.forEach(n => {
      const key = n.sentAt.toISOString().substring(0, 16);
      if (buckets[key]) {
        if (n.emailSent) buckets[key].sent++;
        else buckets[key].failed++;
      }
    });

    const recentEvents = [
      ...recentNotifications.map(n => ({
        timestamp: n.sentAt,
        type: 'notification',
        description: `${n.emailSent ? '✅ SENT' : '🚫 BLOCKED'} to ${n.userName} - ${formatNotificationType(n.notificationType)}`,
        status: n.emailSent ? 'success' : 'failed',
        emailSent: n.emailSent,
      })),
      ...recentAuditLogs.map(a => ({
        timestamp: a.createdAt,
        type: 'audit',
        description: `${a.action} ${a.entityType} by ${a.performedByName}`,
        status: 'info',
      })),
    ]
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
      .slice(0, 15);

    const memoryUsage = process.memoryUsage();

    const systemMetrics = {
      timestamp: new Date().toISOString(),
      timeRange,
      server: {
        nodeVersion: process.version,
        platform: process.platform,
        arch: process.arch,
        uptime: process.uptime(),
        memoryUsage,
        heapUsed: memoryUsage.heapUsed,
        heapTotal: memoryUsage.heapTotal,
        rss: memoryUsage.rss,
        external: memoryUsage.external,
        cpuUsage: process.cpuUsage(),
        env: process.env.NODE_ENV,
        hostname: os.hostname(),
        totalMemory: os.totalmem(),
        freeMemory: os.freemem(),
        cpus: os.cpus().length,
        loadAverage: os.loadavg(),
      },
      stats: {
        users: { total: totalUsers, active: activeUsers, inactive: totalUsers - activeUsers },
        worklogs: { total: totalWorklogs, recent: recentWorklogs },
        notifications: {
          total: totalNotifications, successful: successfulNotifications,
          failed: failedNotifications, successRate: parseFloat(successRate),
        },
        database: { type: 'postgresql', status: 'connected' },
      },
      charts: {
        emailActivity: Object.values(buckets),
        notificationTypes: notificationTypesChart,
      },
      recentEvents,
    };

    return createSuccessResponse('Monitoring data retrieved successfully', systemMetrics);
  } catch (error) {
    console.error('Get monitoring data error:', error);
    return createErrorResponse('Internal server error', 500);
  }
}
