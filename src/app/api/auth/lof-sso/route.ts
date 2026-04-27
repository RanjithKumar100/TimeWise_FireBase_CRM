/**
 * LOF Portal SSO Exchange — TimeWise
 * ────────────────────────────────────
 * Accepts a LOF platform JWT, validates it against the platform backend,
 * finds or auto-creates the corresponding user in the TimeWise database,
 * and returns a TimeWise-scoped JWT.
 *
 * This is the ONLY authentication entry point for TimeWise.
 * There is no separate username/password login.
 */

import { NextRequest } from 'next/server';
import { generateToken, createErrorResponse, createSuccessResponse } from '@/lib/auth/index';
import prisma from '@/lib/database/prisma';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';

const LOF_API = process.env.NEXT_PUBLIC_LOF_API_URL ?? 'http://localhost:8000';

// Map LOF platform roles → TimeWise roles
function mapRole(lofRole: string): 'Admin' | 'User' | 'Inspection' | 'Developer' {
  switch (lofRole) {
    case 'admin':      return 'Admin';
    case 'inspection': return 'Inspection';
    case 'developer':  return 'Developer';
    default:           return 'User';
  }
}

export async function POST(request: NextRequest) {
  try {
    const { lof_token } = await request.json();
    if (!lof_token) return createErrorResponse('lof_token is required', 400);

    // ── 1. Validate LOF platform token ────────────────────────────────────
    const meRes = await fetch(`${LOF_API}/auth/me`, {
      headers: { Authorization: `Bearer ${lof_token}` },
    });

    if (!meRes.ok) {
      return createErrorResponse('Invalid or expired LOF token', 401);
    }

    // Platform returns: { id, username, role, full_name }
    const lofUser = await meRes.json();
    const email   = `${lofUser.username}@lof.internal`;
    const role    = mapRole(lofUser.role ?? 'trainer');

    // ── 2. Find or create user in TimeWise DB ────────────────────────────
    let timewiseUser = await prisma.user.findFirst({
      where: {
        OR: [
          { userId: lofUser.id },
          { email },
        ],
      },
    });

    if (!timewiseUser) {
      // Auto-provision user from platform identity
      // Password is random (unusable) — login is SSO-only
      const randomPassword = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 12);
      timewiseUser = await prisma.user.create({
        data: {
          userId:   lofUser.id,
          name:     lofUser.full_name ?? lofUser.username,
          email,
          password: randomPassword,
          role,
          isActive: true,
        },
      });
    } else {
      if (!timewiseUser.isActive) {
        return createErrorResponse('Your TimeWise account is deactivated. Contact an administrator.', 403);
      }
      // Keep role in sync with platform
      if (timewiseUser.role !== role) {
        timewiseUser = await prisma.user.update({
          where:  { id: timewiseUser.id },
          data:   { role },
        });
      }
    }

    // ── 3. Issue TimeWise JWT ────────────────────────────────────────────
    const payload = {
      userId: timewiseUser.userId,
      email:  timewiseUser.email,
      role:   timewiseUser.role,
      name:   timewiseUser.name,
    };

    const token = generateToken(payload);

    return createSuccessResponse('SSO login successful', {
      user: {
        id:       timewiseUser.userId,
        name:     timewiseUser.name,
        email:    timewiseUser.email,
        role:     timewiseUser.role,
        isActive: timewiseUser.isActive,
      },
    }, token);

  } catch (error) {
    console.error('LOF SSO error:', error);
    return createErrorResponse('SSO authentication failed', 500);
  }
}
