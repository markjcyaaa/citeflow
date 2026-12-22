import { describe, it, expect } from 'vitest';
import {
  parseNumericContent,
  numericStyle,
  authorYearStyle,
  createDefaultCitationRegistry,
  extractBibEntries,
  parseReferenceText,
} from '../src/index';
import type { BibEntry, DocumentSegment, DocumentModel } from '../src/index';

function seg(id: string, text: string, charStart = 0, zone: DocumentSegment['zone'] = 'body'): DocumentSegment {
  return { id, index: 0, zone, text, charStart, charEnd: charStart + text.length };
}

function bib(id: string, index: number, raw: string): BibEntry {
  return { id, rawText: raw, explicitIndex: index, fields: parseReferenceText(raw), dedupeKey: id };
}

describe('numeric citation style', () => {
  it('parses single, comma, range, and CJK bracket forms', () => {
    expect(parseNumericContent('1').numbers).toEqual([1]);
    expect(parseNumericContent('2,3').numbers).toEqual([2, 3]);
    expect(parseNumericContent('5-8').numbers).toEqual([5, 6, 7, 8]);
    expect(parseNumericContent('1, 3-5').numbers).toEqual([1, 3, 4, 5]);
    expect(parseNumericContent('3, 1-2').numbers).toEqual([3, 1, 2]);
  });

  it('flags inverted and oversized ranges', () => {
    expect(parseNumericContent('8-5').invalidReasonCode).toBe('inverted_range');
    expect(parseNumericContent('1-30').invalidReasonCode).toBe('oversized_range');
    expect(parseNumericContent('1-21').numbers.length).toBe(21);
    expect(parseNumericContent('1-22').invalidReasonCode).toBe('oversized_range');
  });

  it('extracts [1], [2,3], [5-8], [1,3-5] and 【2】 with absolute offsets', () => {
    const s = seg('seg_1', 'Text [1] and [2,3] plus [5-8] and [1,3-5] and 【2】 end.', 500);
    const cites = numericStyle.extractInText([s]);
    expect(cites.map((c) => c.rawText)).toEqual(['[1]', '[2,3]', '[5-8]', '[1,3-5]', '【2】']);
    for (const c of cites) {
      expect(c.segmentId).toBe('seg_1');
      expect(s.text.slice(c.charStart - 500, c.charEnd - 500)).toBe(c.rawText);
    }
    expect(cites[2].parsed.numbers).toEqual([5, 6, 7, 8]);
    expect(cites[4].parsed.numbers).toEqual([2]);
  });

  it('links strictly by explicitIndex and never auto-shifts', () => {
    const bibs = [bib('b1', 1, '[1] A'), bib('b2', 2, '[2] B'), bib('b4', 4, '[4] D')];
    const cites = numericStyle.extractInText([
      seg('s1', 'See [1], [2,3-4], [5], and [2] ...', 0),
    ]);
    const links = numericStyle.link(cites, bibs);
    const byText = new Map<string, (typeof links)[number]>();
    for (const l of links) {
      const c = cites.find((x) => x.id === l.inTextId);
      if (c) byText.set(c.rawText, l);
    }
    expect(byText.get('[1]')!.status).toBe('linked');
    expect(byText.get('[1]')!.bibEntryIds).toEqual(['b1']);
    // [2,3-4]: 2 and 4 exist, 3 missing -> missing_bib with 0 bib ids per spec
    expect(byText.get('[2,3-4]')!.status).toBe('missing_bib');
    expect(byText.get('[2,3-4]')!.bibEntryIds).toEqual([]);
    expect(byText.get('[2,3-4]')!.noteCode).toBe('missing_index');
    expect(byText.get('[2,3-4]')!.noteParams?.missing).toEqual([3]);
    // [5] must NOT shift to b4
    expect(byText.get('[5]')!.status).toBe('missing_bib');
    expect(byText.get('[2]')!.status).toBe('linked');
  });

  it('marks invalid refs and uncited entries', () => {
    const bibs = [bib('b1', 1, '[1] A'), bib('b1b', 2, '[2] B'), bib('b9', 9, '[9] Z')];
    const cites = numericStyle.extractInText([seg('s1', 'Bad [9-2] and good [1].')]);
    const links = numericStyle.link(cites, bibs);
    const invalid = links.find((l) => l.inTextId === cites[0].id)!;
    expect(invalid.status).toBe('invalid_ref');
    expect(invalid.noteCode).toBe('inverted_range');
    const linked = links.find((l) => l.inTextId === cites[1].id)!;
    expect(linked.status).toBe('linked');
    expect(linked.bibEntryIds).toEqual(['b1']);
    const uncited = links.filter((l) => l.status === 'uncited').map((l) => l.bibEntryIds[0]).sort();
    expect(uncited).toEqual(['b1b', 'b9']);
  });

  it('detects the numeric style over author-year', () => {
    const registry = createDefaultCitationRegistry();
    const body = [seg('s1', 'Prior work shows effects [1]. Others agree [2,3].')];
    const detected = registry.detect(body);
    expect(detected.styleId).toBe('numeric');
    expect(detected.confidence).toBeGreaterThan(0.5);
    expect(detected.scores.author_year).toBe(0);
  });
});

