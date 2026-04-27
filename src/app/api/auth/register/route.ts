import { NextRequest } from 'next/server';
import bcrypt from 'bcryptjs';
import prisma from '@/lib/database/prisma';
import { generateToken, createErrorResponse, createSuccessResponse } from '@/lib/auth/index';
import emailService from '@/lib/services/email/index';

export async function POST(request: NextRequest) {
  try {
    const { name, email, password, role = 'User' } = await request.json();

    if (!name || !email || !password) {
      return createErrorResponse('Name, email, and password are required', 400);
    }
    if (password.length < 6) {
      return createErrorResponse('Password must be at least 6 characters long', 400);
    }
    if (!['Admin', 'User'].includes(role)) {
      return createErrorResponse('Invalid role specified', 400);
    }

    const existingUser = await prisma.user.findFirst({
      where: {
        OR: [
          { email: email.toLowerCase() },
          { name: { equals: name.trim(), mode: 'insensitive' } },
        ],
      },
    });

    if (existingUser) {
      return createErrorResponse('User with this email or name already exists', 409);
    }

    const hashedPassword = await bcrypt.hash(password, 12);

    const user = await prisma.user.create({
      data: {
        name: name.trim(),
        email: email.toLowerCase().trim(),
        password: hashedPassword,
        role: role as any,
        isActive: true,
      },
    });

    if (emailService.isEmailConfigured()) {
      try {
        const welcomeEmail = emailService.generateWelcomeEmail(user.name, user.email, password, user.role as any);
        await emailService.sendEmail({ to: user.email, subject: welcomeEmail.subject, html: welcomeEmail.html, text: welcomeEmail.text });
      } catch (emailError) {
        console.error('Error sending welcome email:', emailError);
      }
    }

    const token = generateToken({ userId: user.userId, email: user.email, role: user.role, name: user.name });

    return createSuccessResponse('User created successfully', {
      user: { id: user.userId, name: user.name, email: user.email, role: user.role, isActive: user.isActive },
    }, token);
  } catch (error) {
    console.error('Registration error:', error);
    return createErrorResponse('Internal server error', 500);
  }
}
