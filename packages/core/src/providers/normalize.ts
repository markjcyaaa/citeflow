import type { NormalizedWork } from '../types/domain';
import { normalizeDoi, titleSimilarity } from '../matcher/normalize';

const XML_ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
};

export function cleanText(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  let s = v.replace(/<[^>]+>/g, ' ');
  s = s.replace(/&(?:amp|lt|gt|quot|#39|apos);/g, (m) => XML_ENTITIES[m] ?? m);
  s = s.replace(/\s+/g, ' ').trim();
  return s || undefined;
}

function firstYear(part: any): number | undefined {
  const dp = part?.['date-parts']?.[0];
  const y = Array.isArray(dp) ? Number(dp[0]) : undefined;
  return Number.isFinite(y) ? y : undefined;
}

export function parseCrossrefWork(providerId: string, item: any): NormalizedWork | undefined {
  if (!item || typeof item !== 'object') return undefined;
  const doi = normalizeDoi(typeof item.DOI === 'string' ? item.DOI : undefined);
  const titleRaw = Array.isArray(item.title) ? item.title[0] : item.title;
  let title = cleanText(titleRaw);
  const subtitleRaw = Array.isArray(item.subtitle) ? item.subtitle[0] : item.subtitle;
  const subtitle = cleanText(subtitleRaw);
  if (title && subtitle && !title.toLowerCase().includes(subtitle.toLowerCase())) {
    title = title + ': ' + subtitle;
  }
  const authors: string[] = Array.isArray(item.author)
    ? item.author
        .map((a: any) => {
          const fam = cleanText(a?.family);
          const giv = cleanText(a?.given);
          if (fam) return giv ? fam + ', ' + giv : fam;
          return cleanText(a?.name) ?? '';
        })
        .filter(Boolean)
    : [];
  const issued = firstYear(item.issued);
  const printYear = firstYear(item['published-print']);
  const onlineYear = firstYear(item['published-online']);
  const year = issued ?? printYear ?? onlineYear ?? firstYear(item.created);
  const venue =
    cleanText(Array.isArray(item['container-title']) ? item['container-title'][0] : item['container-title']) ??
    cleanText(item.event?.name);
  const externalId = doi ?? (typeof item.URL === 'string' ? item.URL : '');
  if (!title && !doi) return undefined;
  const work: NormalizedWork = { providerId, externalId, authors };
  if (doi) work.doi = doi;
  if (title) work.title = title;
  if (year != null) work.year = year;
  if (onlineYear != null) work.onlineYear = onlineYear;
  if (printYear != null) work.printYear = printYear;
  if (venue) work.venue = venue;
  if (doi) work.url = 'https://doi.org/' + doi;
  else if (typeof item.URL === 'string') work.url = item.URL;
  work.raw = item;
  return work;
}

export function parseOpenAlexWork(providerId: string, work: any): NormalizedWork | undefined {
  if (!work || typeof work !== 'object') return undefined;
  const doi = normalizeDoi(typeof work.doi === 'string' ? work.doi : undefined);
  const title = cleanText(work.title) ?? cleanText(work.display_name);
  const authors: string[] = Array.isArray(work.authorships)
    ? work.authorships
        .map((a: any) => cleanText(a?.author?.display_name) ?? cleanText(a?.raw_author_name) ?? '')
        .filter(Boolean)
    : [];
  const yr = work.publication_year != null ? Number(work.publication_year) : undefined;
  const year = yr != null && Number.isFinite(yr) ? yr : undefined;
  const venue = cleanText(work.primary_location?.source?.display_name);
  const id = typeof work.id === 'string' ? work.id.replace(/^https?:\/\/openalex\.org\//, '') : String(work.id ?? '');
  const externalId = id || doi || '';
  if (!title && !doi) return undefined;
  const out: NormalizedWork = { providerId, externalId, authors };
  if (doi) out.doi = doi;
  if (title) out.title = title;
  if (year != null) out.year = year;
  if (venue) out.venue = venue;
  if (doi) out.url = 'https://doi.org/' + doi;
  else if (typeof work.id === 'string') out.url = work.id;
  out.raw = work;
  return out;
}

/** Rank normalized works against a title query using the shared similarity scorer. */
export function rankWorksByTitle(title: string, works: NormalizedWork[], limit = 5): NormalizedWork[] {
  return works
    .map((w) => ({ w, sim: titleSimilarity(title, w.title) }))
    .filter((x) => x.sim >= 0.3)
    .sort((a, b) => b.sim - a.sim)
    .slice(0, limit)
    .map((x) => x.w);
}

export function parseCrossrefEntity(providerId: string, data: unknown): NormalizedWork | undefined {
  return parseCrossrefWork(providerId, (data as any)?.message);
}

export function parseOpenAlexEntity(providerId: string, data: unknown): NormalizedWork | undefined {
  return parseOpenAlexWork(providerId, data);
}

export function parseCrossrefSearchResults(
  providerId: string,
  data: unknown,
  title: string,
  limit = 5,
): NormalizedWork[] {
  const items: unknown[] = Array.isArray((data as any)?.message?.items) ? (data as any).message.items : [];
  const works: NormalizedWork[] = [];
  for (const item of items) {
    const w = parseCrossrefWork(providerId, item);
    if (w) works.push(w);
  }
  return rankWorksByTitle(title, works, limit);
}

export function parseOpenAlexSearchResults(
  providerId: string,
  data: unknown,
  title: string,
  limit = 5,
): NormalizedWork[] {
  const results: unknown[] = Array.isArray((data as any)?.results) ? (data as any).results : [];
  const works: NormalizedWork[] = [];
  for (const item of results) {
    const w = parseOpenAlexWork(providerId, item);
    if (w) works.push(w);
  }
  return rankWorksByTitle(title, works, limit);
}
