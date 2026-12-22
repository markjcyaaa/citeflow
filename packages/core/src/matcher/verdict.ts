import type {
  BibEntry,
  DiffField,
  FieldDiff,
  NormalizedWork,
  ParsedBibFields,
  ProviderResponse,
  ProviderStatus,
  VerdictLevel,
  RecordNoteCode,
  StructuredParams,
  VerificationRecord,
} from '../types/domain';
import {
  authorsLikelySame,
  firstAuthorMatch,
  formatAuthors,
  normalizeDoi,
  normalizeTitle,
  titleSimilarity,
  venueSimilarity,
} from './normalize';

export const VERDICT_ORDER: VerdictLevel[] = ['conflict', 'error', 'minor_diff', 'unmatched', 'verified'];

export const DIFF_FIELDS: DiffField[] = ['doi', 'title', 'authors', 'year', 'venue'];

export const FAILURE_STATUSES: ProviderStatus[] = ['timeout', 'rate_limited', 'circuit_open', 'error'];

export function isFailureStatus(status: ProviderStatus): boolean {
  return status === 'timeout' || status === 'rate_limited' || status === 'circuit_open' || status === 'error';
}

function asString(v: string | number | string[] | undefined): string | undefined {
  if (v == null) return undefined;
  if (Array.isArray(v)) return formatAuthors(v);
  return String(v);
}

/** Field value shown for a normalized provider work. */
export function workFieldValue(work: NormalizedWork | undefined, field: DiffField): string | undefined {
  if (!work) return undefined;
  switch (field) {
    case 'doi':
      return work.doi ? normalizeDoi(work.doi) ?? work.doi : undefined;
    case 'title':
      return work.title?.trim() || undefined;
    case 'authors':
      return formatAuthors(work.authors) ?? undefined;
    case 'year':
      return work.year != null ? String(work.year) : undefined;
    case 'venue':
      return work.venue?.trim() || undefined;
  }
}

export function userFieldValue(fields: ParsedBibFields, field: DiffField): string | undefined {
  switch (field) {
    case 'doi':
      return fields.doi?.trim() || undefined;
    case 'title':
      return fields.title?.trim() || undefined;
    case 'authors':
      return formatAuthors(fields.authors) ?? undefined;
    case 'year':
      return fields.year != null ? String(fields.year) : undefined;
    case 'venue':
      return fields.venue?.trim() || undefined;
  }
}

export function candidateScore(fields: ParsedBibFields, work: NormalizedWork): number {
  const t = fields.title ? titleSimilarity(fields.title, work.title) : 0;
  const a = firstAuthorMatch(fields.authors, work.authors);
  const authorScore = a === true ? 0.25 : 0;
  let yearScore = 0;
  if (fields.year != null && work.year != null) {
    const diff = Math.abs(fields.year - work.year);
    if (diff === 0) yearScore = 0.15;
    else if (diff === 1) yearScore = 0.05;
  }
  const userDoi = normalizeDoi(fields.doi);
  const workDoi = normalizeDoi(work.doi);
  const doiScore = userDoi && workDoi && userDoi === workDoi ? 0.6 : 0;
  return doiScore + t + authorScore + yearScore;
}

