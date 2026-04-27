import { NextRequest } from 'next/server';
import bcrypt from 'bcryptjs';
import prisma from '@/lib/database/prisma';
import { getAuthenticatedUser, createErrorResponse, createSuccessResponse } from '@/lib/auth/index';
import emailService from '@/lib/services/email/index';

export async function GET(request: NextRequest) {
  try {
    const authUser = await getAuthenticatedUser(request);
    if (!authUser) return createErrorResponse('Authentication required', 401);
    if (authUser.role !== 'Admin' && authUser.role !== 'Inspection') {
      return createErrorResponse('Admin or Inspection access required', 403);
    }

    const { searchParams } = new URL(request.url);
    const page = parseInt(searchParams.get('page') || '1');
    const limit = parseInt(searchParams.get('limit') || '50');
    const skip = (page - 1) * limit;

    const where: any = {};
    const roleFilter = searchParams.get('role');
    if (roleFilter && ['Admin', 'User', 'Inspection', 'Developer'].includes(roleFilter)) {
      where.role = roleFilter;
    }
    const isActiveFilter = searchParams.get('isActive');
    if (isActiveFilter !== null && isActiveFilter !== '') {
      where.isActive = isActiveFilter === 'true';
    }

    const [users, totalCount] = await Promise.all([
      prisma.user.findMany({
        where,
        select: { userId: true, name: true, email: true, role: true, isActive: true, createdAt: true, updatedAt: true },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.user.count({ where }),
    ]);

    return createSuccessResponse('Users retrieved successfully', {
      users: users.map(u => ({ id: u.userId, name: u.name, email: u.email, role: u.role, isActive: u.isActive, createdAt: u.createdAt, updatedAt: u.updatedAt })),
      pagination: { page, limit, totalCount, totalPages: Math.ceil(totalCount / limit) },
    });
  } catch (error) {
    console.error('Get users error:', error);
    return createErrorResponse('Internal server error', 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const authUser = await getAuthenticatedUser(request);
    if (!authUser) return createErrorResponse('Authentication required', 401);
    if (authUser.role !== 'Admin') return createErrorResponse('Admin access required', 403);

    const { name, email, password, role = 'User' } = await request.json();

    if (!name || !email || !password) return createErrorResponse('Name, email, and password are required', 400);
    if (password.length < 6) return createErrorResponse('Password must be at least 6 characters long', 400);
    if (!['Admin', 'User', 'Inspection', 'Developer'].includes(role)) return createErrorResponse('Invalid role specified', 400);

    const existingUser = await prisma.user.findFirst({
      where: { OR: [{ email: email.toLowerCase() }, { name: { equals: name.trim(), mode: 'insensitive' } }] },
    });
    if (existingUser) return createErrorResponse('User with this email or name already exists', 409);

    const hashedPassword = await bcrypt.hash(password, 12);
    const user = await prisma.user.create({
      data: { name: name.trim(), email: email.toLowerCase().trim(), password: hashedPassword, role: role as any, isActive: true },
    });

    if (emailService.isEmailConfigured()) {
      try {
        const welcomeEmail = emailService.generateWelcomeEmail(user.name, user.email, password, user.role as any);
        await emailService.sendEmail({ to: user.email, subject: welcomeEmail.subject, html: welcomeEmail.html, text: welcomeEmail.text });
      } catch (e) { console.error('Welcome email error:', e); }
    }

    await prisma.auditLog.create({
      data: {
        action: 'CREATE', entityType: 'User', entityId: user.userId,
        performedBy: authUser.userId, performedByName: authUser.name, performedByRole: authUser.role,
        details: { newValues: { name: user.name, email: user.email, role: user.role, isActive: user.isActive }, additionalInfo: 'User created via admin panel' },
        ipAddress: request.headers.get('x-forwarded-for') || 'unknown',
        userAgent: request.headers.get('user-agent') || 'unknown',
      },
    });

    return createSuccessResponse('User created successfully', {
      user: { id: user.userId, name: user.name, email: user.email, role: user.role, isActive: user.isActive, createdAt: user.createdAt, updatedAt: user.updatedAt },
    });
  } catch (error) {
    console.error('Create user error:', error);
    return createErrorResponse('Internal server error', 500);
  }
}
