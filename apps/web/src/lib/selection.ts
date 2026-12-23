import type { BibEntry, CitationLink, VerificationRecord } from '@citeflow/core';
import type { AppState, PrimaryFilter, StatusFilter } from '../store/useAppStore';
import { sortEntriesBySeverity } from '../store/useAppStore';

export function isProcessed(record?: VerificationRecord): boolean {
  return !!record && (record.userAction === 'accepted_suggestion' || record.userAction === 'kept_original');
}

export function matchesPrimary(record: VerificationRecord | undefined, filter: PrimaryFilter): boolean {
  if (filter === 'all') return true;
  const processed = isProcessed(record);
  return filter === 'done' ? processed : !processed;
}

export function primaryCounts(entries: BibEntry[], records: Record<string, VerificationRecord>): Record<PrimaryFilter, number> {
  let done = 0;
  for (const e of entries) {
    if (isProcessed(records[e.id])) done += 1;
  }
  return { pending: entries.length - done, done, all: entries.length };
}

export function missingLinks(links: CitationLink[]): CitationLink[] {
  return links.filter((l) => l.status === 'missing_bib' || l.status === 'invalid_ref' || l.status === 'ambiguous');
}

type SelectionSlice = Pick<AppState, 'entries' | 'records' | 'primaryFilter' | 'statusFilter' | 'search'>;

export function filterVisibleEntries(state: SelectionSlice): BibEntry[] {
  const { entries, records, primaryFilter, statusFilter, search } = state;
  if (statusFilter === 'missing') return [];
  const sorted = sortEntriesBySeverity(entries, records);
  const q = search.trim().toLowerCase();
  return sorted.filter((e) => {
    const record = records[e.id];
    if (!matchesPrimary(record, primaryFilter)) return false;
    if (statusFilter !== 'all') {
      if (!record || record.verdict !== statusFilter) return false;
    }
    if (q) {
      const hay = [e.rawText, e.fields.title ?? '', e.fields.doi ?? '', (e.fields.authors ?? []).join(' ')]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function isStatusFilter(value: string): value is StatusFilter {
  return value === 'all' || value === 'conflict' || value === 'minor_diff' || value === 'error' || value === 'missing';
}
