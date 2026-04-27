import { NextRequest } from 'next/server';
import prisma from '@/lib/database/prisma';
import { createErrorResponse, createSuccessResponse } from '@/lib/auth/index';
import bcrypt from 'bcryptjs';

export async function POST(request: NextRequest) {
  try {
    const { token, newPassword } = await request.json();

    if (!token || !newPassword) return createErrorResponse('Token and new password are required', 400);
    if (newPassword.length < 6) return createErrorResponse('Password must be at least 6 characters long', 400);

    const resetToken = await prisma.passwordResetToken.findFirst({
      where: { token, used: false, expiresAt: { gt: new Date() } },
    });

    if (!resetToken) return createErrorResponse('Invalid or expired reset token', 400);

    const user = await prisma.user.findFirst({ where: { userId: resetToken.userId, isActive: true } });

    if (!user) {
      await prisma.passwordResetToken.update({ where: { id: resetToken.id }, data: { used: true, usedAt: new Date() } });
      return createErrorResponse('User account not found or deactivated', 404);
    }

    try {
      const hashedPassword = await bcrypt.hash(newPassword, 12);

      await prisma.$transaction([
        prisma.user.update({
          where: { id: user.id },
          data: { password: hashedPassword, updatedAt: new Date() },
        }),
        prisma.passwordResetToken.update({
          where: { id: resetToken.id },
          data: { used: true, usedAt: new Date() },
        }),
        prisma.auditLog.create({
          data: {
            action: 'PASSWORD_CHANGE',
            entityType: 'User',
            entityId: user.userId,
            performedBy: user.userId,
            performedByName: user.name,
            performedByRole: user.role,
            details: { passwordChanged: true, method: 'email_reset' },
            ipAddress: request.headers.get('x-forwarded-for') || request.headers.get('x-real-ip') || 'unknown',
            userAgent: request.headers.get('user-agent') || 'unknown',
          },
        }),
      ]);

      return createSuccessResponse('Password has been reset successfully. You can now login with your new password.');
    } catch (updateError: any) {
      console.error('Error updating password:', updateError);
      return createErrorResponse('Failed to update password. Please try again.', 500);
    }
  } catch (error) {
    console.error('Reset password error:', error);
    return createErrorResponse('Internal server error', 500);
  }
}

// GET endpoint to validate reset token
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const token = searchParams.get('token');

    if (!token) return createErrorResponse('Token is required', 400);

    const resetToken = await prisma.passwordResetToken.findFirst({
      where: { token, used: false, expiresAt: { gt: new Date() } },
    });

    if (!resetToken) return createErrorResponse('Invalid or expired reset token', 400);

    const user = await prisma.user.findFirst({ where: { userId: resetToken.userId, isActive: true } });

    if (!user) return createErrorResponse('User account not found or deactivated', 404);

    return createSuccessResponse('Token is valid', {
      valid: true,
      userEmail: user.email.replace(/(.{2})[^@]*(@.*)/, '$1***$2'),
      expiresAt: resetToken.expiresAt,
    });
  } catch (error) {
    console.error('Validate reset token error:', error);
    return createErrorResponse('Internal server error', 500);
  }
}
