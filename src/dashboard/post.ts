// Posts the user sends from the browser add-on (D55): a LinkedIn post, a Facebook group post,
// or any page with a job on it. The user picks the post in their own browser, where they are
// already signed in; the agent never opens these sites and never signs in.
import { z } from 'zod';
import type { RawItemInput } from '../pipeline/dedupe.js';
import { sha256 } from '../util/hash.js';

export const ExtPostBody = z.strictObject({
  /** The tab's address. */
  page: z.string().max(4000),
  /** The post's own link, when the add-on found one (a feed shows many posts on one page). */
  url: z.string().max(2000).nullable(),
  text: z.string().min(40).max(20_000),
  author: z.string().max(200).nullable(),
});
export type ExtPost = z.infer<typeof ExtPostBody>;

const URN = /urn:li:(activity|share|ugcPost):(\d{15,25})/;
const SLUG = /\/posts\/[^/?#]*-(activity|share|ugcPost)-(\d{15,25})/;
const DAY = 86_400_000;

const web = (u: string | null): URL | null => {
  if (!u) return null;
  try {
    const x = new URL(u);
    return x.protocol === 'https:' || x.protocol === 'http:' ? x : null;
  } catch {
    return null;
  }
};
const isLinkedin = (u: URL) => u.hostname === 'linkedin.com' || u.hostname.endsWith('.linkedin.com');

/**
 * LinkedIn post ids carry the time the post was made: the first 41 of their 64 bits are
 * milliseconds since 1970. So an old post that resurfaces in the feed keeps its real date and
 * the age limit applies to it. Null when the id doesn't give a believable time.
 */
export function linkedinPostTime(id: string, now: Date): string | null {
  const ms = Number(BigInt(id) >> 22n);
  if (ms < Date.UTC(2012, 0, 1) || ms > now.getTime() + DAY) return null;
  return new Date(ms).toISOString();
}

/** The LinkedIn post a link points at, as LinkedIn's own short link, plus its id. */
export function linkedinPost(u: string | null): { url: string; id: string } | null {
  const x = web(u);
  if (!x || !isLinkedin(x)) return null;
  const m = URN.exec(decodeURIComponent(x.pathname + x.search)) ?? SLUG.exec(x.pathname);
  if (!m?.[1] || !m[2]) return null;
  return { url: `https://www.linkedin.com/feed/update/urn:li:${m[1]}:${m[2]}/`, id: m[2] };
}

/** What a sent post becomes: a raw item like a pasted one, plus its link and real date. */
export function postItem(p: ExtPost, now: Date): { item: RawItemInput; ageDays: number | null } {
  const text = p.text.trim();
  const li = linkedinPost(p.url) ?? linkedinPost(p.page);
  const page = web(p.url) ?? web(p.page);
  // A LinkedIn page that isn't one post (the feed, a profile) is no link to the post.
  const url = li?.url ?? (page && !isLinkedin(page) ? page.href.replace(/#.*$/, '') : null);
  const at = li ? linkedinPostTime(li.id, now) : null;
  const author = p.author?.replace(/\s+/g, ' ').trim().slice(0, 60) || null;
  const site = li ? 'LinkedIn' : page ? page.hostname.replace(/^www\./, '') : 'the browser';
  return {
    item: {
      source: 'manual',
      // Same reference as a pasted copy of the same text, so sending it twice adds it once.
      source_ref: li ? `post:linkedin:${li.id}` : `manual:${sha256(text).slice(0, 16)}`,
      source_name: `${li ? 'LinkedIn post' : `Post on ${site}`}${author ? ` by ${author}` : ''}`,
      author,
      posted_at: at ?? now.toISOString(),
      text,
      url,
    },
    ageDays: at ? Math.floor((now.getTime() - Date.parse(at)) / DAY) : null,
  };
}
