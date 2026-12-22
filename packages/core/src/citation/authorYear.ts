import type { BibEntry, CitationLink, DocumentSegment, InTextCitation, LinkStatus } from '../types/domain';
import type { CitationStylePlugin } from './types';
import { authorsLikelySame } from '../matcher/normalize';

const NARRATIVE_RE = /(?<![\p{L}])([\p{Lu}][\p{L}'’\-]+(?:\s+[\p{Lu}][\p{L}'’\-]+)?)\s+(?:(?:et\s+al\.?)|(?:(?:and|&)\s+[\p{Lu}][\p{L}'’\-]+(?:\s+[\p{Lu}][\p{L}'’\-]+)?))?\s*\(((?:19|20)\d{2})([a-z])?\)/gu;
const PAREN_RE = /\(([^()]{3,300})\)/g;
const PART_RE = /^(?:e\.g\.,?\s*|i\.e\.,?\s*|see\s+(?:also\s+)?|cf\.\s*)?(.+?)(?:,\s*|\s+)((?:19|20)\d{2})([a-z])?(?:,\s*(?:p\.?|pp\.?|para\.?)\s*[\d\-–]+)?$/;
const STOPWORDS = new Set([
  'the', 'this', 'these', 'those', 'in', 'a', 'an', 'figure', 'table', 'section', 'eq', 'equation',
  'chapter', 'appendix', 'vol', 'no', 'since', 'from', 'by', 'for', 'and', 'we', 'our', 'their', 'it',
]);

interface DraftCitation {
  rawText: string;
  segmentId: string;
  charStart: number;
  charEnd: number;
  parsed: InTextCitation['parsed'];
}

function parseParentheticalPart(part: string): InTextCitation['parsed'] | undefined {
  const m = part.match(PART_RE);
  if (!m) return undefined;
  let authorRaw = m[1].trim().replace(/[,\s]+$/g, '').trim();
  authorRaw = authorRaw.replace(/\s+et\s+al\.?$/i, '').trim();
  authorRaw = authorRaw.split(/\s+(?:and|&)\s+/)[0].trim();
  authorRaw = authorRaw.replace(/[,\s]+$/g, '').trim();
  if (!authorRaw || !/[\p{L}]/u.test(authorRaw)) return undefined;
  const firstToken = authorRaw.split(/\s+/)[0].toLowerCase();
  if (STOPWORDS.has(firstToken)) return undefined;
  const parsed: InTextCitation['parsed'] = { authorSurname: authorRaw, year: m[2] };
  if (m[3]) parsed.suffix = m[3];
  return parsed;
}

function extract(segments: DocumentSegment[]): InTextCitation[] {
  const drafts: DraftCitation[] = [];
  for (const seg of segments) {
    const text = seg.text;
    const narrativeSpans: Array<[number, number]> = [];

    NARRATIVE_RE.lastIndex = 0;
    let nm: RegExpExecArray | null;
    while ((nm = NARRATIVE_RE.exec(text)) !== null) {
      const author = nm[1].trim();
      const firstToken = author.split(/\s+/)[0].toLowerCase();
      if (STOPWORDS.has(firstToken)) continue;
      const relStart = nm.index;
      const relEnd = nm.index + nm[0].length;
      narrativeSpans.push([relStart, relEnd]);
      const parsed: InTextCitation['parsed'] = { authorSurname: author, year: nm[2] };
      if (nm[3]) parsed.suffix = nm[3];
      drafts.push({
        rawText: nm[0],
        segmentId: seg.id,
        charStart: seg.charStart + relStart,
        charEnd: seg.charStart + relEnd,
        parsed,
      });
    }

    PAREN_RE.lastIndex = 0;
    let pm: RegExpExecArray | null;
    while ((pm = PAREN_RE.exec(text)) !== null) {
      const inner = pm[1];
      if (!/(?:19|20)\d{2}/.test(inner)) continue;
      const outerStart = pm.index;
      const outerEnd = pm.index + pm[0].length;
      if (narrativeSpans.some(([s, e]) => outerStart < e && outerEnd > s)) continue;
      const innerAbsoluteStart = seg.charStart + pm.index + 1;
      let searchFrom = 0;
      const parts = inner.split(';');
      for (const rawPart of parts) {
        const part = rawPart.trim();
        if (!part) continue;
        const idx = inner.indexOf(part, searchFrom);
        if (idx === -1) continue;
        searchFrom = idx + part.length;
        const parsed = parseParentheticalPart(part);
        if (!parsed) continue;
        drafts.push({
          rawText: part,
          segmentId: seg.id,
          charStart: innerAbsoluteStart + idx,
          charEnd: innerAbsoluteStart + idx + part.length,
          parsed,
        });
      }
    }
  }
  drafts.sort((a, b) => a.charStart - b.charStart || a.charEnd - b.charEnd);
  return drafts.map((d, i) => ({
    id: 'cit_' + (i + 1),
    style: 'author_year',
    rawText: d.rawText,
    segmentId: d.segmentId,
    charStart: d.charStart,
    charEnd: d.charEnd,
    parsed: d.parsed,
  }));
}

function bibYearSuffix(b: BibEntry): string | undefined {
  const m = b.rawText.match(/\((?:19|20)\d{2}([a-z])\)/);
  return m ? m[1] : undefined;
}

function link(inText: InTextCitation[], bibs: BibEntry[]): CitationLink[] {
  const links: CitationLink[] = [];
  const used = new Set<string>();
  let seq = 0;
  for (const c of inText) {
    seq += 1;
    const author = c.parsed.authorSurname ?? '';
    const year = c.parsed.year ?? '';
    const suffix = c.parsed.suffix;
    const sameYear = bibs.filter((b) => {
      if (b.fields.year == null || String(b.fields.year) !== year) return false;
      const authors = b.fields.authors ?? [];
      if (authors.length === 0) return false;
      return authorsLikelySame(author, authors[0]);
    });
    let matched = sameYear;
    if (suffix) matched = sameYear.filter((b) => bibYearSuffix(b) === suffix);
    let status: LinkStatus;
    let bibEntryIds: string[] = [];
    let noteCode: CitationLink['noteCode'];
    if (!author || !year || matched.length === 0) {
      status = 'missing_bib';
      noteCode = 'no_matching_reference';
    } else if (matched.length === 1) {
      status = 'linked';
      bibEntryIds = [matched[0].id];
      used.add(matched[0].id);
    } else {
      status = 'ambiguous';
      bibEntryIds = matched.map((b) => b.id);
      for (const id of bibEntryIds) used.add(id);
      noteCode = suffix ? 'multiple_matches_same_suffix' : 'multiple_matches_no_suffix';
    }
    links.push({
      id: 'link_' + seq,
      inTextId: c.id,
      bibEntryIds,
      status,
      ...(noteCode ? { noteCode } : {}),
    });
  }
  for (const b of bibs) {
    if (!used.has(b.id)) {
      seq += 1;
      links.push({ id: 'link_' + seq, bibEntryIds: [b.id], status: 'uncited' });
    }
  }
  return links;
}

export const authorYearStyle: CitationStylePlugin = {
  id: 'author_year',
  displayName: 'Author-year ((Smith, 2020a; Li, 2022), Smith et al. (2021))',
  detectConfidence(bodySegments: DocumentSegment[]): number {
    const count = extract(bodySegments).length;
    if (count === 0) return 0;
    return Math.min(0.98, 0.6 + Math.min(0.3, count * 0.05));
  },
  extractInText: extract,
  link,
};
