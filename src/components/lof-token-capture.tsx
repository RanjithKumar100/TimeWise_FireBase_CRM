/**
 * LOF Token Capture — TimeWise
 * ─────────────────────────────
 * Runs a synchronous inline script BEFORE React hydration.
 * Reads ?lof_token= from the URL, stores it in localStorage,
 * then cleans the URL. The AuthProvider then picks it up.
 *
 * This is a server component (no 'use client') — it renders once
 * and injects a <script> tag that runs immediately.
 */
export default function LofTokenCapture() {
  const script = `
    try {
      var url = new URL(window.location.href);
      var token = url.searchParams.get('lof_token');
      if (token) {
        localStorage.setItem('lof_token', token);
        url.searchParams.delete('lof_token');
        url.searchParams.delete('lof_role');
        url.searchParams.delete('lof_username');
        url.searchParams.delete('lof_name');
        history.replaceState({}, '', url.pathname + (url.search || ''));
      }
    } catch(e) {}
  `;
  return <script dangerouslySetInnerHTML={{ __html: script }} />;
}
