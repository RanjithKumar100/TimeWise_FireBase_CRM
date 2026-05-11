/**
 * apiFetch — basePath-aware wrapper around the global fetch().
 *
 * Why this exists
 * ────────────────
 * TimeWise runs under `basePath: '/timesheet'` (see next.config.ts).
 * Next.js automatically prepends the basePath to:
 *    • <Link href="/foo">          → /timesheet/foo
 *    • router.push('/foo')         → /timesheet/foo
 *    • <Image src="/foo.png">      → /timesheet/foo.png
 *
 * BUT NOT to plain fetch() calls. So `fetch('/api/health/db')` hits the
 * site root `/api/health/db`, NOT `/timesheet/api/health/db`. That returns
 * a 404 HTML page, the response body starts with "<!DOCTYPE", and any
 * JSON.parse on it throws "Unexpected token '<'…".
 *
 * Use apiFetch() everywhere you currently use fetch('/api/...') in this app.
 * Anywhere else (absolute URLs, /static/, etc.) is left alone.
 *
 * Server-side this is a no-op (route handlers receive requests at the
 * already-prefixed path; no rewriting needed).
 */
const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "/timesheet";

/** Append the active company slug so every API call is automatically scoped. */
function injectCompany(url: string): string {
  if (typeof window === 'undefined') return url;
  const slug = localStorage.getItem('lof_selected_company');
  if (!slug) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}company=${encodeURIComponent(slug)}`;
}

export function apiFetch(
  input: string | URL | Request,
  init?: RequestInit
): Promise<Response> {
  // Only rewrite on the client, only for app-relative /api/ paths
  if (
    typeof window !== "undefined" &&
    typeof input === "string" &&
    input.startsWith("/api/")
  ) {
    return fetch(injectCompany(BASE_PATH + input), init);
  }
  return fetch(input as any, init);
}

/**
 * assetPath — prepends Next.js basePath to a public-folder asset path.
 *
 * Use this whenever you reference a static file via raw <img src=...> /
 * <a href=...> / background-image:url(...) etc.
 * Next.js's <Image> component handles this automatically — only raw HTML
 * tags need this helper.
 *
 * Example:
 *   <img src={assetPath('/images/logos/trg-logo.png')} ... />
 */
export function assetPath(path: string): string {
  if (path.startsWith("/")) return BASE_PATH + path;
  return path;
}
