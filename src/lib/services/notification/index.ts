import prisma from '../../database/prisma';
import { emailService } from '../email';
import fs from 'fs';
import path from 'path';

const isMailSystemEnabled = (): boolean => {
  try {
    const p = path.join(process.cwd(), 'config/system-config.json');
    if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8')).mailSystemEnabled ?? true;
  } catch {}
  return true;
};

const readSystemConfig = () => {
  try {
    const p = path.join(process.cwd(), 'config/system-config.json');
    if (fs.existsSync(p)) return JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch {}
  return { editTimeLimit: 3 };
};

interface MissingEntryInfo {
  userId: string; userName: string; userEmail: string; missingDates: Date[]; daysRemaining: number;
}
interface NotificationResult extends MissingEntryInfo {
  success: boolean; error?: string; skipped?: boolean; skipReason?: string;
}

class NotificationService {

  private async getBusinessDays(startDate: Date, endDate: Date): Promise<Date[]> {
    const days: Date[] = [];
    const cur = new Date(startDate);
    const leaves = await prisma.leave.findMany({ where: { date: { gte: startDate, lte: endDate } } });
    const leaveSet = new Set(leaves.map(l => l.date.toISOString().split('T')[0]));
    while (cur <= endDate) {
      const dow = cur.getDay();
      const ds = cur.toISOString().split('T')[0];
      if (dow !== 0 && dow !== 6 && !leaveSet.has(ds)) days.push(new Date(cur));
      cur.setDate(cur.getDate() + 1);
    }
    return days;
  }

  private calcDaysRemaining(d: Date): number {
    const cfg = readSystemConfig();
    const diff = Math.floor((Date.now() - d.getTime()) / 86400000);
    return Math.max(0, (cfg.editTimeLimit || 3) - diff);
  }

  async checkForMissingEntries(): Promise<MissingEntryInfo[]> {
    const cfg = readSystemConfig();
    const editTimeLimit = cfg.editTimeLimit || 3;
    const today = new Date();
    const limitDaysAgo = new Date(); limitDaysAgo.setDate(today.getDate() - editTimeLimit);
    const yesterday = new Date(); yesterday.setDate(today.getDate() - 1);

    const users = await prisma.user.findMany({ where: { isActive: true, role: 'User' } });
    const result: MissingEntryInfo[] = [];

    for (const user of users) {
      const businessDays = await this.getBusinessDays(limitDaysAgo, today);
      const logs = await prisma.workLog.findMany({
        where: { userId: user.userId, date: { gte: limitDaysAgo, lte: today } },
      });
      const loggedDates = new Set(logs.map(l => l.date.toISOString().split('T')[0]));

      const missing: Date[] = [];
      const yStr = yesterday.toISOString().split('T')[0];

      // Check yesterday first
      const isYesterdayLeave = !!(await prisma.leave.findFirst({
        where: { date: { gte: new Date(yStr + 'T00:00:00Z'), lte: new Date(yStr + 'T23:59:59Z') } },
      }));
      if (yesterday.getDay() !== 0 && yesterday.getDay() !== 6 && !isYesterdayLeave && !loggedDates.has(yStr)) {
        if (this.calcDaysRemaining(yesterday) > 0) missing.push(yesterday);
      }

      for (const bd of businessDays) {
        const ds = bd.toISOString().split('T')[0];
        if (ds === yStr) continue;
        if (!loggedDates.has(ds) && this.calcDaysRemaining(bd) > 0) missing.push(bd);
      }

      if (missing.length > 0) {
        result.push({
          userId: user.userId, userName: user.name, userEmail: user.email,
          missingDates: missing.sort((a, b) => a.getTime() - b.getTime()),
          daysRemaining: Math.min(...missing.map(d => this.calcDaysRemaining(d))),
        });
      }
    }
    return result;
  }

  async sendMissingEntryNotifications(missingEntriesInfo?: MissingEntryInfo[], forceResend = false): Promise<NotificationResult[]> {
    if (!isMailSystemEnabled()) return [];
    if (!missingEntriesInfo) missingEntriesInfo = await this.checkForMissingEntries();

    const results: NotificationResult[] = [];
    for (const info of missingEntriesInfo) {
      try {
        if (!forceResend) {
          const today = new Date(); today.setHours(0, 0, 0, 0);
          const todayEnd = new Date(); todayEnd.setHours(23, 59, 59, 999);
          const existing = await prisma.notificationLog.findFirst({
            where: { userId: info.userId, notificationType: 'missing_timesheet', sentAt: { gte: today, lte: todayEnd } },
          });
          if (existing) {
            results.push({ ...info, success: true, skipped: true, skipReason: 'Already sent today' });
            continue;
          }
        }

        const emailContent = emailService.generateMissingTimesheetEmail(info.userName, info.missingDates, info.daysRemaining);
        const emailSent = await emailService.sendEmail({ to: info.userEmail, subject: emailContent.subject, html: emailContent.html, text: emailContent.text });

        await prisma.notificationLog.create({
          data: {
            userId: info.userId, userEmail: info.userEmail, userName: info.userName,
            notificationType: 'missing_timesheet', missingDates: info.missingDates,
            daysRemaining: info.daysRemaining, sentAt: new Date(),
            emailSent, emailError: emailSent ? null : 'Email sending failed',
          },
        });

        results.push({ ...info, success: emailSent, error: emailSent ? undefined : 'Failed to send email' });
      } catch (err: any) {
        await prisma.notificationLog.create({
          data: {
            userId: info.userId, userEmail: info.userEmail, userName: info.userName,
            notificationType: 'missing_timesheet', missingDates: info.missingDates,
            daysRemaining: info.daysRemaining, sentAt: new Date(), emailSent: false, emailError: err.message,
          },
        }).catch(() => {});
        results.push({ ...info, success: false, error: err.message });
      }
    }
    return results;
  }

  async getNotificationStats(days = 30) {
    const startDate = new Date(); startDate.setDate(startDate.getDate() - days);

    const [total, successful, byType, recent] = await Promise.all([
      prisma.notificationLog.count({ where: { createdAt: { gte: startDate } } }),
      prisma.notificationLog.count({ where: { createdAt: { gte: startDate }, emailSent: true } }),
      prisma.notificationLog.groupBy({
        by: ['notificationType'],
        where: { createdAt: { gte: startDate } },
        _count: { _all: true },
      }),
      prisma.notificationLog.findMany({ where: { createdAt: { gte: startDate } }, orderBy: { createdAt: 'desc' }, take: 50 }),
    ]);

    return {
      totalNotifications: total, successfulNotifications: successful,
      failedNotifications: total - successful, notificationsByType: byType, recentNotifications: recent,
    };
  }
}

export const notificationService = new NotificationService();
export default notificationService;
