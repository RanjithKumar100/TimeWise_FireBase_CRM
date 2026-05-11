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
    // ── Company filter (same concept as Horilla's selected_company) ───────────
    // If caller passes ?company=trg, filter to that company only.
    // Super-admin passes no company param to see all.
    const companyFilter = searchParams.get('company');
    if (companyFilter) {
      where.companyId = companyFilter;
    }

    // ── Admin scoping: fetch only users assigned to this admin ───────────────
    // Admins are scoped to their assigned employees via the platform hierarchy.
    // SuperAdmin and Inspection roles see all users (no scope restriction).
    if (authUser.role === 'Admin') {
      try {
        const platformUrl = process.env.NEXT_PUBLIC_LOF_API_URL ?? 'http://localhost:8000';
        const scopeRes = await fetch(
          `${platformUrl}/scope/users?admin_email=${encodeURIComponent(authUser.email)}`,
          {
            headers: { 'Authorization': request.headers.get('authorization') ?? '' },
            signal: AbortSignal.timeout(5000),
          }
        );
        if (scopeRes.ok) {
          const scopeData = await scopeRes.json();
          // scope === 'all' means super_admin equivalent — no filter
          if (scopeData.scope === 'scoped' && Array.isArray(scopeData.emails)) {
            if (scopeData.emails.length === 0) {
              // Admin has no assigned users — return empty
              return createSuccessResponse('Users retrieved successfully', {
                users: [], pagination: { page: 1, limit, totalCount: 0, totalPages: 0 },
              });
            }
            where.email = { in: scopeData.emails };
          }
        }
      } catch (scopeErr) {
        // Platform unreachable — fail permissive (show all) to avoid lockout
        console.warn('[timewise] scope check failed (non-fatal):', scopeErr);
      }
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

    const { name, email, password, role = 'User', companyId } = await request.json();

    if (!name || !email || !password) return createErrorResponse('Name, email, and password are required', 400);
    if (password.length < 6) return createErrorResponse('Password must be at least 6 characters long', 400);
    if (!['Admin', 'User', 'Inspection', 'Developer'].includes(role)) return createErrorResponse('Invalid role specified', 400);

    const existingUser = await prisma.user.findFirst({
      where: { OR: [{ email: email.toLowerCase() }, { name: { equals: name.trim(), mode: 'insensitive' } }] },
    });
    if (existingUser) return createErrorResponse('User with this email or name already exists', 409);

    const hashedPassword = await bcrypt.hash(password, 12);
    const user = await prisma.user.create({
      data: { name: name.trim(), email: email.toLowerCase().trim(), password: hashedPassword, role: role as any, isActive: true, companyId: companyId ?? null },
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
        details: { newValues: { name: user.name, email: user.email, role: user.role, isActive: user.isActive }, additionalInfo: 'User created via TimeWise admin panel' },
        ipAddress: request.headers.get('x-forwarded-for') || 'unknown',
        userAgent: request.headers.get('user-agent') || 'unknown',
      },
    });

    // ── Register in Platform global employee directory (fire-and-forget) ──────
    // This ensures every user created locally in TimeWise also lands in
    // platform.employees as a global record. The platform will link back the
    // timewise_user_id so agents can resolve this person across all systems.
    // Non-blocking: TimeWise user is already created above — platform sync
    // failure must never fail the local creation.
    const platformRole = role === 'Admin' ? 'admin' : 'employee';
    _syncToPlatform({
      full_name:       user.name,
      email:           user.email,
      role:            platformRole,
      timewise_user_id: user.userId,
    }).catch(err => console.warn('[timewise] platform sync failed (non-fatal):', err));

    return createSuccessResponse('User created successfully', {
      user: { id: user.userId, name: user.name, email: user.email, role: user.role, isActive: user.isActive, createdAt: user.createdAt, updatedAt: user.updatedAt },
    });
  } catch (error) {
    console.error('Create user error:', error);
    return createErrorResponse('Internal server error', 500);
  }
}

/**
 * Sync a locally-created TimeWise user into the Platform global employee
 * directory. Called fire-and-forget after local creation succeeds.
 *
 * Strategy:
 *  1. Try POST /employees — creates a new global record
 *  2. If 409 (already exists by email) — PATCH to update timewise_user_id only
 *
 * The platform endpoint stores the timewise_user_id so the Attendance Agent
 * can write WorkLog entries for this person after a travel booking.
 */
async function _syncToPlatform(data: {
  full_name: string;
  email: string;
  role: string;
  timewise_user_id: string;
}): Promise<void> {
  const platformUrl = process.env.NEXT_PUBLIC_LOF_API_URL ?? 'http://localhost:8000';

  // We need a platform service token — for now use the internal service header.
  // In production this would be a machine-to-machine service account token.
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const serviceToken = process.env.PLATFORM_SERVICE_TOKEN;
  if (serviceToken) headers['Authorization'] = `Bearer ${serviceToken}`;

  // Try to create in platform
  const res = await fetch(`${platformUrl}/employees`, {
    method:  'POST',
    headers,
    body: JSON.stringify({
      full_name: data.full_name,
      email:     data.email,
      role:      data.role,
    }),
  });

  if (res.ok) {
    console.log(`[timewise] Synced ${data.email} to platform.employees`);
    return;
  }

  if (res.status === 409) {
    // Already exists — just update the timewise_user_id link
    // GET by email first, then PATCH
    const getRes = await fetch(
      `${platformUrl}/employees/by-email/${encodeURIComponent(data.email)}`,
      { headers }
    );
    if (getRes.ok) {
      const emp = await getRes.json();
      await fetch(`${platformUrl}/employees/${emp.id}`, {
        method:  'PUT',
        headers,
        body: JSON.stringify({ timewise_user_id: data.timewise_user_id }),
      });
      console.log(`[timewise] Linked timewise_user_id for existing employee ${data.email}`);
    }
    return;
  }

  console.warn(`[timewise] platform sync returned ${res.status} for ${data.email}`);
}
