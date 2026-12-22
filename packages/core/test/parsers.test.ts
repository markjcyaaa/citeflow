import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createDefaultParserRegistry,
  DocxParser,
  TxtParser,
  RawTextParser,
  segmentDocument,
  extractBibEntries,
  parseReferenceText,
  normalizeDoi,
  normalizeTitle,
  titleSimilarity,
  authorsLikelySame,
  getBodySegments,
  defaultCitationStyleRegistry,
  CiteFlowLimitError,
} from '../src/index';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtures = path.resolve(here, '../../../fixtures');

function readArrayBuffer(name: string): ArrayBuffer {
  const buf = fs.readFileSync(path.join(fixtures, name));
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
}

describe('normalization', () => {
  it('normalizes DOIs with prefixes and trailing punctuation while preserving balanced parentheses', () => {
    expect(normalizeDoi('doi:10.1000/ABC')).toBe('10.1000/abc');
    expect(normalizeDoi('https://doi.org/10.1000/xyz.')).toBe('10.1000/xyz');
    expect(normalizeDoi('http://dx.doi.org/10.1000/xyz,')).toBe('10.1000/xyz');
    expect(normalizeDoi('10.1000/abc(1)')).toBe('10.1000/abc(1)');
    expect(normalizeDoi('10.1000/abc(1)).')).toBe('10.1000/abc(1)');
    expect(normalizeDoi('  ')).toBeUndefined();
  });

  it('computes title Jaccard similarity and tolerant author matching', () => {
    expect(normalizeTitle('  Hello,   WORLD!! ')).toBe('hello world');
    expect(titleSimilarity('Deep Learning', 'deep   learning.')).toBe(1);
    expect(titleSimilarity('Alpha Beta Gamma', 'Alpha Beta Delta')).toBeCloseTo(0.5, 5);
    expect(authorsLikelySame('Dzyabura, D.', 'Daria Dzyabura')).toBe(true);
    expect(authorsLikelySame('Rita Gonçalves, A.', 'Ana Rita Gonçalves')).toBe(true);
    expect(authorsLikelySame('Häubl', 'Gerald Häubl')).toBe(true);
    expect(authorsLikelySame('Chen, T.', 'John Smith')).toBe(false);
  });
});

describe('segmenter & reference parsing', () => {
  it('parses a reference string into fields', () => {
    const f = parseReferenceText(
      '[4] Rita Gonçalves, A., Costa Pinto, D., Gonzalez-Jimenez, H., Dalmoro, M., & Mattila, A. S. (2025). Me, myself, and my AI: How artificial intelligence classification failures threaten consumers\' self-expression. Journal of Business Research, 186, 114966.',
    );
    expect(f).toEqual({
      year: 2025,
      authors: ['Rita Gonçalves, A.', 'Costa Pinto, D.', 'Gonzalez-Jimenez, H.', 'Dalmoro, M.', 'Mattila, A. S.'],
      title: "Me, myself, and my AI: How artificial intelligence classification failures threaten consumers' self-expression",
      venue: 'Journal of Business Research',
    });
  });

  it('splits body and references zones with exact offsets', () => {
    const raw = ['Paper Title', 'Author One — School', 'Abstract', 'We cite [1].', '1. Introduction', 'Body [1].', 'References', '[1] Dzyabura, D., & Hauser, J. R. (2019). Recommending Products When Consumers Learn Their Preference Weights. Marketing Science, 38(3), 417-441. https://doi.org/10.1287/mksc.2018.1144', '[2] LeCun, Y., Bengio, Y., & Hinton, G. (2015). Deep learning. Nature, 521(7553), 436-444.'].join('\n');
    const { segments, inputMode } = segmentDocument(raw);
    expect(inputMode).toBe('full_paper');
    expect(segments.map((s) => s.zone)).toEqual(['front_matter', 'front_matter', 'front_matter', 'front_matter', 'body', 'body', 'references', 'references', 'references']);
    for (const s of segments) expect(raw.slice(s.charStart, s.charEnd)).toBe(s.text);
    expect(segments[6].meta?.heading).toBe(true);
    const entries = extractBibEntries(segments);
    expect(entries.map((e) => e.explicitIndex)).toEqual([1, 2]);
    expect(entries[0].fields.doi).toBe('10.1287/mksc.2018.1144');
    expect(entries[0].segmentId).toBe('seg_7');
  });

  it('supports manual split adjustment', () => {
    const raw = ['Intro line.', 'Another body line.', 'Fake ref line one.', '[1] A, B. (2019). Title. Venue, 1, 1-2.'].join('\n');
    const auto = segmentDocument(raw);
    expect(auto.inputMode).toBe('body_only');
    const adjusted = segmentDocument(raw, { referencesStartIndex: 2 });
    expect(adjusted.segments.map((s) => s.zone)).toEqual(['front_matter', 'body', 'references', 'references']);
    expect(adjusted.inputMode).toBe('full_paper');
    expect(extractBibEntries(adjusted.segments).length).toBe(1);
  });

  it('detects bib-only and single-query inputs without a heading', () => {
    const line = 'Dzyabura, D., & Hauser, J. R. (2019). Recommending Products When Consumers Learn Their Preference Weights. Marketing Science, 38(3), 417-441.';
    expect(segmentDocument(line).inputMode).toBe('single_query');
    expect(segmentDocument(line).segments[0].zone).toBe('references');
    const two = [line, 'LeCun, Y., Bengio, Y., & Hinton, G. (2015). Deep learning. Nature, 521(7553), 436-444.'].join('\n');
    expect(segmentDocument(two).inputMode).toBe('bib_only');
  });
});

