import { describe, it, expect } from 'vitest';
import { evaluateEntry, verifyEntryWith, queryKey } from '../src/index';
import type { BibEntry, NormalizedWork, ProviderResponse, ParsedBibFields } from '../src/index';
import { candidateConfidence, rankCandidates, titleSimilarity } from '../src/index';

const FIELDS: ParsedBibFields = {
  doi: '10.1287/mksc.2018.1144',
  title: 'Recommending Products When Consumers Learn Their Preference Weights',
  authors: ['Dzyabura, D.', 'Hauser, J. R.'],
  year: 2019,
  venue: 'Marketing Science',
};

function entry(fields: Partial<ParsedBibFields> = {}, id = 'b1'): BibEntry {
  return { id, rawText: 'raw', explicitIndex: 1, fields: { ...FIELDS, ...fields }, dedupeKey: 'k' + id };
}

function work(providerId: string, overrides: Partial<NormalizedWork> = {}): NormalizedWork {
  return {
    providerId,
    externalId: providerId + '-1',
    url: 'https://doi.org/10.1287/mksc.2018.1144',
    doi: '10.1287/mksc.2018.1144',
    title: FIELDS.title,
    authors: ['Dzyabura, Daria', 'Hauser, John R.'],
    year: 2019,
    venue: 'Marketing Science',
    ...overrides,
  };
}

function ok(providerId: string, candidates: NormalizedWork[]): ProviderResponse {
  return { providerId, ok: true, status: 'ok', latencyMs: 5, fetchedAt: '2026-01-01T00:00:00.000Z', candidates };
}

function fail(providerId: string, status: ProviderResponse['status']): ProviderResponse {
  return { providerId, ok: false, status, latencyMs: 0, fetchedAt: '2026-01-01T00:00:00.000Z', candidates: [] };
}

function notFound(providerId: string): ProviderResponse {
  return { providerId, ok: true, status: 'not_found', latencyMs: 5, fetchedAt: '2026-01-01T00:00:00.000Z', candidates: [] };
}