/** Rank candidates by relevance to the user's fields (stable on ties). */
export function rankCandidates(fields: ParsedBibFields, candidates: NormalizedWork[]): NormalizedWork[] {
  return candidates
    .map((work, index) => ({ work, index, score: candidateScore(fields, work) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((x) => x.work);
}

/** Confidence in the top title-search candidate, in [0, 1]. */
export function candidateConfidence(fields: ParsedBibFields, work: NormalizedWork): number {
  const t = fields.title ? titleSimilarity(fields.title, work.title) : 0;
  const a = firstAuthorMatch(fields.authors, work.authors);
  const authorScore = a === true ? 1 : a === undefined ? 0.5 : 0;
  let yearScore = 0.5;
  if (fields.year != null) {
    const years = [work.year, work.onlineYear, work.printYear].filter((v): v is number => v != null);
    if (years.includes(fields.year)) yearScore = 1;
    else if (years.some((y) => Math.abs(y - (fields.year as number)) === 1)) yearScore = 0.5;
    else yearScore = 0;
  }
  const score = 0.85 * t + 0.1 * authorScore + 0.05 * yearScore;
  return Math.max(0, Math.min(1, score));
}

function buildFieldDiff(
  field: DiffField,
  fields: ParsedBibFields,
  providerValues: Record<string, string | undefined>,
  work: NormalizedWork | undefined,
): FieldDiff {
  const userValue = userFieldValue(fields, field);
  const base = { field, userValue, providerValues } as const;
  if (!work) {
    return { ...base, severity: 'match' };
  }
  switch (field) {
    case 'doi': {
      const userDoi = normalizeDoi(fields.doi);
      const workDoi = normalizeDoi(work.doi);
      if (userDoi && workDoi) {
        if (userDoi === workDoi) return { ...base, severity: 'match' };
        return { ...base, severity: 'major', reasonCode: 'doi_mismatch' };
      }
      if (!userDoi && workDoi) return { ...base, severity: 'minor', reasonCode: 'missing_doi' };
      if (userDoi && !workDoi) return { ...base, severity: 'minor', reasonCode: 'provider_missing_doi' };
      return { ...base, severity: 'match' };
    }
    case 'title': {
      const userTitle = fields.title?.trim();
      const workTitle = work.title?.trim();
      if (!userTitle && workTitle) return { ...base, severity: 'minor', reasonCode: 'missing_title' };
      if (userTitle && !workTitle) return { ...base, severity: 'minor', reasonCode: 'provider_missing_title' };
      if (!userTitle && !workTitle) return { ...base, severity: 'match' };
      const nu = normalizeTitle(userTitle);
      const nw = normalizeTitle(workTitle);
      const sim = titleSimilarity(userTitle, workTitle);
      if (nu === nw) {
        if (userTitle === workTitle) return { ...base, severity: 'match' };
        return { ...base, severity: 'minor', reasonCode: 'casing_or_punctuation' };
      }
      if (sim >= 0.9) return { ...base, severity: 'minor', reasonCode: 'title_minor_diff' };
      return { ...base, severity: 'major', reasonCode: 'title_mismatch' };
    }
    case 'authors': {
      const ua = (fields.authors ?? []).filter(Boolean);
      const wa = (work.authors ?? []).filter(Boolean);
      if (ua.length === 0 && wa.length > 0) return { ...base, severity: 'minor', reasonCode: 'missing_authors' };
      if (ua.length > 0 && wa.length === 0) return { ...base, severity: 'minor', reasonCode: 'provider_missing_authors' };
      if (ua.length === 0 && wa.length === 0) return { ...base, severity: 'match' };
      const firstOk = authorsLikelySame(ua[0], wa[0]);
      if (!firstOk) return { ...base, severity: 'major', reasonCode: 'author_mismatch' };
      let allOk = ua.length === wa.length;
      if (allOk) {
        for (let i = 0; i < ua.length; i += 1) {
          if (!authorsLikelySame(ua[i], wa[i])) {
            allOk = false;
            break;
          }
        }
      }
      if (allOk) return { ...base, severity: 'match' };
      return { ...base, severity: 'minor', reasonCode: 'author_format_diff' };
    }
    case 'year': {
      const uy = fields.year;
      const wy = work.year;
      if (uy == null && wy != null) return { ...base, severity: 'minor', reasonCode: 'missing_year' };
      if (uy != null && wy == null) return { ...base, severity: 'minor', reasonCode: 'provider_missing_year' };
      if (uy == null && wy == null) return { ...base, severity: 'match' };
      if (uy === wy) return { ...base, severity: 'match' };
      const u = uy as number;
      const w = wy as number;
      const alt = [work.onlineYear, work.printYear].filter((v): v is number => v != null);
      if (alt.includes(u)) return { ...base, severity: 'minor', reasonCode: 'online_print_year_diff' };
      if (Math.abs(u - w) === 1) return { ...base, severity: 'minor', reasonCode: 'year_off_by_one' };
      return { ...base, severity: 'major', reasonCode: 'year_mismatch' };
    }
    case 'venue': {
      const uv = fields.venue?.trim();
      const wv = work.venue?.trim();
      if (!uv && wv) return { ...base, severity: 'minor', reasonCode: 'missing_venue' };
      if (uv && !wv) return { ...base, severity: 'match', reasonCode: 'provider_missing_venue' };
      if (!uv && !wv) return { ...base, severity: 'match' };
      const u = uv as string;
      const w = wv as string;
      if (normalizeTitle(u) === normalizeTitle(w)) {
        if (u === w) return { ...base, severity: 'match' };
        return { ...base, severity: 'minor', reasonCode: 'venue_casing_or_punctuation' };
      }
      const sim = venueSimilarity(u, w);
      if (sim >= 0.5) return { ...base, severity: 'minor', reasonCode: 'venue_variant' };
      return { ...base, severity: 'major', reasonCode: 'venue_mismatch' };
    }
  }
}

export interface ProviderDisagreement {
  field: DiffField;
  providerA: string;
  providerB: string;
}

function compareProviderTops(
  _fields: ParsedBibFields,
  tops: Array<{ providerId: string; work: NormalizedWork }>,
): ProviderDisagreement | undefined {
  for (let i = 0; i < tops.length; i += 1) {
    for (let j = i + 1; j < tops.length; j += 1) {
      const a = tops[i].work;
      const b = tops[j].work;
      const da = normalizeDoi(a.doi);
      const db = normalizeDoi(b.doi);
      if (da && db && da !== db) return { field: 'doi', providerA: tops[i].providerId, providerB: tops[j].providerId };
      if (a.title && b.title && titleSimilarity(a.title, b.title) < 0.9) {
        return { field: 'title', providerA: tops[i].providerId, providerB: tops[j].providerId };
      }
      const aa = (a.authors ?? []).filter(Boolean);
      const ba = (b.authors ?? []).filter(Boolean);
      if (aa.length > 0 && ba.length > 0 && !authorsLikelySame(aa[0], ba[0])) {
        return { field: 'authors', providerA: tops[i].providerId, providerB: tops[j].providerId };
      }
      if (a.year != null && b.year != null && Math.abs(a.year - b.year) >= 2) {
        return { field: 'year', providerA: tops[i].providerId, providerB: tops[j].providerId };
      }
    }
  }
  return undefined;
}

function hasCompetingCandidate(fields: ParsedBibFields, ranked: NormalizedWork[]): boolean {
  if (ranked.length < 2) return false;
  const top = ranked[0];
  const second = ranked[1];
  const sim = fields.title ? titleSimilarity(fields.title, second.title) : 0;
  if (sim < 0.85) return false;
  const dTop = normalizeDoi(top.doi);
  const dSecond = normalizeDoi(second.doi);
  if (dTop && dSecond && dTop === dSecond) return false;
  return true;
}

export interface EvaluateOptions {
  /** Explicitly allow single-source verification (degraded mode). Default false. */
  degradedMode?: boolean;
}

function emptyRecord(
  entry: BibEntry,
  providerResults: Record<string, ProviderResponse>,
  verdict: VerdictLevel,
  noteCode: RecordNoteCode,
  noteParams?: StructuredParams,
): VerificationRecord {
  const record: VerificationRecord = { bibEntryId: entry.id, providerResults, diffs: [], verdict, userAction: 'pending', noteCode };
  if (noteParams) record.noteParams = noteParams;
  return record;
}

/**
 * Deterministic 4-level verdict evaluation (pure).
 * verified | minor_diff | conflict | unmatched | error.
 */
export function evaluateEntry(
  entry: BibEntry,
  providerResults: Record<string, ProviderResponse>,
  options: EvaluateOptions = {},
): VerificationRecord {
  const fields = entry.fields ?? {};
  const providerIds = Object.keys(providerResults).sort();
  const responses = providerIds.map((id) => providerResults[id]);
  const failed = responses.filter((r) => isFailureStatus(r.status));
  const okWithCandidates = responses.filter((r) => r.status === 'ok' && r.candidates.length > 0);
  const degraded = options.degradedMode === true;
  const required = degraded ? 1 : 2;

  if (okWithCandidates.length === 0) {
    if (failed.length > 0) {
      const summary = failed.map((r) => r.providerId + '=' + r.status).join(', ');
      return emptyRecord(entry, providerResults, 'error', 'provider_failure', { failures: summary });
    }
    return emptyRecord(entry, providerResults, 'unmatched', 'no_candidates');
  }

  if (failed.length > 0 && okWithCandidates.length < required) {
    const summary = failed.map((r) => r.providerId + '=' + r.status).join(', ');
    return emptyRecord(entry, providerResults, 'error', 'provider_failure', { failures: summary });
  }

  const tops: Array<{ providerId: string; work: NormalizedWork; ranked: NormalizedWork[] }> = [];
  for (const id of providerIds) {
    const resp = providerResults[id];
    if (resp.status !== 'ok' || resp.candidates.length === 0) continue;
    const ranked = rankCandidates(fields, resp.candidates);
    tops.push({ providerId: id, work: ranked[0], ranked });
  }

  // Representative work: best candidate score, ties prefer more complete metadata.
  const completeness = (w: NormalizedWork): number =>
    (w.title ? 1 : 0) + (w.doi ? 1 : 0) + (w.authors.length ? 1 : 0) + (w.year != null ? 1 : 0) + (w.venue ? 1 : 0);
  let representative = tops[0];
  let repScore = candidateScore(fields, tops[0].work);
  for (const t of tops.slice(1)) {
    const s = candidateScore(fields, t.work);
    if (s > repScore + 1e-9 || (Math.abs(s - repScore) <= 1e-9 && completeness(t.work) > completeness(representative.work))) {
      representative = t;
      repScore = s;
    }
  }
  const work = representative.work;

  const providerValuesByField = {} as Record<DiffField, Record<string, string | undefined>>;
  for (const field of DIFF_FIELDS) {
    const map: Record<string, string | undefined> = {};
    for (const id of providerIds) {
      const t = tops.find((x) => x.providerId === id);
      map[id] = workFieldValue(t?.work, field);
    }
    providerValuesByField[field] = map;
  }

  const diffs: FieldDiff[] = DIFF_FIELDS.map((field) =>
    buildFieldDiff(field, fields, providerValuesByField[field], work),
  );

  const disagreement = compareProviderTops(fields, tops.map((t) => ({ providerId: t.providerId, work: t.work })));
  const competing = tops.some((t) => hasCompetingCandidate(fields, t.ranked));
  const majorDiffs = diffs.filter((d) => d.severity === 'major');
  const minorDiffs = diffs.filter((d) => d.severity === 'minor');

  let verdict: VerdictLevel;
  let noteCode: RecordNoteCode | undefined;
  let noteParams: StructuredParams | undefined;

  if (disagreement) {
    verdict = 'conflict';
    noteCode = 'provider_disagreement';
    noteParams = { field: disagreement.field, providerA: disagreement.providerA, providerB: disagreement.providerB };
  } else if (majorDiffs.length > 0) {
    verdict = 'conflict';
    noteCode = 'major_diff';
    noteParams = { fields: majorDiffs.map((d) => d.field + (d.reasonCode ? ':' + d.reasonCode : '')).join(',') };
  } else if (competing) {
    verdict = 'conflict';
    noteCode = 'competing_candidate';
  } else if (minorDiffs.length > 0) {
    verdict = 'minor_diff';
  } else {
    const titleSim = fields.title && work.title ? titleSimilarity(fields.title, work.title) : 0;
    const authorOk = firstAuthorMatch(fields.authors, work.authors) === true;
    const yearOk = fields.year != null && work.year != null && fields.year === work.year;
    const userDoi = normalizeDoi(fields.doi);
    const workDoi = normalizeDoi(work.doi);
    const doiOk = !userDoi || (!!workDoi && userDoi === workDoi);
    const enoughSources = degraded ? tops.length >= 1 : tops.length >= 2;
    if (titleSim >= 0.92 && authorOk && yearOk && doiOk && enoughSources) {
      verdict = 'verified';
    } else {
      verdict = 'minor_diff';
      if (!enoughSources) noteCode = 'single_source_verification';
      else if (titleSim < 0.92) noteCode = 'title_similarity_below_threshold';
      else if (!authorOk) noteCode = 'author_unconfirmed';
      else if (!yearOk) noteCode = 'year_unconfirmed';
      else if (!doiOk) noteCode = 'doi_unconfirmed';
    }
  }

  let suggestedFields: ParsedBibFields | undefined;
  if (verdict === 'minor_diff' && minorDiffs.length > 0) {
    const s: ParsedBibFields = {};
    for (const d of minorDiffs) {
      switch (d.field) {
        case 'doi':
          if (work.doi) s.doi = normalizeDoi(work.doi) ?? work.doi;
          break;
        case 'title':
          if (work.title) s.title = work.title;
          break;
        case 'authors':
          if (work.authors.length > 0) s.authors = [...work.authors];
          break;
        case 'year':
          if (work.year != null) s.year = work.year;
          break;
        case 'venue':
          if (work.venue) s.venue = work.venue;
          break;
      }
    }
    if (Object.keys(s).length > 0) suggestedFields = s;
  }

  const record: VerificationRecord = {
    bibEntryId: entry.id,
    providerResults,
    diffs,
    verdict,
    userAction: 'pending',
  };
  if (suggestedFields) record.suggestedFields = suggestedFields;
  if (noteCode) record.noteCode = noteCode;
  if (noteParams) record.noteParams = noteParams;
  return record;
}