describe('document parsers and limits', () => {
  it('parses the sample numeric DOCX end-to-end (paragraph offsets + bibliographic entries)', async () => {
    const parser = new DocxParser();
    const doc = await parser.parse({ buffer: readArrayBuffer('sample-numeric-paper.docx'), fileName: 'sample-numeric-paper.docx' });
    expect(doc.inputMode).toBe('full_paper');
    expect(doc.segments.length).toBe(17);
    for (const s of doc.segments) {
      expect(doc.rawText.slice(s.charStart, s.charEnd)).toBe(s.text);
      expect(typeof s.meta?.paragraphIndex).toBe('number');
    }
    const entries = extractBibEntries(doc.segments);
    expect(entries.map((e) => e.explicitIndex)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(entries[0].fields.authors).toEqual(['Dzyabura, D.', 'Hauser, J. R.']);
    expect(entries[4].fields.title).toBe('XGBoost: A Scalable Tree Boosting System');
    expect(entries[4].fields.doi).toBe('10.1038/nature14539');
    expect(entries[3].fields.doi).toBeUndefined();
    const detected = defaultCitationStyleRegistry.detect(getBodySegments(doc.segments));
    expect(detected.styleId).toBe('numeric');
    const cites = defaultCitationStyleRegistry.get('numeric')!.extractInText(getBodySegments(doc.segments));
    expect(cites.map((c) => c.rawText)).toContain('[1,3-5]');
    expect(cites.map((c) => c.rawText)).toContain('[7]');
    const links = defaultCitationStyleRegistry.get('numeric')!.link(cites, entries);
    expect(links.filter((l) => l.status === 'missing_bib').length).toBe(1);
  });

  it('parses the sample author-year DOCX end-to-end', async () => {
    const doc = await new DocxParser().parse({ buffer: readArrayBuffer('sample-author-year-paper.docx'), fileName: 'sample-author-year-paper.docx' });
    expect(doc.inputMode).toBe('full_paper');
    const entries = extractBibEntries(doc.segments);
    expect(entries.length).toBe(7);
    const detected = defaultCitationStyleRegistry.detect(getBodySegments(doc.segments));
    expect(detected.styleId).toBe('author_year');
    const cites = defaultCitationStyleRegistry.get('author_year')!.extractInText(getBodySegments(doc.segments));
    const rawSet = new Set(cites.map((c) => c.rawText));
    expect(rawSet.has('Häubl & Trifts, 2000')).toBe(true);
    expect(rawSet.has('Dzyabura and Hauser (2019)')).toBe(true);
    const links = defaultCitationStyleRegistry.get('author_year')!.link(cites, entries);
    expect(links.some((l) => l.status === 'missing_bib')).toBe(true); // Häubl & Trifts 2000 has no bib entry
    expect(links.some((l) => l.status === 'uncited' && l.bibEntryIds.includes(entries.find((e) => e.fields.title === 'Deep learning')!.id))).toBe(true);
  });

  it('parses txt and raw pasted text', async () => {
    const txt = await new TxtParser().parse({ text: 'Title\n1. Intro\nBody [1].\nReferences\n[1] A, B. (2019). T. V, 1, 1-2.', fileName: 'a.txt' });
    expect(txt.inputMode).toBe('full_paper');
    expect(extractBibEntries(txt.segments).length).toBe(1);
    const raw = await new RawTextParser().parse({ text: 'Just pasted body text.', fileName: 'pasted' });
    expect(raw.inputMode).toBe('body_only');
  });

  it('enforces maxFileSizeBytes, maxBatchEntries, and supported extensions', async () => {
    const reg = createDefaultParserRegistry({ maxFileSizeBytes: 100, maxBatchEntries: 2 });
    await expect(reg.parse({ buffer: new ArrayBuffer(101), fileName: 'x.txt' })).rejects.toBeInstanceOf(CiteFlowLimitError);
    expect(() => reg.assertBatchSize(2)).not.toThrow();
    try {
      reg.assertBatchSize(3);
      throw new Error('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(CiteFlowLimitError);
      expect((err as CiteFlowLimitError).code).toBe('TOO_MANY_ENTRIES');
    }
    await expect(reg.parse({ buffer: new ArrayBuffer(10), fileName: 'weird.pdf' })).rejects.toMatchObject({ code: 'UNSUPPORTED_FILE_TYPE' });
    expect(reg.list().map((p) => p.id).sort()).toEqual(['docx', 'raw-text', 'txt']);
  });
});
