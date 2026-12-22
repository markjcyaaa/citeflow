import type { BibEntry, DocumentSegment, ParsedBibFields } from '../types/domain';
import { extractDoiFromText, normalizeDoi, normalizeTitle } from '../matcher/normalize';

const INDEX_PREFIX = /^\s*[\[【]\s*(\d+)\s*[\]】]\s*/;
const AUTHOR_RE = /([\p{Lu}][\p{L}'’\-]*(?:\s+[\p{Lu}][\p{L}'’\-]*)*),\s*((?:[A-Z]\.\s*-?\s*)+)/gu;

export function extractExplicitIndex(text: string): number | undefined {
  const m = text.match(INDEX_PREFIX);
  return m ? Number(m[1]) : undefined;
}

export function stripIndexPrefix(text: string): string {
  return text.replace(INDEX_PREFIX, '').trim();
}

function parseAuthors(authorPart: string): string[] {
  const out: string[] = [];
  AUTHOR_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = AUTHOR_RE.exec(authorPart)) !== null) {
    const name = m[1].trim();
    const initials = m[2].replace(/\s+/g, ' ').replace(/\s*-\s*/g, '-').trim();
    if (name) out.push(name + ', ' + initials);
  }
  if (out.length > 0) return out;
  const fallback = authorPart
    .split(/\s*(?:;|&|\band\b)\s*/i)
    .map((s) => s.replace(/^[\s,]+|[\s,]+$/g, ''))
    .filter(Boolean);
  return fallback.length > 0 ? fallback : authorPart.trim() ? [authorPart.trim()] : [];
}

/**
 * Parse a single reference string in APA-like / numeric style into structured fields.
 * Deterministic, pure, regex-based (zero LLM).
 */
export function parseReferenceText(input: string): ParsedBibFields {
  const fields: ParsedBibFields = {};
  const text = stripIndexPrefix(input || '');
  if (!text) return fields;

  const doi = extractDoiFromText(text);
  if (doi) fields.doi = doi;

  const yearMatch = text.match(/\(((?:19|20)\d{2})([a-z])?\)/);
  let authorPart = '';
  let rest = text;
  let year: number | undefined;
  if (yearMatch && yearMatch.index != null) {
    authorPart = text.slice(0, yearMatch.index).replace(/[\s,;]+$/g, '').trim();
    rest = text.slice(yearMatch.index + yearMatch[0].length).replace(/^[\s.,;:]+/, '').trim();
    year = Number(yearMatch[1]);
  } else {
    const ym = text.match(/\b((?:19|20)\d{2})\b/);
    if (ym) year = Number(ym[1]);
  }
  if (year != null) fields.year = year;
  if (authorPart) {
    const authors = parseAuthors(authorPart);
    if (authors.length > 0) fields.authors = authors;
  }

  let title: string | undefined;
  let remainder = '';
  if (yearMatch) {
    const tm = rest.match(/^(.+?)(?:\.\s+|\?\s+|!\s+)/);
    if (tm) {
      title = tm[1].trim();
      remainder = rest.slice(tm[0].length).trim();
    } else {
      title = rest;
    }
  } else {
    const tm = rest.match(/^(.+?)(?:\.\s+|$)/);
    if (tm) {
      title = tm[1].trim();
      remainder = rest.slice(tm[0].length).trim();
    } else {
      title = rest;
    }
  }
  if (title) {
    title = title.replace(/\s*https?:\/\/\S+$/i, '').replace(/[\s.]+$/g, '').trim();
    if (title.length >= 2) fields.title = title;
  }

  if (remainder) {
    let v = remainder.split(/\s*https?:\/\//i)[0];
    v = v.replace(/\bdoi:\s*\S+$/i, '').trim();
    v = v.replace(/[\s.]+$/g, '');
    const firstChunk = v.split(/,\s+/)[0].trim();
    if (firstChunk.length >= 2) fields.venue = firstChunk;
  }

  return fields;
}

export function buildDedupeKey(rawText: string, fields: ParsedBibFields): string {
  const doi = normalizeDoi(fields.doi);
  if (doi) return 'doi:' + doi;
  const nt = normalizeTitle(fields.title || rawText);
  return 'title:' + nt + '|' + (fields.year != null ? String(fields.year) : '');
}

/** Extract BibEntry items from reference-zone segments. */
export function extractBibEntries(segments: DocumentSegment[]): BibEntry[] {
  const entries: BibEntry[] = [];
  let counter = 0;
  for (const seg of segments) {
    if (seg.zone !== 'references') continue;
    if (seg.meta && seg.meta.heading === true) continue;
    const raw = seg.text.trim();
    if (!raw || raw.length < 8) continue;
    if (/^(?:references|bibliography|works\s+cited|参考文献)\s*[:：]?$/i.test(raw)) continue;
    const explicitIndex = extractExplicitIndex(raw);
    const fields = parseReferenceText(raw);
    const hasIdentity = !!fields.doi || fields.year != null || (fields.authors?.length ?? 0) > 0;
    if (!hasIdentity) continue;
    counter += 1;
    const entry: BibEntry = {
      id: 'bib_' + counter,
      rawText: raw,
      segmentId: seg.id,
      fields,
      dedupeKey: buildDedupeKey(raw, fields),
    };
    if (explicitIndex != null) entry.explicitIndex = explicitIndex;
    entries.push(entry);
  }
  return entries;
}

/** Re-parse fields from edited raw text while preserving stable identity fields. */
export function reparseBibEntry(entry: BibEntry, rawText?: string): BibEntry {
  const raw = (rawText ?? entry.rawText).trim();
  const fields = parseReferenceText(raw);
  const explicitIndex = extractExplicitIndex(raw);
  const next: BibEntry = {
    ...entry,
    rawText: raw,
    fields,
    dedupeKey: buildDedupeKey(raw, fields),
  };
  if (explicitIndex != null) next.explicitIndex = explicitIndex;
  else delete next.explicitIndex;
  return next;
}
