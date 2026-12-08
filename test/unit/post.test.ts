// Posts sent from the browser add-on (D55): what the server stores, the post's date and link,
// processing right away (or after the run going now), and the pipeline's two post rules.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { parseConfig } from '../../src/config.js';
import { EXTENSION_ORIGIN } from '../../src/dashboard/ext.js';
import { linkedinPost, linkedinPostTime, postItem } from '../../src/dashboard/post.js';
import { RunManager } from '../../src/dashboard/runner.js';
import { buildDashboard } from '../../src/dashboard/server.js';
import { migrate, openDb } from '../../src/db/index.js';
import type { CheckedJob } from '../../src/pipeline/extract.js';
import { postDated, postTarget } from '../../src/run/orchestrator.js';

const NOW = new Date('2026-12-03T10:00:00Z');
/** A LinkedIn id made the way LinkedIn makes them: the time in the top bits. */
const idAt = (iso: string) => ((BigInt(Date.parse(iso)) << 22n) | 12345n).toString();
const TEXT =
  'We are hiring a Junior DevOps Engineer in Cairo. Linux, Docker and AWS. Send me a message if interested!';

describe('the post itself', () => {
  it('reads the time from a LinkedIn id, and refuses one that is not believable', () => {
    expect(linkedinPostTime(idAt('2026-11-28T08:30:00Z'), NOW)).toBe('2026-11-28T08:30:00.000Z');
    expect(linkedinPostTime('12345678901234567', NOW)).toBeNull(); // 1970
    expect(linkedinPostTime(idAt('2027-06-01T00:00:00Z'), NOW)).toBeNull(); // the future
  });

  it('finds the post in every LinkedIn link form, and nothing in other pages', () => {
    const id = idAt('2026-11-28T08:30:00Z');
    const want = { url: `https://www.linkedin.com/feed/update/urn:li:activity:${id}/`, id };
    expect(linkedinPost(`https://www.linkedin.com/feed/update/urn:li:activity:${id}/`)).toEqual(
      want,
    );
    expect(
      linkedinPost(`https://www.linkedin.com/feed/update/urn%3Ali%3Aactivity%3A${id}?x=1`),
    ).toEqual(want);
    expect(
      linkedinPost(
        `https://www.linkedin.com/posts/jane-doe_hiring-devops-activity-${id}-AbCd?utm_source=share`,
      ),
    ).toEqual(want);
    expect(linkedinPost('https://www.linkedin.com/feed/')).toBeNull();
    expect(linkedinPost(`https://evil.example/feed/update/urn:li:activity:${id}/`)).toBeNull();
    expect(linkedinPost('javascript:alert(1)')).toBeNull();
  });

  it('a LinkedIn post keeps its link, author and real date; another site keeps its page', () => {
    const id = idAt('2026-10-01T09:00:00Z');
    const li = postItem(
      {
        page: 'https://www.linkedin.com/feed/',
        url: `https://www.linkedin.com/feed/update/urn:li:activity:${id}/`,
        text: TEXT,
        author: '  Jane   Doe ',
      },
      NOW,
    );
    expect(li.item).toMatchObject({
      source: 'manual',
      source_ref: `post:linkedin:${id}`,
      source_name: 'LinkedIn post by Jane Doe',
      author: 'Jane Doe',
      posted_at: '2026-10-01T09:00:00.000Z',
      url: `https://www.linkedin.com/feed/update/urn:li:activity:${id}/`,
    });
    expect(li.ageDays).toBe(63);
    // The feed with no post link: no link at all, today's date, the pasted reference.
    const feed = postItem(
      { page: 'https://www.linkedin.com/feed/', url: null, text: TEXT, author: null },
      NOW,
    );
    expect(feed.item.url).toBeNull();
    expect(feed.item.source_ref).toMatch(/^manual:[0-9a-f]{16}$/);
    expect(feed.item.posted_at).toBe(NOW.toISOString());
    const fb = postItem(
      { page: 'https://www.facebook.com/groups/1/posts/2#c', url: null, text: TEXT, author: null },
      NOW,
    );
    expect(fb.item).toMatchObject({
      source_name: 'Post on facebook.com',
      url: 'https://www.facebook.com/groups/1/posts/2',
    });
    expect(fb.item.source_ref).toBe(feed.item.source_ref); // same text: added once
  });
});

