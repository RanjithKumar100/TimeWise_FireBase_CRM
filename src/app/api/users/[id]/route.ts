import { NextRequest } from 'next/server';
import bcrypt from 'bcryptjs';
import prisma from '@/lib/database/prisma';
import { getAuthenticatedUser, createErrorResponse, createSuccessResponse } from '@/lib/auth/index';

export async function GET(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const authUser = await getAuthenticatedUser(request);
    if (!authUser) return createErrorResponse('Authentication required', 401);
    if (authUser.role !== 'Admin') return createErrorResponse('Admin access required', 403);

    const user = await prisma.user.findFirst({
      where: { userId: params.id },
      select: { userId: true, name: true, email: true, role: true, isActive: true, createdAt: true, updatedAt: true },
    });
    if (!user) return createErrorResponse('User not found', 404);

    const [workLogCount, hoursAgg, lastLog] = await Promise.all([
      prisma.workLog.count({ where: { userId: params.id } }),
      prisma.workLog.aggregate({ where: { userId: params.id }, _sum: { hours: true, minutes: true } }),
      prisma.workLog.findFirst({ where: { userId: params.id }, orderBy: { createdAt: 'desc' }, select: { createdAt: true } }),
    ]);

    const totalHours = (hoursAgg._sum.hours || 0) + (hoursAgg._sum.minutes || 0) / 60;

    return createSuccessResponse('User retrieved successfully', {
      user: { id: user.userId, name: user.name, email: user.email, role: user.role, isActive: user.isActive, createdAt: user.createdAt, updatedAt: user.updatedAt },
      stats: { totalWorkLogs: workLogCount, totalHours, lastActivity: lastLog },
    });
  } catch (error) {
    console.error('Get user error:', error);
    return createErrorResponse('Internal server error', 500);
  }
}

export async function PUT(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const authUser = await getAuthenticatedUser(request);
    if (!authUser) return createErrorResponse('Authentication required', 401);
    if (authUser.role !== 'Admin') return createErrorResponse('Admin access required', 403);

    const user = await prisma.user.findFirst({ where: { userId: params.id } });
    if (!user) return createErrorResponse('User not found', 404);

    const { name, email, role, isActive, password } = await request.json();

    if (user.userId === authUser.userId && isActive === false) {
      return createErrorResponse('You cannot deactivate your own account', 400);
    }

    const oldValues = { name: user.name, email: user.email, role: user.role, isActive: user.isActive };

    const updateData: any = {};
    if (name) updateData.name = name.trim();
    if (email) {
      const existing = await prisma.user.findFirst({ where: { email: email.toLowerCase(), NOT: { userId: params.id } } });
      if (existing) return createErrorResponse('Email already exists', 409);
      updateData.email = email.toLowerCase().trim();
    }
    if (role && ['Admin', 'User', 'Inspection', 'Developer'].includes(role)) updateData.role = role;
    if (typeof isActive === 'boolean') updateData.isActive = isActive;
    if (password && password.length >= 6) updateData.password = await bcrypt.hash(password, 12);

    const updated = await prisma.user.update({ where: { id: user.id }, data: updateData });

    const newValues = { name: updated.name, email: updated.email, role: updated.role, isActive: updated.isActive };
    const hasChanges = JSON.stringify(oldValues) !== JSON.stringify(newValues) || password;
    if (hasChanges) {
      const info = [];
      if (password) info.push('Password changed');
      if (oldValues.role !== newValues.role) info.push(`Role changed from ${oldValues.role} to ${newValues.role}`);
      if (oldValues.isActive !== newValues.isActive) info.push(`Status changed to ${newValues.isActive ? 'Active' : 'Inactive'}`);

      await prisma.auditLog.create({
        data: {
          action: password ? 'PASSWORD_CHANGE' : 'UPDATE', entityType: 'User', entityId: updated.userId,
          performedBy: authUser.userId, performedByName: authUser.name, performedByRole: authUser.role,
          details: { oldValues, newValues, additionalInfo: info.join(', ') || 'User updated via admin panel' },
          ipAddress: request.headers.get('x-forwarded-for') || 'unknown',
          userAgent: request.headers.get('user-agent') || 'unknown',
        },
      });
    }

    return createSuccessResponse('User updated successfully', {
      user: { id: updated.userId, name: updated.name, email: updated.email, role: updated.role, isActive: updated.isActive, createdAt: updated.createdAt, updatedAt: updated.updatedAt },
    });
  } catch (error) {
    console.error('Update user error:', error);
    return createErrorResponse('Internal server error', 500);
  }
}

export async function DELETE(request: NextRequest, { params }: { params: { id: string } }) {
  try {
    const authUser = await getAuthenticatedUser(request);
    if (!authUser) return createErrorResponse('Authentication required', 401);
    if (authUser.role !== 'Admin') return createErrorResponse('Admin access required', 403);

    const user = await prisma.user.findFirst({ where: { userId: params.id } });
    if (!user) return createErrorResponse('User not found', 404);
    if (user.userId === authUser.userId) return createErrorResponse('You cannot delete your own account', 400);

    const workLogCount = await prisma.workLog.count({ where: { userId: params.id } });
    const deletedUserData = { name: user.name, email: user.email, role: user.role, isActive: user.isActive };

    await prisma.user.delete({ where: { id: user.id } });

    await prisma.auditLog.create({
      data: {
        action: 'DELETE', entityType: 'User', entityId: user.userId,
        performedBy: authUser.userId, performedByName: authUser.name, performedByRole: authUser.role,
        details: { oldValues: deletedUserData, additionalInfo: `User deleted. ${workLogCount > 0 ? `Had ${workLogCount} work logs preserved.` : 'No work logs.'}` },
        ipAddress: request.headers.get('x-forwarded-for') || 'unknown',
        userAgent: request.headers.get('user-agent') || 'unknown',
      },
    });

    return createSuccessResponse('User deleted successfully');
  } catch (error) {
    console.error('Delete user error:', error);
    return createErrorResponse('Internal server error', 500);
  }
}
