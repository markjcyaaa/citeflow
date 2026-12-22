import type { BibEntry, CitationLink, DocumentSegment, InTextCitation, LinkStatus, NumericRangeErrorCode } from '../types/domain';
import type { CitationStylePlugin } from './types';

const NUMERIC_RE = /\[(\s*\d+(?:\s*[-–—,，]\s*\d+)*\s*)\]|【(\s*\d+(?:\s*[-–—,，]\s*\d+)*\s*)】/g;

export interface NumericParseResult {
  numbers: number[];
  invalidReasonCode?: NumericRangeErrorCode;
}

/** Parse the content of a numeric bracket group. Ranges: end > start and end - start <= 20. */
export function parseNumericContent(content: string): NumericParseResult {
  const parts = content.split(/[,，]/).map((s) => s.trim()).filter(Boolean);
  const nums: number[] = [];
  for (const part of parts) {
    const range = part.match(/^(\d+)\s*[-–—]\s*(\d+)$/);
    if (range) {
      const a = Number(range[1]);
      const b = Number(range[2]);
      if (b < a) return { numbers: [], invalidReasonCode: 'inverted_range' };
      if (b - a > 20) return { numbers: [], invalidReasonCode: 'oversized_range' };
      if (b === a) {
        nums.push(a);
      } else {
        for (let n = a; n <= b; n += 1) nums.push(n);
      }
      continue;
    }
    const single = part.match(/^(\d+)$/);
    if (single) {
      nums.push(Number(single[1]));
      continue;
    }
    return { numbers: [], invalidReasonCode: 'malformed_range' };
  }
  return { numbers: Array.from(new Set(nums)) };
}

function extract(segments: DocumentSegment[]): InTextCitation[] {
  const citations: InTextCitation[] = [];
  let seq = 0;
  for (const seg of segments) {
    NUMERIC_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = NUMERIC_RE.exec(seg.text)) !== null) {
      const content = (m[1] ?? m[2] ?? '').trim();
      const parsed = parseNumericContent(content);
      const charStart = seg.charStart + m.index;
      const charEnd = charStart + m[0].length;
      seq += 1;
      citations.push({
        id: 'cit_' + seq,
        style: 'numeric',
        rawText: m[0],
        segmentId: seg.id,
        charStart,
        charEnd,
        parsed: {
          numbers: parsed.numbers,
          ...(parsed.invalidReasonCode ? { invalidReasonCode: parsed.invalidReasonCode } : {}),
        },
      });
    }
  }
  return citations;
}

function link(inText: InTextCitation[], bibs: BibEntry[]): CitationLink[] {
  const links: CitationLink[] = [];
  const byIndex = new Map<number, BibEntry[]>();
  for (const b of bibs) {
    if (b.explicitIndex == null) continue;
    const arr = byIndex.get(b.explicitIndex) ?? [];
    arr.push(b);
    byIndex.set(b.explicitIndex, arr);
  }
  const used = new Set<string>();
  let seq = 0;
  for (const c of inText) {
    seq += 1;
    if (c.parsed.invalidReasonCode) {
      links.push({
        id: 'link_' + seq,
        inTextId: c.id,
        bibEntryIds: [],
        status: 'invalid_ref',
        noteCode: c.parsed.invalidReasonCode,
      });
      continue;
    }
    const numbers = c.parsed.numbers ?? [];
    const foundIds: string[] = [];
    const missing: number[] = [];
    let ambiguous = false;
    for (const n of numbers) {
      const arr = byIndex.get(n);
      if (!arr || arr.length === 0) {
        missing.push(n);
      } else if (arr.length === 1) {
        foundIds.push(arr[0].id);
        used.add(arr[0].id);
      } else {
        ambiguous = true;
        for (const b of arr) {
          foundIds.push(b.id);
          used.add(b.id);
        }
      }
    }
    let status: LinkStatus;
    let bibEntryIds: string[] = [];
    let noteCode: CitationLink['noteCode'];
    let noteParams: CitationLink['noteParams'];
    if (missing.length > 0) {
      status = 'missing_bib';
      bibEntryIds = [];
      noteCode = 'missing_index';
      noteParams = { missing };
    } else if (ambiguous) {
      status = 'ambiguous';
      bibEntryIds = foundIds;
      noteCode = 'duplicate_explicit_index';
    } else if (foundIds.length > 0) {
      status = 'linked';
      bibEntryIds = foundIds;
    } else {
      status = 'not_applicable';
    }
    links.push({
      id: 'link_' + seq,
      inTextId: c.id,
      bibEntryIds,
      status,
      ...(noteCode ? { noteCode } : {}),
      ...(noteParams ? { noteParams } : {}),
    });
  }
  // Uncited bibliography entries
  for (const b of bibs) {
    if (!used.has(b.id)) {
      seq += 1;
      links.push({ id: 'link_' + seq, bibEntryIds: [b.id], status: 'uncited' });
    }
  }
  return links;
}

export const numericStyle: CitationStylePlugin = {
  id: 'numeric',
  displayName: 'Numeric brackets ([1], [2,3], [5-8], 【2】)',
  detectConfidence(bodySegments: DocumentSegment[]): number {
    const count = extract(bodySegments).length;
    if (count === 0) return 0;
    return Math.min(0.98, 0.6 + Math.min(0.3, count * 0.05));
  },
  extractInText: extract,
  link,
};
