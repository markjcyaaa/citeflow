import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CROSSREF_BASE_URL,
  buildCrossrefHealthUrl,
  buildCrossrefSearchUrl,
  buildCrossrefWorkUrl,
  buildOpenAlexHealthUrl,
  buildOpenAlexSearchUrl,
  buildOpenAlexWorkUrl,
  cleanText,
  parseCrossrefEntity,
  parseCrossrefSearchResults,
  parseCrossrefWork,
  parseOpenAlexEntity,
  parseOpenAlexSearchResults,
  parseOpenAlexWork,
  rankWorksByTitle,
} from '../src/providers';
import type { NormalizedWork } from '../src/types/domain';

describe('provider URL builders', () => {
  it('builds Crossref DOI URLs with polite mailto and DOI normalization', () => {
    const url = buildCrossrefWorkUrl('https://doi.org/10.1287/MKSC.2018.1144', { mailto: 'audit@example.org' });
    expect(url).toBe(DEFAULT_CROSSREF_BASE_URL + '/works/10.1287%2Fmksc.2018.1144?mailto=audit%40example.org');
    expect(buildCrossrefWorkUrl('')).toBeUndefined();
  });

  it('builds Crossref title search URLs with bounded rows and select fields', () => {
    const url = new URL(
      buildCrossrefSearchUrl('Recommending Products', 3, { baseUrl: 'https://api.crossref.org/', mailto: 'a@b.c' }),
    );
    expect(url.pathname).toBe('/works');
    expect(url.searchParams.get('query.bibliographic')).toBe('Recommending Products');
    expect(url.searchParams.get('rows')).toBe('6');
    expect(url.searchParams.get('select')).toContain('DOI');
    expect(url.searchParams.get('mailto')).toBe('a@b.c');
  });

  it('builds OpenAlex DOI and search URLs with optional credentials', () => {
    const work = new URL(
      buildOpenAlexWorkUrl('10.1109/CVPR.2016.90', { apiKey: 'k', mailto: 'a@b.c' })!,
    );
    expect(work.pathname).toBe('/works/https://doi.org/10.1109/cvpr.2016.90');
    expect(work.searchParams.get('api_key')).toBe('k');
    expect(work.searchParams.get('mailto')).toBe('a@b.c');

    const search = new URL(buildOpenAlexSearchUrl('Deep Learning', 4));
    expect(search.searchParams.get('filter')).toBe('title.search:Deep Learning');
    expect(search.searchParams.get('per-page')).toBe('8');

    const health = new URL(buildOpenAlexHealthUrl());
    expect(health.searchParams.get('per-page')).toBe('1');
    expect(health.searchParams.get('select')).toBe('id');

    const crossrefHealth = new URL(buildCrossrefHealthUrl({ mailto: 'a@b.c' }));
    expect(crossrefHealth.searchParams.get('rows')).toBe('0');
    expect(crossrefHealth.searchParams.get('mailto')).toBe('a@b.c');
  });
});

describe('provider response normalization', () => {
  it('cleans markup and entities from provider text', () => {
    expect(cleanText('<i>Deep</i> &amp; Wide   Learning')).toBe('Deep & Wide Learning');
    expect(cleanText('   ')).toBeUndefined();
  });

  it('normalizes Crossref works including subtitle, authors, years and venue', () => {
    const work = parseCrossrefWork('crossref', {
      DOI: '10.1287/mksc.2018.1144',
      title: ['Recommending Products'],
      subtitle: ['When Consumers Learn'],
      author: [
        { family: 'Dzyabura', given: 'Daria' },
        { name: 'Hauser, John R.' },
      ],
      issued: { 'date-parts': [[2019, 5]] },
      'published-online': { 'date-parts': [[2018]] },
      'container-title': ['Marketing Science'],
    });
    expect(work).toBeDefined();
    expect(work!.doi).toBe('10.1287/mksc.2018.1144');
    expect(work!.title).toBe('Recommending Products: When Consumers Learn');
    expect(work!.authors).toEqual(['Dzyabura, Daria', 'Hauser, John R.']);
    expect(work!.year).toBe(2019);
    expect(work!.onlineYear).toBe(2018);
    expect(work!.venue).toBe('Marketing Science');
    expect(work!.url).toBe('https://doi.org/10.1287/mksc.2018.1144');
  });

  it('normalizes OpenAlex works and entities', () => {
    const entity = {
      id: 'https://openalex.org/W123',
      doi: 'https://doi.org/10.1038/nature14539',
      title: 'Deep learning',
      publication_year: 2015,
      authorships: [
        { author: { display_name: 'Yann LeCun' } },
        { raw_author_name: 'Yoshua Bengio' },
      ],
      primary_location: { source: { display_name: 'Nature' } },
    };
    const work = parseOpenAlexEntity('openalex', entity);
    expect(work).toEqual(parseOpenAlexWork('openalex', entity));
    expect(work!.externalId).toBe('W123');
    expect(work!.doi).toBe('10.1038/nature14539');
    expect(work!.authors).toEqual(['Yann LeCun', 'Yoshua Bengio']);
    expect(work!.year).toBe(2015);
    expect(work!.venue).toBe('Nature');
    expect(parseOpenAlexWork('openalex', null)).toBeUndefined();
  });

  it('parses Crossref entities and ranked search results', () => {
    const entity = parseCrossrefEntity('crossref', { message: { DOI: '10.1/abc', title: ['A Title'] } });
    expect(entity!.doi).toBe('10.1/abc');
    const results = parseCrossrefSearchResults(
      'crossref',
      {
        message: {
          items: [
            { DOI: '10.1/low', title: ['A completely different paper about marine biology'] },
            { DOI: '10.2/high', title: ['Recommending Products When Consumers Learn Their Preference Weights'] },
            { DOI: '10.3/mid', title: ['Recommending Products in Retail'] },
          ],
        },
      },
      'Recommending Products When Consumers Learn',
      2,
    );
    expect(results[0].doi).toBe('10.2/high');
    expect(results.length).toBeLessThanOrEqual(2);
  });

  it('parses OpenAlex search results and ranks with the shared helper', () => {
    const results = parseOpenAlexSearchResults(
      'openalex',
      {
        results: [
          { id: 'https://openalex.org/W1', title: 'Unrelated botany study', publication_year: 2001, authorships: [] },
          { id: 'https://openalex.org/W2', title: 'Deep Residual Learning for Image Recognition', publication_year: 2016, authorships: [] },
        ],
      },
      'Deep Residual Learning for Image Recognition',
      5,
    );
    expect(results.map((w) => w.externalId)).toEqual(['W2']);
    const works: NormalizedWork[] = results;
    expect(rankWorksByTitle('Deep Residual Learning', works, 1)[0].externalId).toBe('W2');
  });
});
