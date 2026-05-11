/**
 * company-filter.ts — TimeWise equivalent of Horilla's CompanyMiddleware.
 *
 * Horilla:  request.session["selected_company"] → CompanyMiddleware injects
 *           company_filter Q into every ORM queryset.
 *
 * TimeWise: localStorage["lof_selected_company"] → apiFetch auto-appends
 *           ?company=<slug> → API routes apply the filters below.
 *
 * "verticle" in WorkLog ≡ "vertex" in SyncFlow ≡ company context.
 */

const COMPANY_KEY = 'lof_selected_company';

/**
 * Map platform company slugs → WorkLog.verticle values.
 *
 * Hierarchy rule (mirrors Horilla's parent-company include):
 *   Selecting a PARENT includes all its children's data.
 *   Selecting a CHILD shows only that child's data.
 *
 *   TRG (parent)
 *    └── LOF (child of TRG)
 *
 * Data logged under LOF stays tagged 'LOF' — the verticle never changes.
 * The filter widens the IN clause when the parent is selected.
 */
const SLUG_TO_VERTICLE: Record<string, string[]> = {
  trg:  ['TRG', 'LOF', 'LOF Curriculum'],  // TRG parent → includes LOF children
  lof:  ['LOF', 'LOF Curriculum'],          // LOF only
  cmis: ['CMIS'],
  tri:  ['TRI'],
};

// ── Client-side helpers ────────────────────────────────────────────────────────

export function getSelectedCompany(): string | null {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(COMPANY_KEY);
}

export function setSelectedCompany(slug: string | null): void {
  if (typeof window === 'undefined') return;
  if (slug) {
    localStorage.setItem(COMPANY_KEY, slug);
  } else {
    localStorage.removeItem(COMPANY_KEY);
  }
}

// ── Server-side Prisma filter helpers ─────────────────────────────────────────

/**
 * Prisma `where` fragment for WorkLog.verticle filtering.
 * Pass companySlug from ?company= query param; returns {} when "all" / absent.
 */
export function verticleCompanyWhere(slug: string | null | undefined): Record<string, unknown> {
  if (!slug || slug === 'all') return {};
  const verticles = SLUG_TO_VERTICLE[slug.toLowerCase()];
  if (!verticles || verticles.length === 0) return {};
  // Include null/empty verticle so untagged entries remain visible
  return {
    OR: [
      { verticle: { in: verticles } },
      { verticle: null },
      { verticle: '' },
    ],
  };
}

/**
 * Prisma `where` fragment for User.companyId filtering.
 * Pass companySlug from ?company= query param; returns {} when "all" / absent.
 */
export function userCompanyWhere(slug: string | null | undefined): Record<string, unknown> {
  if (!slug || slug === 'all') return {};
  return { companyId: slug };
}