describe('author-year citation style', () => {
  it('extracts parenthetical, multi-part, and narrative citations', () => {
    const text =
      'Aids lower effort (Häubl & Trifts, 2000). Dzyabura and Hauser (2019) show gains, and query recommenders broaden diversity (Zheng et al., 2025). Later work (Vargas & Castells, 2011; Zheng et al., 2025) and (Rita Gonçalves et al., 2024) plus Smith et al. (2021) and (Lee, 2020a).';
    const cites = authorYearStyle.extractInText([seg('s1', text, 42)]);
    const parsed = cites.map((c) => ({ raw: c.rawText, ...c.parsed }));
    expect(parsed).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ raw: 'Häubl & Trifts, 2000', authorSurname: 'Häubl', year: '2000' }),
        expect.objectContaining({ raw: 'Dzyabura and Hauser (2019)', authorSurname: 'Dzyabura', year: '2019' }),
        expect.objectContaining({ raw: 'Zheng et al., 2025', authorSurname: 'Zheng', year: '2025' }),
        expect.objectContaining({ raw: 'Vargas & Castells, 2011', authorSurname: 'Vargas', year: '2011' }),
        expect.objectContaining({ raw: 'Rita Gonçalves et al., 2024', authorSurname: 'Rita Gonçalves', year: '2024' }),
        expect.objectContaining({ raw: 'Smith et al. (2021)', authorSurname: 'Smith', year: '2021' }),
        expect.objectContaining({ raw: 'Lee, 2020a', authorSurname: 'Lee', year: '2020', suffix: 'a' }),
      ]),
    );
    expect(cites.filter((c) => c.parsed.authorSurname === 'Zheng').length).toBe(2);
    for (const c of cites) {
      expect(text.slice(c.charStart - 42, c.charEnd - 42)).toBe(c.rawText);
    }
  });

  it('links by normalized surname + year + suffix, ambiguous without suffix', () => {
    const bibs = [
      bib('b1', 1, 'Dzyabura, D., & Hauser, J. R. (2019). Recommending Products When Consumers Learn Their Preference Weights. Marketing Science, 38(3), 417-441.'),
      bib('b2', 2, 'Rita Gonçalves, A., Costa Pinto, D. (2024). Me, myself, and my AI. Journal of Business Research, 186, 114966.'),
      bib('b3', 3, 'Smith, J. (2020a). Alpha. Venue A, 1, 1-2.'),
      bib('b4', 4, 'Smith, J. (2020b). Beta. Venue B, 2, 3-4.'),
      bib('b5', 5, 'Zheng, S. (2025). Frontiers. Marketing Science, 44(3), 516-524.'),
      bib('b6', 6, 'Uncited, U. (2010). Nobody cites me. Venue C, 1, 1.'),
    ];
    const cites = authorYearStyle.extractInText([
      seg('s1', 'Text (Dzyabura & Hauser, 2019; Rita Gonçalves et al., 2024; Smith, 2020a; Smith, 2020; Ghost, 1999; Zheng et al., 2025).', 0),
    ]);
    const links = authorYearStyle.link(cites, bibs);
    const statusFor = (raw: string) => links.find((l) => l.inTextId === cites.find((c) => c.rawText === raw)!.id)!;
    expect(statusFor('Dzyabura & Hauser, 2019')).toMatchObject({ status: 'linked', bibEntryIds: ['b1'] });
    expect(statusFor('Rita Gonçalves et al., 2024')).toMatchObject({ status: 'linked', bibEntryIds: ['b2'] });
    expect(statusFor('Smith, 2020a')).toMatchObject({ status: 'linked', bibEntryIds: ['b3'] });
    expect(statusFor('Smith, 2020')).toMatchObject({ status: 'ambiguous' });
    expect(statusFor('Smith, 2020').bibEntryIds.sort()).toEqual(['b3', 'b4']);
    expect(statusFor('Ghost, 1999')).toMatchObject({ status: 'missing_bib', bibEntryIds: [] });
    expect(statusFor('Zheng et al., 2025')).toMatchObject({ status: 'linked', bibEntryIds: ['b5'] });
    const uncited = links.filter((l) => l.status === 'uncited').flatMap((l) => l.bibEntryIds);
    expect(uncited).toEqual(['b6']);
  });

  it('detects the author-year style over numeric', () => {
    const registry = createDefaultCitationRegistry();
    const body = [seg('s1', 'Evidence (Häubl & Trifts, 2000) and Dzyabura and Hauser (2019) confirm.')];
    const detected = registry.detect(body);
    expect(detected.styleId).toBe('author_year');
    expect(detected.scores.numeric).toBe(0);
  });
});
