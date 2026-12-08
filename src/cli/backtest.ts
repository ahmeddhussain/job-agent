// `agent score:backtest`: rescores jobs the owner already decided on with the current scoring
// (D58) and compares the old and new scores. Read-only: nothing in the database changes, but
// every job is one real model call.
import type { Config } from '../config.js';
import { openDb } from '../db/index.js';
import { rowToCheckedJob, type JobRow } from '../db/jobs.js';
import type { LlmCallRecord } from '../llm/types.js';
import { decisionExamples } from '../pipeline/examples.js';
import { combineScores, experienceScore, fitScore } from '../pipeline/score.js';
import { TitleMatcher } from '../pipeline/titles.js';
import { loadProfile } from '../profile/load.js';
import type { Io } from './program.js';
import { claude } from './run.js';

interface Row extends JobRow {
  label: 'applied' | 'declined';
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/** The cut-off that best separates applied from declined, and how many it gets right. */
export function bestThreshold(points: { score: number; applied: boolean }[]): {
  at: number;
  right: number;
} {
  let best = { at: 0, right: -1 };
  for (let at = 0; at <= 100; at++) {
    const right = points.filter((p) => p.score >= at === p.applied).length;
    if (right > best.right) best = { at, right };
  }
  return best;
}

export async function scoreBacktestCommand(
  cfg: Config,
  opts: { limit?: string },
  io: Io,
): Promise<void> {
  const limit = Math.max(2, Math.min(200, Number(opts.limit ?? '30') || 30));
  const db = openDb(cfg.paths.db);
  const take = (sql: string) => db.prepare(sql).all(Math.ceil(limit / 2)) as Row[];
  // Jobs scored before (fit_score set) that the owner applied to or turned down as wrong field
  // or too senior: the two decisions the role match should predict.
  const rows = [
    ...take(
      `SELECT j.*, 'applied' AS label FROM jobs j
       WHERE j.status IN ('applied', 'interview', 'offer', 'rejected') AND j.fit_score IS NOT NULL
         AND j.duplicate_of IS NULL ORDER BY j.updated_at DESC LIMIT ?`,
    ),
    ...take(
      `SELECT j.*, 'declined' AS label FROM jobs j JOIN discards d ON d.job_id = j.id
       WHERE d.reason IN ('wrong_field', 'too_senior') AND j.fit_score IS NOT NULL
       ORDER BY d.at DESC LIMIT ?`,
    ),
  ];
  io.out(`rescoring ${String(rows.length)} decided jobs (one model call each)…`);
  const calls: LlmCallRecord[] = [];
  const llm = claude(cfg, calls);
  const profile = loadProfile(cfg.paths.profile);
  const matcher = TitleMatcher.fromFile(cfg.paths.titles);
  const runDate = new Date().toISOString().slice(0, 10);
  const points: { old: number; score: number; applied: boolean }[] = [];
  for (const r of rows) {
    const job = rowToCheckedJob(r);
    try {
      // The job's own decision is left out of the examples, so it can't give the answer away.
      const examples = decisionExamples(db, { excludeJobId: r.id });
      const { fit } = await fitScore({ cfg, profile, matcher, llm, runDate, examples }, job);
      const exp = experienceScore(job, cfg);
      const score = combineScores(fit.fit_score, exp, cfg, fit.role_match ?? null);
      points.push({ old: r.fit_score ?? 0, score, applied: r.label === 'applied' });
      io.out(
        `  ${r.label.padEnd(8)} old ${String(r.fit_score).padStart(3)} → new ${String(score).padStart(3)}  role ${String(fit.role_match ?? '-').padStart(3)} (${fit.role ?? '?'})  ${r.title}`,
      );
    } catch (err) {
      io.out(`  skipped ${r.title}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  const sum = (k: 'old' | 'score') => {
    const a = points.filter((p) => p.applied).map((p) => p[k]);
    const d = points.filter((p) => !p.applied).map((p) => p[k]);
    const best = bestThreshold(points.map((p) => ({ score: p[k], applied: p.applied })));
    return `applied avg ${mean(a).toFixed(0)}, declined avg ${mean(d).toFixed(0)}, gap ${(mean(a) - mean(d)).toFixed(0)}; best cut-off ${String(best.at)} gets ${String(best.right)}/${String(points.length)} right`;
  };
  io.out('');
  io.out(`old scoring: ${sum('old')}`);
  io.out(`new scoring: ${sum('score')}`);
  db.close();
}
