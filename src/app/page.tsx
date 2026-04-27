import { redirect } from 'next/navigation';

/**
 * Root entry point.
 * In Next.js 15, searchParams is a Promise — must be awaited.
 * We forward lof_token (and friends) to /dashboard so that
 * LofTokenCapture in the layout can store it before auth runs.
 */
interface Props {
  searchParams: Promise<{
    lof_token?:    string;
    lof_role?:     string;
    lof_username?: string;
    lof_name?:     string;
  }>;
}

export default async function Home({ searchParams }: Props) {
  const params = await searchParams;

  const q = new URLSearchParams();
  if (params.lof_token)    q.set('lof_token',    params.lof_token);
  if (params.lof_role)     q.set('lof_role',     params.lof_role);
  if (params.lof_username) q.set('lof_username', params.lof_username);
  if (params.lof_name)     q.set('lof_name',     params.lof_name);

  const qs = q.toString();
  redirect(`/dashboard${qs ? '?' + qs : ''}`);
}
