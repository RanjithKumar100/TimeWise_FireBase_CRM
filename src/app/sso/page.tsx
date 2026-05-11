'use client';

/**
 * LOF Portal SSO Landing
 * ──────────────────────
 * Portal sends ?lof_token=<jwt> when clicking the TimeWise tile.
 * This page exchanges it for a TimeWise session — no separate login form.
 */

import { useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { apiClient } from '@/lib/api/client';

function SSOHandler() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const token = searchParams.get('token');
    // Store name/role hints from URL for the default session fallback
    const name = searchParams.get('name');
    const role = searchParams.get('role');
    if (name) localStorage.setItem('lof-portal-name', name);
    if (role) localStorage.setItem('lof-portal-role', role);

    if (!token) {
      redirectToPortal();
      return;
    }
    exchangeToken(token);
  }, [searchParams]);

  function redirectToPortal() {
    const portalUrl = process.env.NEXT_PUBLIC_PORTAL_URL ?? 'http://localhost:3001';
    window.location.href = portalUrl;
  }

  async function exchangeToken(lofToken: string) {
    try {
      // Store LOF token for reference
      localStorage.setItem('lof-portal-token', lofToken);

      // Exchange with TimeWise SSO endpoint
      // Use apiFetch so basePath (/timesheet) is included
      const { apiFetch } = await import('@/lib/api/fetch');
      const res = await apiFetch('/api/auth/lof-sso', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lof_token: lofToken }),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        setError('Session expired. Please return to the portal and try again.');
        setTimeout(redirectToPortal, 3000);
        return;
      }

      // Store the TimeWise session token
      if (data.token) {
        apiClient.setToken(data.token);
      }

      // Clean URL and go to dashboard
      router.replace('/dashboard');

    } catch (err) {
      console.error('SSO exchange failed:', err);
      setError('Something went wrong. Redirecting to portal…');
      setTimeout(redirectToPortal, 3000);
    }
  }

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-center space-y-3">
          <p className="text-destructive text-sm font-medium">{error}</p>
          <p className="text-muted-foreground text-xs">Redirecting…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-background">
      <div className="text-center space-y-3">
        <div className="animate-spin w-8 h-8 border-2 border-primary border-t-transparent rounded-full mx-auto" />
        <p className="text-muted-foreground text-sm">Signing you in via LOF Portal…</p>
      </div>
    </div>
  );
}

export default function SSOPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen flex items-center justify-center">
        <div className="animate-spin w-8 h-8 border-2 border-primary border-t-transparent rounded-full" />
      </div>
    }>
      <SSOHandler />
    </Suspense>
  );
}