describe('4-level verdict rules', () => {
  it('verified: two consistent providers with DOI/title/author/year match', () => {
    const rec = evaluateEntry(entry(), {
      crossref: ok('crossref', [work('crossref')]),
      openalex: ok('openalex', [work('openalex', { authors: ['Dan Dzyabura', 'John R. Hauser'] })]),
    });
    expect(rec.verdict).toBe('verified');
    expect(rec.suggestedFields).toBeUndefined();
    expect(rec.diffs.every((d) => d.severity === 'match')).toBe(true);
    expect(rec.userAction).toBe('pending');
    expect(Object.keys(rec.providerResults).sort()).toEqual(['crossref', 'openalex']);
  });

  it('single source is not verified unless degraded mode is explicitly enabled', () => {
    const strict = evaluateEntry(entry(), { crossref: ok('crossref', [work('crossref')]) });
    expect(strict.verdict).toBe('minor_diff');
    expect(strict.noteCode).toBe('single_source_verification');
    const degraded = evaluateEntry(entry(), { crossref: ok('crossref', [work('crossref')]) }, { degradedMode: true });
    expect(degraded.verdict).toBe('verified');
  });

  it('error: one provider failed leaving verification incomplete', () => {
    const rec = evaluateEntry(entry(), {
      crossref: ok('crossref', [work('crossref')]),
      openalex: fail('openalex', 'timeout'),
    });
    expect(rec.verdict).toBe('error');
    expect(rec.noteCode).toBe('provider_failure');
    expect(rec.noteParams?.failures).toContain('openalex=timeout');
  });

  it('degraded mode allows the healthy provider to continue serving single-source results', () => {
    const rec = evaluateEntry(
      entry(),
      { crossref: ok('crossref', [work('crossref')]), openalex: fail('openalex', 'circuit_open') },
      { degradedMode: true },
    );
    expect(rec.verdict).toBe('verified');
  });

  it('error is never mislabeled as unmatched', () => {
    for (const status of ['timeout', 'rate_limited', 'circuit_open', 'error'] as const) {
      const rec = evaluateEntry(entry(), { crossref: fail('crossref', status) });
      expect(rec.verdict).toBe('error');
    }
  });

  it('unmatched: all providers healthy with zero valid candidates', () => {
    const a = evaluateEntry(entry(), { crossref: notFound('crossref'), openalex: notFound('openalex') });
    expect(a.verdict).toBe('unmatched');
    expect(a.noteCode).toBe('no_candidates');
    const b = evaluateEntry(entry(), { crossref: ok('crossref', []), openalex: ok('openalex', []) });
    expect(b.verdict).toBe('unmatched');
  });

  it('one failed provider does not block two healthy consistent sources', () => {
    const rec = evaluateEntry(entry(), {
      crossref: ok('crossref', [work('crossref')]),
      openalex: ok('openalex', [work('openalex')]),
      mock: fail('mock', 'timeout'),
    });
    expect(rec.verdict).toBe('verified');
  });

  it('minor_diff: missing DOI in user text populates suggestedFields', () => {
    const rec = evaluateEntry(entry({ doi: undefined }), {
      crossref: ok('crossref', [work('crossref')]),
      openalex: ok('openalex', [work('openalex')]),
    });
    expect(rec.verdict).toBe('minor_diff');
    expect(rec.suggestedFields).toEqual({ doi: '10.1287/mksc.2018.1144' });
    expect(rec.diffs.find((d) => d.field === 'doi')!.reasonCode).toBe('missing_doi');
  });

  it('minor_diff: casing / punctuation differences are 1-click fixable', () => {
    const rec = evaluateEntry(entry({ title: (FIELDS.title ?? '').toUpperCase(), venue: 'marketing science' }), {
      crossref: ok('crossref', [work('crossref')]),
      openalex: ok('openalex', [work('openalex')]),
    });
    expect(rec.verdict).toBe('minor_diff');
    expect(rec.suggestedFields?.title).toBe(FIELDS.title);
    expect(rec.suggestedFields?.venue).toBe('Marketing Science');
  });

  it('minor_diff: year off by one or online/print year explanation', () => {
    const one = evaluateEntry(entry({ year: 2020 }), {
      crossref: ok('crossref', [work('crossref')]),
      openalex: ok('openalex', [work('openalex')]),
    });
    expect(one.verdict).toBe('minor_diff');
    expect(one.suggestedFields).toEqual({ year: 2019 });
    expect(one.diffs.find((d) => d.field === 'year')!.reasonCode).toBe('year_off_by_one');

    const onlinePrint = evaluateEntry(entry({ year: 2020 }), {
      crossref: ok('crossref', [work('crossref', { year: 2019, onlineYear: 2020, printYear: 2019 })]),
      openalex: ok('openalex', [work('openalex', { year: 2019, onlineYear: 2020 })]),
    });
    expect(onlinePrint.verdict).toBe('minor_diff');
    expect(onlinePrint.diffs.find((d) => d.field === 'year')!.reasonCode).toBe('online_print_year_diff');
  });

  it('conflict: DOI resolves to a different title (similarity < 0.75)', () => {
    const other = work('x', { doi: '10.1038/nature14539', title: 'Deep learning', authors: ['LeCun, Yann'], year: 2015, venue: 'Nature' });
    const rec = evaluateEntry(entry({ doi: '10.1038/nature14539' }), {
      crossref: ok('crossref', [{ ...other, providerId: 'crossref' }]),
      openalex: ok('openalex', [{ ...other, providerId: 'openalex' }]),
    });
    expect(rec.verdict).toBe('conflict');
    expect(rec.suggestedFields).toBeUndefined();
    expect(rec.diffs.find((d) => d.field === 'title')!.reasonCode).toBe('title_mismatch');
    expect(titleSimilarity(FIELDS.title, 'Deep learning')).toBeLessThan(0.75);
  });

  it('conflict: first-author surname mismatch', () => {
    const rec = evaluateEntry(entry(), {
      crossref: ok('crossref', [work('crossref', { authors: ['Smith, John'] })]),
      openalex: ok('openalex', [work('openalex', { authors: ['John Smith'] })]),
    });
    expect(rec.verdict).toBe('conflict');
    expect(rec.diffs.find((d) => d.field === 'authors')!.reasonCode).toBe('author_mismatch');
  });

  it('conflict: year differs by >= 2 without online/print explanation', () => {
    const rec = evaluateEntry(entry({ year: 2022 }), {
      crossref: ok('crossref', [work('crossref')]),
      openalex: ok('openalex', [work('openalex')]),
    });
    expect(rec.verdict).toBe('conflict');
    expect(rec.diffs.find((d) => d.field === 'year')!.reasonCode).toBe('year_mismatch');
  });

  it('conflict: providers disagree on core fields', () => {
    const rec = evaluateEntry(entry(), {
      crossref: ok('crossref', [work('crossref')]),
      openalex: ok('openalex', [work('openalex', { title: 'A completely unrelated paper about databases', doi: '10.1000/other' })]),
    });
    expect(rec.verdict).toBe('conflict');
    expect(rec.noteCode).toBe('provider_disagreement');
    expect(rec.noteParams).toMatchObject({ field: 'doi', providerA: 'crossref', providerB: 'openalex' });
  });

  it('conflict: competing candidate with another DOI blocks verified', () => {
    const rival = work('openalex', { externalId: 'oa-2', doi: '10.1000/rival', title: FIELDS.title + ' (preprint)' });
    const rec = evaluateEntry(entry({ doi: undefined }), {
      crossref: ok('crossref', [work('crossref')]),
      openalex: ok('openalex', [work('openalex'), rival]),
    });
    expect(rec.verdict).toBe('conflict');
    expect(rec.noteCode).toBe('competing_candidate');
  });

  it('mediocre title match (0.75..0.90) is a conflict, not a minor diff', () => {
    const rec = evaluateEntry(entry({ title: 'Recommending Products When Consumers Learn Their Preference Weights and Other Stories', doi: undefined }), {
      crossref: ok('crossref', [work('crossref')]),
      openalex: ok('openalex', [work('openalex')]),
    });
    expect(rec.verdict).toBe('conflict');
  });

  it('ranks candidates and computes title-search confidence', () => {
    const unrelated = work('openalex', { title: 'Unrelated topic', doi: '10.1000/x' });
    const right = work('openalex');
    const ranked = rankCandidates(FIELDS, [unrelated, right]);
    expect(ranked[0].doi).toBe('10.1287/mksc.2018.1144');
    expect(candidateConfidence(FIELDS, right)).toBeGreaterThanOrEqual(0.85);
    expect(candidateConfidence(FIELDS, unrelated)).toBeLessThan(0.5);
  });
});

