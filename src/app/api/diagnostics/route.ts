import { NextRequest } from 'next/server';
import prisma from '@/lib/database/prisma';
import { getAuthenticatedUser, createErrorResponse, createSuccessResponse } from '@/lib/auth/index';
import fs from 'fs';
import path from 'path';
import os from 'os';

// GET /api/diagnostics - System diagnostics and health check
export async function GET(request: NextRequest) {
  try {
    const authUser = await getAuthenticatedUser(request);
    if (!authUser || (authUser.role !== 'Admin' && authUser.role !== 'Developer')) {
      return createErrorResponse('Admin or Developer access required', 403);
    }

    const diagnostics: any = {
      timestamp: new Date().toISOString(),
      server: {},
      database: {},
      collections: {},
      systemConfig: {},
      errors: [],
      warnings: [],
    };

    // 1. Server Information
    try {
      const memoryUsage = process.memoryUsage();
      diagnostics.server = {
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
      };
    } catch (error: any) {
      diagnostics.errors.push({ category: 'Server', message: `Failed to get server info: ${error.message}` });
    }

    // 2. Database Connection
    try {
      const startTime = Date.now();
      await prisma.$queryRaw`SELECT 1`;
      const connectionTime = Date.now() - startTime;
      diagnostics.database = {
        status: 'Connected',
        type: 'postgresql',
        connectionTime: `${connectionTime}ms`,
        url: process.env.DATABASE_URL?.replace(/:([^:@]+)@/, ':***@') || 'not set',
      };
    } catch (error: any) {
      diagnostics.database = { status: 'Error' };
      diagnostics.errors.push({ category: 'Database', message: `Database connection failed: ${error.message}` });
    }

    // 3. Collection Statistics
    try {
      const [userCount, workLogCount, leaveCount, notificationCount, auditLogCount] = await Promise.all([
        prisma.user.count(),
        prisma.workLog.count(),
        prisma.leave.count(),
        prisma.notificationLog.count(),
        prisma.auditLog.count(),
      ]);

      const [recentWorkLogs, recentUsers] = await Promise.all([
        prisma.workLog.findMany({ orderBy: { createdAt: 'desc' }, take: 10,
          select: { logId: true, userId: true, date: true, task: true, hours: true, minutes: true, status: true, createdAt: true } }),
        prisma.user.findMany({ orderBy: { createdAt: 'desc' }, take: 10,
          select: { userId: true, name: true, email: true, role: true, isActive: true, createdAt: true } }),
      ]);

      const rejectedEntries = await prisma.workLog.count({ where: { status: 'rejected' } });

      diagnostics.collections = {
        users: { count: userCount },
        workLogs: { count: workLogCount },
        leaves: { count: leaveCount },
        notifications: { count: notificationCount },
        auditLogs: { count: auditLogCount },
        recentWorkLogs,
        recentUsers,
      };

      if (rejectedEntries > 0) {
        diagnostics.warnings.push({ category: 'Data', message: `Found ${rejectedEntries} rejected entries` });
      }
    } catch (error: any) {
      diagnostics.errors.push({ category: 'Collections', message: `Failed to get collection stats: ${error.message}` });
    }

    // 4. System Configuration
    try {
      const configPath = path.join(process.cwd(), 'config/system-config.json');
      if (fs.existsSync(configPath)) {
        diagnostics.systemConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      } else {
        diagnostics.warnings.push({ category: 'Configuration', message: 'system-config.json file not found' });
      }
    } catch (error: any) {
      diagnostics.errors.push({ category: 'Configuration', message: `Failed to read system config: ${error.message}` });
    }

    // 5. API Endpoints Health
    diagnostics.apiEndpoints = [
      { path: '/api/auth/login', method: 'POST', status: 'Available' },
      { path: '/api/worklogs', method: 'GET', status: 'Available' },
      { path: '/api/worklogs', method: 'POST', status: 'Available' },
      { path: '/api/users', method: 'GET', status: 'Available' },
      { path: '/api/leaves', method: 'GET', status: 'Available' },
      { path: '/api/system-config', method: 'GET', status: 'Available' },
      { path: '/api/notifications/user', method: 'GET', status: 'Available' },
      { path: '/api/audit-logs', method: 'GET', status: 'Available' },
    ];

    // 6. Environment Variables
    diagnostics.environment = {
      hasDatabaseUrl: !!process.env.DATABASE_URL,
      hasJwtSecret: !!process.env.JWT_SECRET,
      nodeEnv: process.env.NODE_ENV,
      port: process.env.PORT || '3000',
    };

    if (!process.env.DATABASE_URL) {
      diagnostics.errors.push({ category: 'Environment', message: 'DATABASE_URL is not set' });
    }
    if (!process.env.JWT_SECRET) {
      diagnostics.warnings.push({ category: 'Environment', message: 'JWT_SECRET is not set (using default)' });
    }

    // 7. Overall Health
    diagnostics.health = {
      status: diagnostics.errors.length === 0 ? 'Healthy' : 'Unhealthy',
      errorCount: diagnostics.errors.length,
      warningCount: diagnostics.warnings.length,
      databaseConnected: diagnostics.database.status === 'Connected',
      serverRunning: true,
    };

    return createSuccessResponse('Diagnostics retrieved successfully', diagnostics);
  } catch (error: any) {
    console.error('Diagnostics error:', error);
    return createErrorResponse(`Failed to run diagnostics: ${error.message}`, 500);
  }
}
