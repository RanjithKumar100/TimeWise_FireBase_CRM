import { NextRequest } from 'next/server';
import { getAuthenticatedUser, createErrorResponse, createSuccessResponse } from '@/lib/auth/index';

/**
 * GET /api/auth/me
 *
 * Stateless — validates the JWT and returns the payload directly.
 * No MongoDB lookup needed: the token already carries userId, name, role, email.
 * This keeps auth working even when the timesheet MongoDB is unavailable.
 */
export async function GET(request: NextRequest) {
  try {
    const authUser = await getAuthenticatedUser(request);
    if (!authUser) {
      return createErrorResponse('Authentication required', 401);
    }

    return createSuccessResponse('User data retrieved', {
      user: {
        id:       authUser.userId,
        name:     authUser.name,
        email:    authUser.email,
        role:     authUser.role,
        isActive: true,
      },
    });
  } catch (error) {
    console.error('Get user error:', error);
    return createErrorResponse('Internal server error', 500);
  }
}
