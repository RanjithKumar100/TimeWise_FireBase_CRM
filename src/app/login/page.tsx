'use client';

import { useEffect } from 'react';

const PORTAL = process.env.NEXT_PUBLIC_PORTAL_URL ?? 'http://localhost:3001';

/**
 * TimeWise has no separate login.
 * Authentication is handled entirely by the LOF Internal Portal.
 * Users arrive here via the portal dashboard with a token in the URL.
 */
export default function LoginPage() {
  useEffect(() => {
    window.location.href = PORTAL;
  }, []);

  return (
    <div className="min-h-screen flex items-center justify-center">
      <div className="text-center space-y-3">
        <div className="animate-spin w-8 h-8 border-2 border-primary border-t-transparent rounded-full mx-auto" />
        <p className="text-muted-foreground text-sm">Redirecting to LOF Portal…</p>
      </div>
    </div>
  );
}
