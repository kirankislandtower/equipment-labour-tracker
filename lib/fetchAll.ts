// Supabase (PostgREST) returns at most 1000 rows per request, silently.
// Any list/report/count that can grow past that must page through with
// .range() until a short page comes back -- otherwise totals quietly stop
// at 1000 (this is why the dashboard showed "970 approved" for a range that
// actually had more).
//
// Usage: replace `await query` with `await fetchAll(query)`. Pass the query
// builder before awaiting it; filters/orders already on it are kept. An `id`
// tiebreaker is added so rows with equal sort keys don't shift between pages.
// (postgrest-js builders mutate in place and every await sends a fresh
// request, so the same builder is re-run with a new range per page.)

const PAGE = 1000;

export async function fetchAll<T = any>(query: any): Promise<{ data: T[]; error: any }> {
  const params: URLSearchParams | undefined = query?.url?.searchParams;
  const originalOrder = params?.get('order') ?? null;
  query.order('id', { ascending: true });

  const rows: T[] = [];
  let triedWithoutTiebreak = false;

  for (let from = 0; ; ) {
    const { data, error } = await query.range(from, from + PAGE - 1);

    if (error) {
      // A table without an `id` column: drop the tiebreaker and start over.
      if (!triedWithoutTiebreak && from === 0 && params) {
        triedWithoutTiebreak = true;
        if (originalOrder) params.set('order', originalOrder);
        else params.delete('order');
        continue;
      }
      return { data: rows, error };
    }

    rows.push(...((data as T[]) || []));
    if (!data || data.length < PAGE) break;
    from += PAGE;
  }

  return { data: rows, error: null };
}
