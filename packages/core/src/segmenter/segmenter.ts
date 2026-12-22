import type { DocumentSegment, InputMode, SegmentZone } from '../types/domain';

export interface ParagraphSpan {
  text: string;
  start: number;
  end: number;
}

export interface SegmentOptions {
  mode?: InputMode;
  /** Index (among non-empty paragraphs) where the references list starts; overrides auto detection. */
  referencesStartIndex?: number;
}

export interface SegmentationResult {
  segments: DocumentSegment[];
  inputMode: InputMode;
}

const REF_HEADING = /^(?:(?:\d+|[IVXLC]+)[\.\)、]?\s*)?(?:references|reference|bibliography|works\s+cited|参考文献|参考资料)\s*[:：]?$/i;
const APPENDIX_HEADING = /^(?:appendix|appendices|附录)(?:\s+.*)?$/i;
const FRONT_HEADING = /^(?:abstract|summary|keywords?|key\s+words|摘要|关键词|引言)\s*[:：]?/i;
const BODY_SECTION_HEADING = /^(?:(?:\d+|[IVXLC]+)(?:\.\d+)*[\.\)、]?\s+\S|introduction\b|background\b|methods?\b|methodology\b|results?\b|discussion\b|conclusion\b|related\s+work\b|literature\s+review\b|引言\b)/i;

/** Split raw text into non-empty paragraph spans with exact offsets into rawText. */
export function splitParagraphs(rawText: string): ParagraphSpan[] {
  const spans: ParagraphSpan[] = [];
  const len = rawText.length;
  let cursor = 0;
  while (cursor <= len) {
    let nl = rawText.indexOf('\n', cursor);
    if (nl === -1) nl = len;
    let start = cursor;
    let end = nl;
    while (start < end && /\s/.test(rawText[start])) start += 1;
    while (end > start && /\s/.test(rawText[end - 1])) end -= 1;
    if (end > start) spans.push({ text: rawText.slice(start, end), start, end });
    if (nl >= len) break;
    cursor = nl + 1;
  }
  return spans;
}

export function looksLikeReference(text: string): boolean {
  const t = text.trim();
  if (t.length < 20) return false;
  if (/^[\[【]\s*\d+\s*[\]】]\s*\S/.test(t)) return true;
  if (/^.{2,200}\((?:19|20)\d{2}[a-z]?\)[\.\s]/.test(t)) {
    return /[\.\)]\s*$/.test(t) || /10\.\d{4,9}\//.test(t);
  }
  return false;
}

function classifyBodyZones(paragraphs: ParagraphSpan[]): SegmentZone[] {
  const zones: SegmentZone[] = paragraphs.map(() => 'body');
  if (paragraphs.length === 0) return zones;
  let bodyStart = -1;
  for (let i = 0; i < paragraphs.length; i += 1) {
    if (BODY_SECTION_HEADING.test(paragraphs[i].text)) {
      bodyStart = i;
      break;
    }
  }
  if (bodyStart === -1) {
    zones[0] = 'front_matter';
    return zones;
  }
  for (let i = 0; i < bodyStart; i += 1) zones[i] = 'front_matter';
  for (let i = bodyStart; i < paragraphs.length; i += 1) zones[i] = 'body';
  void FRONT_HEADING;
  return zones;
}

/** Split a document into zone-labelled segments (front_matter / body / references / appendix). */
export function segmentDocument(rawText: string, options: SegmentOptions = {}): SegmentationResult {
  const paragraphs = splitParagraphs(rawText);
  const n = paragraphs.length;
  if (n === 0) return { segments: [], inputMode: options.mode ?? 'body_only' };

  const refHeadingIdx = paragraphs.findIndex((p) => REF_HEADING.test(p.text));
  const appendixIdx = paragraphs.findIndex((p) => APPENDIX_HEADING.test(p.text) && (refHeadingIdx === -1 || paragraphs.indexOf(p) > refHeadingIdx));
  const explicitHeading = refHeadingIdx >= 0 && paragraphs[refHeadingIdx].text.trim().length > 0;
  const forced = options.mode;
  let zones: SegmentZone[] = new Array(n).fill('body');
  let inputMode: InputMode = forced ?? 'full_paper';

  if (options.referencesStartIndex != null) {
    const start = Math.max(0, Math.min(n, Math.floor(options.referencesStartIndex)));
    const bodyZones = classifyBodyZones(paragraphs.slice(0, start));
    zones = [...bodyZones, ...new Array(n - start).fill('references') as SegmentZone[]];
    if (appendixIdx > start) {
      for (let i = appendixIdx; i < n; i += 1) zones[i] = 'appendix';
    }
    inputMode = start > 0 ? (forced && forced !== 'bib_only' && forced !== 'single_query' ? forced : 'full_paper') : (forced && forced !== 'full_paper' ? forced : 'bib_only');
  } else if (forced === 'bib_only' || forced === 'single_query') {
    zones = new Array(n).fill('references');
    inputMode = forced;
  } else if (forced === 'body_only') {
    zones = classifyBodyZones(paragraphs);
    inputMode = 'body_only';
  } else if (refHeadingIdx >= 0) {
    const bodyZones = classifyBodyZones(paragraphs.slice(0, refHeadingIdx));
    zones = [...bodyZones, ...new Array(n - refHeadingIdx).fill('references') as SegmentZone[]];
    if (appendixIdx > refHeadingIdx) {
      for (let i = appendixIdx; i < n; i += 1) zones[i] = 'appendix';
    }
    inputMode = refHeadingIdx > 0 ? 'full_paper' : 'bib_only';
  } else {
    const refLike = paragraphs.filter((p) => looksLikeReference(p.text)).length;
    const ratio = refLike / n;
    if (ratio >= 0.6) {
      zones = new Array(n).fill('references');
      inputMode = n === 1 ? 'single_query' : 'bib_only';
    } else {
      zones = classifyBodyZones(paragraphs);
      inputMode = 'body_only';
    }
  }

  const segments: DocumentSegment[] = paragraphs.map((p, i) => {
    const isRefHeading = zones[i] === 'references' && REF_HEADING.test(p.text);
    const isAppendixHeading = zones[i] === 'appendix' && APPENDIX_HEADING.test(p.text);
    const meta: Record<string, unknown> = { paragraphIndex: i };
    if (isRefHeading || isAppendixHeading) meta.heading = true;
    return {
      id: 'seg_' + i,
      index: i,
      zone: zones[i],
      text: p.text,
      charStart: p.start,
      charEnd: p.end,
      meta,
    };
  });

  void explicitHeading;
  return { segments, inputMode };
}

/** Segments eligible for in-text citation extraction (front matter such as abstracts may cite too). */
export function getBodySegments(segments: DocumentSegment[]): DocumentSegment[] {
  return segments.filter((s) => s.zone === 'body' || s.zone === 'front_matter');
}

export function getReferenceSegments(segments: DocumentSegment[]): DocumentSegment[] {
  return segments.filter((s) => s.zone === 'references');
}
