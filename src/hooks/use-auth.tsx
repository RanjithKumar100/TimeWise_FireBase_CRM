'use client';

/**
 * TimeWise Auth Provider
 * ──────────────────────
 * Authentication is SSO-only via the LOF Internal Portal.
 * Flow:
 *   1. Portal redirects here with ?lof_token=<platform JWT>
 *   2. LofTokenCapture stores it in localStorage('lof_token')
 *   3. initializeAuth() exchanges it for a TimeWise JWT via /api/auth/lof-sso
 *   4. TimeWise JWT is stored in localStorage('timewise-auth-token')
 *   5. On refresh: TimeWise JWT is validated; if expired, re-exchanges lof_token
 *   6. If no valid auth at all → redirect to portal
 *
 * There is NO direct username/password login in TimeWise.
 */

import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';
import type { Employee, UserRole } from '@/lib/types';
import { isAdmin, canManageUsers, canViewAllData, isInspection, canEditTimesheets, shouldShowTimesheetEntry } from '@/lib/utils/permissions';
import { apiClient } from '@/lib/api/client';

const PORTAL    = process.env.NEXT_PUBLIC_PORTAL_URL  ?? 'http://localhost:3001';
const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH   ?? '';

interface AuthContextType {
  user:                       Employee | null;
  loading:                    boolean;
  logout:                     () => void;
  isAdmin:                    () => boolean;
  isInspection:               () => boolean;
  canManageUsers:             () => boolean;
  canViewAllData:             () => boolean;
  canEditTimesheets:          () => boolean;
  shouldShowTimesheetEntry:   () => boolean;
  hasRole:                    (role: UserRole) => boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function mapUser(userData: any): Employee {
  return {
    id:       userData.id       ?? userData.userId,
    name:     userData.name,
    email:    userData.email,
    role:     userData.role     as UserRole,
    isActive: userData.isActive ?? true,
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user,    setUser]    = useState<Employee | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    initializeAuth();
  }, []);

  const initializeAuth = async () => {
    try {
      // ── Step 1: Try existing TimeWise JWT ──────────────────────────────
      const existingToken = apiClient.getToken();
      if (existingToken) {
        const response = await apiClient.getCurrentUser();
        if (response.success && response.data) {
          setUser(mapUser(response.data.user));
          setLoading(false);
          return;
        }
        // Token invalid/expired — clear it
        apiClient.logout();
      }

      // ── Step 2: Try LOF platform token exchange ────────────────────────
      const lofToken = typeof window !== 'undefined'
        ? localStorage.getItem('lof_token')
        : null;

      if (lofToken) {
        const ssoRes = await fetch(`${BASE_PATH}/api/auth/lof-sso`, {
          method:  'POST',
          headers: { 'Content-Type': 'application/json' },
          body:    JSON.stringify({ lof_token: lofToken }),
        });

        if (ssoRes.ok) {
          const ssoData = await ssoRes.json();
          if (ssoData.success && ssoData.token && ssoData.data?.user) {
            apiClient.setToken(ssoData.token);
            setUser(mapUser(ssoData.data.user));
            setLoading(false);
            return;
          }
        }

        // LOF token rejected — clear it
        localStorage.removeItem('lof_token');
      }

      // ── Step 3: No valid auth → send to portal ─────────────────────────
      window.location.href = PORTAL;
    } catch (error) {
      console.error('Auth initialization failed:', error);
      window.location.href = PORTAL;
    } finally {
      setLoading(false);
    }
  };

  const logout = () => {
    apiClient.logout();
    if (typeof window !== 'undefined') {
      localStorage.removeItem('lof_token');
    }
    window.location.href = PORTAL;
  };

  const checkIsAdmin              = () => user ? isAdmin(user)                  : false;
  const checkIsInspection         = () => user ? isInspection(user)             : false;
  const checkCanManageUsers       = () => user ? canManageUsers(user)           : false;
  const checkCanViewAllData       = () => user ? canViewAllData(user)           : false;
  const checkCanEditTimesheets    = () => user ? canEditTimesheets(user)        : false;
  const checkShouldShowEntry      = () => user ? shouldShowTimesheetEntry(user) : false;
  const hasRole = (role: UserRole) => user ? user.role === role                 : false;

  return (
    <AuthContext.Provider value={{
      user,
      loading,
      logout,
      isAdmin:                  checkIsAdmin,
      isInspection:             checkIsInspection,
      canManageUsers:           checkCanManageUsers,
      canViewAllData:           checkCanViewAllData,
      canEditTimesheets:        checkCanEditTimesheets,
      shouldShowTimesheetEntry: checkShouldShowEntry,
      hasRole,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
