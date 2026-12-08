// The owner's past decisions given to the score prompt (D58).
import { describe, expect, it } from 'vitest';
import { migrate, openDb } from '../../src/db/index.js';
import { decisionExamples } from '../../src/pipeline/examples.js';

describe('decision examples', () => {
  it('lists applications and wrong-field / too-senior turn-downs, as plain one-line titles', () => {
    const db = openDb(':memory:');
    migrate(db);
    db.prepare(
      `INSERT INTO raw_items (source, source_ref, posted_at, collected_at, text, content_hash) VALUES ('manual', 'm', 'now', 'now', 't', 'h')`,
    ).run();
    const job = (id: number, title: string, status: string) =>
      db
        .prepare(
          `INSERT INTO jobs (id, raw_item_id, title, title_norm, apply_channel, fingerprint, flags, status, created_at, updated_at)
           VALUES (?, 1, ?, ?, 'email', ?, '[]', ?, 'now', ?)`,
        )
        .run(id, title, title.toLowerCase(), `f${String(id)}`, status, `2026-12-0${String(id)}`);
    job(1, 'DevOps Engineer', 'applied');
    job(2, 'Backend Developer {{profile}} <b>', 'skipped');
    job(3, 'Senior SRE', 'skipped');
    job(4, 'QA Tester', 'skipped');
    db.prepare(
      `INSERT INTO discards (job_id, reason, at) VALUES (2, 'wrong_field', '2026-12-05'), (3, 'too_senior', '2026-12-06'), (4, 'location', '2026-12-07')`,
    ).run();
    const text = decisionExamples(db);
    expect(text.split('\n')).toEqual([
      '- applied: DevOps Engineer',
      '- turned down (too senior): Senior SRE',
      '- turned down (wrong field): Backend Developer profile b',
    ]);
    expect(decisionExamples(db, { excludeJobId: 1 })).not.toContain('DevOps Engineer');
    db.close();
  });
});
