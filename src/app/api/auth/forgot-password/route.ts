import { NextRequest } from 'next/server';
import prisma from '@/lib/database/prisma';
import { createErrorResponse, createSuccessResponse } from '@/lib/auth/index';
import { emailService } from '@/lib/services/email/index';
import crypto from 'crypto';

export async function POST(request: NextRequest) {
  try {
    const { email } = await request.json();

    if (!email) return createErrorResponse('Email is required', 400);

    const emailRegex = /^\w+([.-]?\w+)*@\w+([.-]?\w+)*(\.\w{2,3})+$/;
    if (!emailRegex.test(email)) return createErrorResponse('Please enter a valid email address', 400);

    const user = await prisma.user.findFirst({
      where: { email: email.toLowerCase(), isActive: true },
    });

    // Always return success to prevent email enumeration
    if (!user) {
      return createSuccessResponse(
        'If an account with that email exists, a password reset link has been sent.',
        { sent: true }
      );
    }

    try {
      // Delete existing tokens for this user
      await prisma.passwordResetToken.deleteMany({ where: { userId: user.userId } });

      const token = crypto.randomBytes(32).toString('hex');
      const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

      await prisma.passwordResetToken.create({
        data: { userId: user.userId, userEmail: user.email, token, expiresAt },
      });

      const resetUrl = `${process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:9002'}/reset-password?token=${token}`;
      const emailContent = emailService.generatePasswordResetEmail(user.name, resetUrl, expiresAt);

      const emailSent = await emailService.sendEmail({
        to: user.email,
        subject: emailContent.subject,
        html: emailContent.html,
        text: emailContent.text,
      });

      if (!emailSent) {
        return createErrorResponse('Failed to send password reset email. Please try again later.', 500);
      }

      return createSuccessResponse(
        'If an account with that email exists, a password reset link has been sent.',
        { sent: true, expiresIn: '1 hour' }
      );
    } catch (tokenError: any) {
      console.error('Error creating reset token or sending email:', tokenError);
      return createErrorResponse('Failed to process password reset request. Please try again later.', 500);
    }
  } catch (error) {
    console.error('Forgot password error:', error);
    return createErrorResponse('Internal server error', 500);
  }
}
