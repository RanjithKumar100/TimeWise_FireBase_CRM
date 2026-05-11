/**
 * LOF Portal SSO Exchange — TimeWise
 * ────────────────────────────────────
 * Accepts a LOF platform JWT, validates it against the platform backend
 * (/auth/me), syncs the user into the TimeWise DB, and returns a
 * TimeWise-scoped JWT.
 *
 * The platform backend now returns FULL HR identity from Horilla:
 *   email, employee_id, badge_id, department, job_role, job_position,
 *   manager_email, full_name
 *
 * We use the REAL employee email (not a fake @lof.internal address),
 * and the Horilla employee_id as the TimeWise userId so records link
 * back to the HR database unambiguously.
 *
 * Role mapping  (LOF platform → TimeWise):
 *   super_admin  →  Admin
 *   admin        →  Admin
 *   manager      →  Admin      (managers need full visibility)
 *   trainer      →  User
 *   employee     →  User
 */

import { NextRequest } from 'next/server';
import { generateToken, createErrorResponse, createSuccessResponse } from '@/lib/auth/index';
import prisma from '@/lib/database/prisma';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';

const LOF_API = process.env.NEXT_PUBLIC_LOF_API_URL ?? 'http://localhost:8000';

function mapRole(lofRole: string): 'Admin' | 'User' | 'Inspection' | 'Developer' {
  switch ((lofRole ?? '').toLowerCase()) {
    case 'super_admin':
    case 'admin':
    case 'manager':
      return 'Admin';
    case 'trainer':
    case 'employee':
    default:
      return 'User';
  }
}

export async function POST(request: NextRequest) {
  try {
    const { lof_token } = await request.json();
    if (!lof_token) return createErrorResponse('lof_token is required', 400);

    // ── 1. Validate LOF platform token → get full HR identity ─────────────
    const meRes = await fetch(`${LOF_API}/auth/me`, {
      headers: { Authorization: `Bearer ${lof_token}` },
      cache: 'no-store',
    });

    if (!meRes.ok) {
      return createErrorResponse('Invalid or expired LOF token', 401);
    }

    /**
     * Platform /auth/me now returns (all sourced from Horilla HR):
     * {
     *   id, username, role, full_name,
     *   email,        ← real work email
     *   employee_id,  ← hr.employee_employee.id
     *   badge_id,     ← LOF badge number
     *   department,   ← department name
     *   job_role,     ← job role name
     *   job_position, ← job position name
     *   manager_email ← reporting manager's email
     * }
     */
    const lofUser = await meRes.json();

    // Use real email; fall back to constructed address only if Horilla didn't
    // provide one (e.g. legacy platform-only seed accounts)
    const email = lofUser.email ?? `${lofUser.username}@lof.internal`;
    const name  = lofUser.full_name ?? lofUser.username ?? 'LOF User';
    const role  = mapRole(lofUser.role ?? 'employee');

    // Use Horilla employee_id as the stable userId so WorkLogs link back to
    // the HR record.  Fall back to the platform user id for seed accounts.
    const hrUserId = lofUser.employee_id ?? lofUser.id;

    // ── 2. Find or create / sync user in TimeWise DB ──────────────────────
    let timewiseUser = await prisma.user.findFirst({
      where: {
        OR: [
          { userId: hrUserId },
          { email },
        ],
      },
    });

    if (!timewiseUser) {
      const randomPassword = await bcrypt.hash(
        crypto.randomBytes(32).toString('hex'),
        12,
      );
      timewiseUser = await prisma.user.create({
        data: {
          userId:   hrUserId,
          name,
          email,
          password: randomPassword,
          role,
          isActive: true,
        },
      });
    } else {
      if (!timewiseUser.isActive) {
        return createErrorResponse(
          'Your TimeWise account is deactivated. Contact an administrator.',
          403,
        );
      }

      // Keep name, email and role in sync with HR on every login
      const updates: Record<string, unknown> = {};
      if (timewiseUser.role  !== role)  updates.role  = role;
      if (timewiseUser.name  !== name)  updates.name  = name;
      if (timewiseUser.email !== email) updates.email = email;

      if (Object.keys(updates).length) {
        timewiseUser = await prisma.user.update({
          where: { id: timewiseUser.id },
          data:  updates,
        });
      }
    }

    // ── 3. Issue TimeWise JWT ─────────────────────────────────────────────
    const token = generateToken({
      userId:      timewiseUser.userId,
      email:       timewiseUser.email,
      role:        timewiseUser.role,
      name:        timewiseUser.name,
      // Pass HR context so client-side code can display it
      department:  lofUser.department  ?? null,
      job_role:    lofUser.job_role    ?? null,
      badge_id:    lofUser.badge_id    ?? null,
    });

    return createSuccessResponse('SSO login successful', {
      user: {
        id:          timewiseUser.userId,
        name:        timewiseUser.name,
        email:       timewiseUser.email,
        role:        timewiseUser.role,
        isActive:    timewiseUser.isActive,
        department:  lofUser.department  ?? null,
        job_role:    lofUser.job_role    ?? null,
        badge_id:    lofUser.badge_id    ?? null,
      },
    }, token);

  } catch (error) {
    console.error('[TimeWise SSO] error:', error);
    return createErrorResponse('SSO authentication failed', 500);
  }
}
