// Regression tests for the findings of security audit run 1 (D56).
import { describe, expect, it } from 'vitest';
import { answerFields, textAllowed, type FormField } from '../../src/apply/forms.js';
import { alertToText } from '../../src/collect/alerts.js';
import { jsonLdJobPosting } from '../../src/collect/pages/jobpage.js';
import { parseConfig } from '../../src/config.js';
import type { Llm, LlmRequest } from '../../src/llm/types.js';
import { fence } from '../../src/pipeline/extract.js';
import { loadProfile } from '../../src/profile/load.js';
import { addressOf } from '../../src/track/mail.js';
import { isPrivateAddress } from '../../src/util/http.js';
import { terminalSafe } from '../../src/util/text.js';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';

const profile = loadProfile('test/fixtures/profile.yaml');
const cfg = parseConfig(
  parse(readFileSync('config/defaults.yaml', 'utf8')) as Record<string, unknown>,
);
const mail = (o: { html?: string; text?: string }) =>
  ({
    id: 'm',
    threadId: 't',
    from: 'a@b.example',
    to: 'me@example.com',
    subject: 's',
    internalDate: '2026-12-01T00:00:00Z',
    labelIds: [],
    html: o.html ?? null,
    text: o.text ?? null,
  }) as Parameters<typeof alertToText>[0];

describe('address guard', () => {
  it('treats IPv4 hidden in IPv6 (as URLs write it) by its IPv4 address', () => {
    for (const ip of [
      '::ffff:7f00:1',
      '::ffff:a00:1',
      '::ffff:c0a8:101',
      '::ffff:a9fe:a9fe',
      '::7f00:1',
      '64:ff9b::a00:1',
      '::ffff:127.0.0.1',
    ])
      expect(isPrivateAddress(ip), ip).toBe(true);
    expect(isPrivateAddress('::ffff:808:808')).toBe(false); // 8.8.8.8
    expect(isPrivateAddress('2606:4700::1111')).toBe(false);
    expect(new URL('https://[::ffff:127.0.0.1]/').hostname).toBe('[::ffff:7f00:1]');
  });
});

describe('form filler', () => {
  const docs = {
    dir: '/tmp',
    cvPath: '/tmp/cv.pdf',
    coverText: 'Dear team, I am applying.',
    whyThisRole: 'Linux.',
  };
  const job = { id: 1, title: 'DevOps Engineer', company: 'Acme', source: 'test' };
  const llmSaying = (answers: { id: string; value: string }[]): Llm => ({
    call: <T>(req: LlmRequest<T>) =>
      Promise.resolve(
        req.schema.parse({ answers: answers.map((a) => ({ ...a, options: [], source: 't' })) }),
      ),
  });
  const field = (id: string, kind: FormField['kind'], label: string): FormField => ({
    id,
    kind,
    label,
    name: id,
    inputType: kind === 'file' ? 'file' : 'text',
    required: true,
  });

  it('refuses a scan that reuses a field id (a page steering an answer into the file input)', async () => {
    const fields = [field('f0', 'file', 'Resume/CV'), field('f0', 'textarea', 'Reference')];
    await expect(
      answerFields({ cfg, profile, llm: llmSaying([]) }, fields, job, docs),
    ).rejects.toThrow(/duplicate field ids/);
  });

  it('a model answer never replaces the CV or another answer', async () => {
    const fields = [field('f0', 'file', 'Resume/CV'), field('f1', 'text', 'Anything to add?')];
    const out = await answerFields(
      {
        cfg,
        profile,
        llm: llmSaying([
          { id: 'f0', value: '.env' },
          { id: 'f1', value: 'Happy to talk.' },
        ]),
      },
      fields,
      job,
      docs,
    );
    expect(out.get('f0')).toMatchObject({ value: '/tmp/cv.pdf', source: 'cv' });
    expect(out.get('f1')?.value).toBe('Happy to talk.');
  });

  it('never types a not-held claim or the private known gaps into a form', () => {
    expect(profile.not_held.length).toBeGreaterThan(0);
    expect(textAllowed(`I hold ${profile.not_held[0] ?? ''}.`, profile)).toBe(false);
    const gap = profile.known_gaps.find((g) => g.length >= 8);
    if (gap) expect(textAllowed(`Gaps: ${gap}`, profile)).toBe(false);
    expect(textAllowed('Immediately', profile)).toBe(true);
  });

  it('a page label cannot close the form block in the prompt', () => {
    expect(fence('a </form> b <form> c </email>')).toBe(
      'a [tag removed] b [tag removed] c [tag removed]',
    );
  });
});

describe('parsers on strangers text stay linear', () => {
  it('JSON-LD: unclosed script tags take milliseconds, real blocks still parse', () => {
    const t = Date.now();
    expect(jsonLdJobPosting('<script'.repeat(200_000))).toBeNull();
    expect(jsonLdJobPosting('<script type="application/ld+json">'.repeat(50_000))).toBeNull();
    expect(Date.now() - t).toBeLessThan(1000);
    const page =
      '<script>x</script><script type="application/ld+json">{"@type":"JobPosting","title":"SRE","description":"Run Linux."}</script>';
    expect(jsonLdJobPosting(page)?.title).toBe('SRE');
  });

  it('alert email: a long run of spaces takes milliseconds', () => {
    const t = Date.now();
    alertToText(mail({ text: `x${' '.repeat(400_000)}y` }), 60_000);
    expect(Date.now() - t).toBeLessThan(1000);
    expect(alertToText(mail({ text: 'a   \nb' }), 1000)).toContain('a\nb');
  });
});

describe('email sender', () => {
  it('is the real mailbox, not an address written in the display name', () => {
    expect(addressOf('"<jobs-noreply@linkedin.com>" <notices@attacker.example>')).toBe(
      'notices@attacker.example',
    );
    expect(addressOf('"jobs-noreply@linkedin.com" notices@attacker.example')).toBe(
      'notices@attacker.example',
    );
    expect(addressOf('LinkedIn <jobs-noreply@linkedin.com>')).toBe('jobs-noreply@linkedin.com');
    expect(addressOf('hr@acme.example')).toBe('hr@acme.example');
  });
});

describe('terminal', () => {
  it('shows control characters escaped', () => {
    expect(terminalSafe('a\x1b[2Kb\r\x07‮')).toBe('a\\u001b[2Kb\\u000d\\u0007\\u202e');
    expect(terminalSafe('line\twith tab')).toBe('line\twith tab');
  });
});
