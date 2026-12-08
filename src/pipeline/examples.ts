// The owner's own past decisions, shown to the score prompt so the role match follows their
// taste rather than generic tool overlap (D58). Titles come from strangers' posts, so they are
// reduced to plain one-line text: no braces (prompt placeholders), angle brackets or newlines.
import type { Db } from '../db/index.js';

const clean = (s: string) =>
  s
    .replace(/[{}<>\r\n\t]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);

const REASON: Record<string, string> = {
  wrong_field: 'wrong field',
  too_senior: 'too senior',
};

/** Recent applications and "Not a fit" (wrong field / too senior) titles, one per line. */
export function decisionExamples(
  db: Db,
  opts: { perKind?: number; excludeJobId?: number } = {},
): string {
  const n = opts.perKind ?? 15;
  const skip = opts.excludeJobId ?? -1;
  const seen = new Set<string>();
  const once = (t: string) => {
    const k = t.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  };
  const applied = (
    db
      .prepare(
        `SELECT title, company FROM jobs
         WHERE status IN ('applied', 'interview', 'offer', 'rejected') AND duplicate_of IS NULL
           AND id != ?
         ORDER BY updated_at DESC LIMIT ?`,
      )
      .all(skip, n * 3) as { title: string; company: string | null }[]
  )
    .map((r) => clean(r.title))
    .filter((t) => t && once(t))
    .slice(0, n)
    .map((t) => `- applied: ${t}`);
  const declined = (
    db
      .prepare(
        `SELECT j.title, d.reason FROM discards d JOIN jobs j ON j.id = d.job_id
         WHERE d.reason IN ('wrong_field', 'too_senior') AND j.id != ?
         ORDER BY d.at DESC LIMIT ?`,
      )
      .all(skip, n * 3) as { title: string; reason: string }[]
  )
    .map((r) => ({ t: clean(r.title), why: REASON[r.reason] ?? r.reason }))
    .filter((r) => r.t && once(r.t))
    .slice(0, n)
    .map((r) => `- turned down (${r.why}): ${r.t}`);
  return [...applied, ...declined].join('\n');
}
