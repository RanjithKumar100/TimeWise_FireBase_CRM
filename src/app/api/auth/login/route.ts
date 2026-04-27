import { NextRequest } from 'next/server';
import bcrypt from 'bcryptjs';
import prisma from '@/lib/database/prisma';
import { generateToken, createErrorResponse, createSuccessResponse } from '@/lib/auth/index';

export async function POST(request: NextRequest) {
  try {
    const { username, password } = await request.json();

    if (!username || !password) {
      return createErrorResponse('Username and password are required', 400);
    }

    // Find user by email or name (case insensitive)
    const user = await prisma.user.findFirst({
      where: {
        isActive: true,
        OR: [
          { email: username.toLowerCase() },
          { name: { equals: username, mode: 'insensitive' } },
        ],
      },
    });

    if (!user) {
      return createErrorResponse('Invalid credentials', 401);
    }

    const isValidPassword = await bcrypt.compare(password, user.password);
    if (!isValidPassword) {
      return createErrorResponse('Invalid credentials', 401);
    }

    const token = generateToken({
      userId: user.userId,
      email: user.email,
      role: user.role,
      name: user.name,
    });

    return createSuccessResponse('Login successful', {
      user: {
        id: user.userId,
        name: user.name,
        email: user.email,
        role: user.role,
        isActive: user.isActive,
      },
    }, token);
  } catch (error) {
    console.error('Login error:', error);
    return createErrorResponse('Internal server error', 500);
  }
}