describe('the server', () => {
  const cfg = (() => {
    const raw = parse(readFileSync('config/defaults.yaml', 'utf8')) as Record<
      string,
      Record<string, unknown>
    >;
    raw['paths'] = { ...raw['paths'], profile: 'test/fixtures/profile.yaml' };
    return parseConfig(raw);
  })();
  const H = { host: `127.0.0.1:${String(cfg.dashboard.port)}`, 'content-type': 'application/json' };
  const setup = (runner?: RunManager) => {
    const db = openDb(':memory:');
    migrate(db);
    const app = buildDashboard(cfg, db, runner ? { runner } : {});
    const send = async (body: object, origin: string | null = EXTENSION_ORIGIN) => {
      const r = await app.inject({
        method: 'POST',
        url: '/api/ext/post',
        headers: { ...H, ...(origin ? { origin } : {}) },
        payload: body,
      });
      return {
        code: r.statusCode,
        body: r.json<{ inserted?: boolean; text?: string; error?: string }>(),
      };
    };
    return { db, app, send };
  };
  const id = idAt('2026-11-30T12:00:00Z');
  const post = {
    page: `https://www.linkedin.com/feed/update/urn:li:activity:${id}/`,
    url: null,
    text: TEXT,
    author: 'Jane Doe',
  };

  it('takes posts from the add-on only, stores them once, and says what became of them', async () => {
    const { db, send } = setup();
    for (const o of [
      null,
      'https://www.linkedin.com',
      `http://127.0.0.1:${String(cfg.dashboard.port)}`,
    ])
      expect((await send(post, o)).code, String(o)).toBe(403);
    expect((await send({ ...post, text: 'Hiring!' })).body.error).toContain(
      'select the whole post',
    );
    const first = await send(post);
    expect(first.body).toMatchObject({
      inserted: true,
      text: 'Sent. Process the queue in the dashboard to prepare it.',
    });
    const row = db.prepare('SELECT source_name, url, posted_at, processed_at FROM raw_items').get();
    expect(row).toEqual({
      source_name: 'LinkedIn post by Jane Doe',
      url: `https://www.linkedin.com/feed/update/urn:li:activity:${id}/`,
      posted_at: '2026-11-30T12:00:00.000Z',
      processed_at: null,
    });
    expect((await send(post)).body).toMatchObject({
      inserted: false,
      text: 'Sent before. It is waiting in the queue.',
    });
    db.prepare(
      `INSERT INTO jobs (raw_item_id, title, title_norm, apply_channel, fingerprint, status, created_at, updated_at)
       VALUES (1, 'Junior DevOps Engineer', 'junior devops engineer', 'form', 'f', 'needs_review', 'now', 'now')`,
    ).run();
    expect((await send(post)).body.text).toBe(
      'Sent before: Junior DevOps Engineer (needs review).',
    );
    // The dashboard returns the link with the job.
    const jobs = (await setupJobs(db)) as { post_url: string }[];
    expect(jobs[0]?.post_url).toBe(`https://www.linkedin.com/feed/update/urn:li:activity:${id}/`);
  });

  async function setupJobs(db: ReturnType<typeof openDb>) {
    const app = buildDashboard(cfg, db, {});
    const r = await app.inject({
      method: 'GET',
      url: '/api/jobs?status=needs_review',
      headers: { host: H.host },
    });
    return r.json<{ jobs: unknown[] }>().jobs;
  }

  it('warns about a post past the age limit', async () => {
    const { send } = setup();
    const old = idAt('2026-08-01T12:00:00Z');
    const r = await send({
      ...post,
      page: `https://www.linkedin.com/feed/update/urn:li:activity:${old}/`,
    });
    expect(r.body.text).toContain(
      `${String(Math.floor((Date.now() - Date.parse('2026-08-01T12:00:00Z')) / 86_400_000))} days old, past your ${String(cfg.filters.max_job_age_days)}-day limit`,
    );
  });

  it('processes the queue now, or once the run going now ends', async () => {
    const started: string[] = [];
    const runner = new RunManager({
      cmd: 'node',
      args: (k) => (started.push(k), ['-e', 'setTimeout(() => {}, 300)']),
    });
    const { send } = setup(runner);
    expect((await send(post)).body.text).toBe('Sent. Preparing it now: see the dashboard.');
    const other = { ...post, page: 'https://example.com/jobs', text: `${TEXT} Another one.` };
    expect((await send(other)).body.text).toBe('Sent. It is prepared when the run going now ends.');
    expect(started).toEqual(['queue']);
    for (let i = 0; i < 50 && started.length < 2; i++)
      await new Promise((ok) => setTimeout(ok, 50));
    expect(started).toEqual(['queue', 'queue']);
    expect(runner.status().running).toBe(true);
  });
});

describe('the pipeline', () => {
  const job = (over: Partial<CheckedJob> = {}): CheckedJob => ({
    title: 'Junior DevOps Engineer',
    company: null,
    location: 'Cairo',
    country: 'Egypt',
    work_mode: 'unknown',
    seniority: 'junior',
    years_min: null,
    requirements: [],
    nice_to_have: [],
    apply_channel: 'unknown',
    apply_email: null,
    apply_url: null,
    apply_phone: null,
    subject_hint: null,
    deadline: null,
    language: 'en',
    eligibility: [],
    scam_signals: [],
    flags: [],
    ...over,
  });
  const url = 'https://www.linkedin.com/feed/update/urn:li:activity:7400000000000000000/';

  it('dates a LinkedIn post by its id, and only a LinkedIn post', () => {
    expect(postDated(job(), { url, posted_at: '2026-11-30T12:00:00Z' }).job_posted_at).toBe(
      '2026-11-30T12:00:00Z',
    );
    expect(
      postDated(job({ job_posted_at: '2026-11-29' }), { url, posted_at: '2026-11-30' })
        .job_posted_at,
    ).toBe('2026-11-29');
    expect(
      postDated(job(), { url: 'https://example.com/p', posted_at: '2026-11-30' }).job_posted_at,
    ).toBeUndefined();
    expect(postDated(job(), { url: null, posted_at: '2026-11-30' }).job_posted_at).toBeUndefined();
  });

  it('applies on the post only when the post names no other way', () => {
    expect(postTarget(job(), url)).toEqual({
      job: job({ apply_channel: 'form', apply_url: url }),
      viaPost: true,
    });
    const email = job({ apply_channel: 'email', apply_email: 'hr@acme.example' });
    expect(postTarget(email, url)).toEqual({ job: email, viaPost: false });
    const form = job({ apply_channel: 'form', apply_url: 'https://careers.acme.example/1' });
    expect(postTarget(form, url).viaPost).toBe(false);
    expect(postTarget(job({ apply_channel: 'whatsapp_dm' }), url).viaPost).toBe(true); // no number given
    expect(postTarget(job(), null)).toEqual({ job: job(), viaPost: false });
  });
});