describe('pure verification engine orchestration', () => {
  it('routes DOI entries to lookupByDoi on every active provider in parallel', async () => {
    const queries: string[] = [];
    const { record, queries: plan } = await verifyEntryWith(
      entry(),
      async (q) => {
        queries.push(q.providerId + ':' + q.op);
        return ok(q.providerId, [work(q.providerId)]);
      },
      { activeProviderIds: ['crossref', 'openalex'] },
    );
    expect(queries.sort()).toEqual(['crossref:lookupByDoi', 'openalex:lookupByDoi']);
    expect(plan.length).toBe(2);
    expect(record.verdict).toBe('verified');
  });

  it('routes title-only entries through OpenAlex search then Crossref DOI lookup at high confidence', async () => {
    const calls: Array<{ providerId: string; op: string; doi?: string }> = [];
    const { record } = await verifyEntryWith(
      entry({ doi: undefined }),
      async (q) => {
        calls.push({ providerId: q.providerId, op: q.op, doi: q.doi });
        if (q.providerId === 'openalex' && q.op === 'searchByTitle') return ok('openalex', [work('openalex')]);
        if (q.providerId === 'crossref' && q.op === 'lookupByDoi') return ok('crossref', [work('crossref')]);
        throw new Error('unexpected query ' + JSON.stringify(q));
      },
      { activeProviderIds: ['crossref', 'openalex'] },
    );
    expect(calls[0]).toMatchObject({ providerId: 'openalex', op: 'searchByTitle' });
    expect(calls[1]).toMatchObject({ providerId: 'crossref', op: 'lookupByDoi', doi: '10.1287/mksc.2018.1144' });
    expect(record.verdict).toBe('minor_diff'); // missing DOI is 1-click fixable
  });

  it('falls back to Crossref title search when OpenAlex confidence is low or no DOI', async () => {
    const calls: string[] = [];
    await verifyEntryWith(
      entry({ doi: undefined, title: 'Some unrecognized title about nothing', year: 2019 }),
      async (q) => {
        calls.push(q.providerId + ':' + q.op);
        return notFound(q.providerId);
      },
      { activeProviderIds: ['crossref', 'openalex'] },
    );
    expect(calls).toEqual(['openalex:searchByTitle', 'crossref:searchByTitle']);
  });

  it('returns unmatched with insufficient_fields and no external calls', async () => {
    const calls: string[] = [];
    const { record } = await verifyEntryWith(
      { id: 'b0', rawText: '???', fields: {}, dedupeKey: 'k0' },
      async (q) => {
        calls.push(q.providerId);
        return notFound(q.providerId);
      },
      { activeProviderIds: ['crossref', 'openalex'] },
    );
    expect(calls).toEqual([]);
    expect(record.verdict).toBe('unmatched');
    expect(record.noteCode).toBe('insufficient_fields');
  });

  it('auto-degrades when exactly one provider fails and one healthy source remains', async () => {
    const { record } = await verifyEntryWith(
      entry(),
      async (q) => (q.providerId === 'openalex' ? fail('openalex', 'timeout') : ok('crossref', [work('crossref')])),
      { activeProviderIds: ['crossref', 'openalex'] },
    );
    expect(record.verdict).toBe('verified');
    expect(record.providerResults.openalex.status).toBe('timeout');
  });

  it('produces error when all providers fail', async () => {
    const { record } = await verifyEntryWith(
      entry(),
      async (q) => fail(q.providerId, 'timeout'),
      { activeProviderIds: ['crossref', 'openalex'] },
    );
    expect(record.verdict).toBe('error');
  });

  it('builds stable query keys for dedupe', () => {
    expect(queryKey({ providerId: 'crossref', op: 'lookupByDoi', doi: 'https://doi.org/10.1000/ABC.' })).toBe('lookupByDoi|crossref|10.1000/abc');
    expect(queryKey({ providerId: 'openalex', op: 'searchByTitle', title: 'Deep  Learning!', limit: 5 })).toBe('searchByTitle|openalex|deep learning|5');
  });
});
