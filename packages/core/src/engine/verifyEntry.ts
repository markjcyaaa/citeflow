import type { BibEntry, ProviderResponse, VerificationRecord } from '../types/domain';
import { isFailureStatus, candidateConfidence, evaluateEntry, rankCandidates } from '../matcher/verdict';
import { normalizeDoi, normalizeTitle } from '../matcher/normalize';

export interface ProviderQuery {
  providerId: string;
  op: 'lookupByDoi' | 'searchByTitle';
  doi?: string;
  title?: string;
  authors?: string[];
  year?: number;
  limit?: number;
}

export type ProviderQueryFn = (q: ProviderQuery) => Promise<ProviderResponse>;

export interface VerifyEntryOptions {
  activeProviderIds: string[];
  /** Explicitly allow single-source verification (degraded mode). */
  degradedMode?: boolean;
  /** When a provider fails and exactly one healthy source remains, retry evaluation in degraded mode. Default true. */
  allowAutoDegrade?: boolean;
  /** Re-query by title even when the entry carries a DOI ("Re-query by Title"). */
  forceTitleSearch?: boolean;
}

export interface VerifyEntryOutcome {
  record: VerificationRecord;
  queries: ProviderQuery[];
}

/** Stable key for deduplicating identical provider queries and indexing static replay fixtures. */
export function queryKey(q: ProviderQuery): string {
  if (q.op === 'lookupByDoi') {
    return 'lookupByDoi|' + q.providerId + '|' + (normalizeDoi(q.doi) ?? '');
  }
  return 'searchByTitle|' + q.providerId + '|' + normalizeTitle(q.title ?? '') + '|' + String(q.limit ?? 5);
}

function thrownResponse(providerId: string, err: unknown): ProviderResponse {
  return {
    providerId,
    ok: false,
    status: 'error',
    latencyMs: 0,
    fetchedAt: '1970-01-01T00:00:00.000Z',
    candidates: [],
    errorCode: 'QUERY_ERROR',
  };
}

/**
 * Pure orchestration of provider routing for one BibEntry.
 * The caller injects the I/O through queryFn, so the same function powers
 * the local server and the static-replay transport.
 */
export async function verifyEntryWith(
  entry: BibEntry,
  queryFn: ProviderQueryFn,
  options: VerifyEntryOptions,
): Promise<VerifyEntryOutcome> {
  const queries: ProviderQuery[] = [];
  const providerResults: Record<string, ProviderResponse> = {};
  const ids = Array.from(new Set(options.activeProviderIds));
  const fields = entry.fields ?? {};

  if (ids.length === 0) {
    return {
      queries,
      record: { bibEntryId: entry.id, providerResults, diffs: [], verdict: 'error', userAction: 'pending', noteCode: 'no_active_providers' },
    };
  }

  const doi = options.forceTitleSearch ? undefined : normalizeDoi(fields.doi);
  if (doi) {
    await Promise.all(
      ids.map(async (pid) => {
        const q: ProviderQuery = { providerId: pid, op: 'lookupByDoi', doi };
        queries.push(q);
        try {
          providerResults[pid] = await queryFn(q);
        } catch (err) {
          providerResults[pid] = thrownResponse(pid, err);
        }
      }),
    );
  } else if (fields.title && fields.title.trim()) {
    const primary = ids.includes('openalex') ? 'openalex' : ids[0];
    const secondary = ids.includes('crossref') && primary !== 'crossref' ? 'crossref' : ids.find((id) => id !== primary);
    const title = fields.title.trim();
    const searchQuery = (providerId: string): ProviderQuery => ({
      providerId,
      op: 'searchByTitle',
      title,
      authors: fields.authors,
      year: fields.year,
      limit: 5,
    });

    const q1 = searchQuery(primary);
    queries.push(q1);
    let primaryResp: ProviderResponse;
    try {
      primaryResp = await queryFn(q1);
    } catch (err) {
      primaryResp = thrownResponse(primary, err);
    }
    providerResults[primary] = primaryResp;

    if (secondary) {
      let q2: ProviderQuery;
      if (primaryResp.status === 'ok' && primaryResp.candidates.length > 0) {
        const ranked = rankCandidates(fields, primaryResp.candidates);
        const top = ranked[0];
        const conf = top ? candidateConfidence(fields, top) : 0;
        const topDoi = normalizeDoi(top?.doi);
        if (top && conf >= 0.85 && topDoi) {
          q2 = { providerId: secondary, op: 'lookupByDoi', doi: topDoi };
        } else {
          q2 = searchQuery(secondary);
        }
      } else {
        q2 = searchQuery(secondary);
      }
      queries.push(q2);
      try {
        providerResults[secondary] = await queryFn(q2);
      } catch (err) {
        providerResults[secondary] = thrownResponse(secondary, err);
      }
    }
  } else {
    return {
      queries,
      record: { bibEntryId: entry.id, providerResults, diffs: [], verdict: 'unmatched', userAction: 'pending', noteCode: 'insufficient_fields' },
    };
  }

  let record = evaluateEntry(entry, providerResults, {
    degradedMode: options.degradedMode ?? ids.length === 1,
  });

  if (record.verdict === 'error' && options.allowAutoDegrade !== false) {
    const responses = Object.values(providerResults);
    const okWithCandidates = responses.filter((r) => r.status === 'ok' && r.candidates.length > 0).length;
    const hasFailure = responses.some((r) => isFailureStatus(r.status));
    if (hasFailure && okWithCandidates === 1) {
      record = evaluateEntry(entry, providerResults, { degradedMode: true });
    }
  }

  return { record, queries };
}
