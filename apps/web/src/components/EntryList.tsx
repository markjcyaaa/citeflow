import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, CircleCheck, Search } from 'lucide-react';
import type { BibEntry, InTextCitation } from '@citeflow/core';
import { useAppStore } from '../store/useAppStore';
import type { PrimaryFilter, StatusFilter } from '../store/useAppStore';
import { filterVisibleEntries, isStatusFilter, matchesPrimary, missingLinks, primaryCounts } from '../lib/selection';
import { useI18n } from '../i18n';
import { linkNoteText, linkStatusLabel } from '../i18n/format';
import { cn, Spinner, VerdictBadge, VERDICT_META } from './ui';

const PRIMARY_DESKTOP: PrimaryFilter[] = ['pending', 'done', 'all'];
const PRIMARY_MOBILE: PrimaryFilter[] = ['pending', 'all', 'done'];
const STATUS_OPTIONS: StatusFilter[] = ['all', 'conflict', 'minor_diff', 'error', 'missing'];

function entryBadge(entry: BibEntry): string {
  if (entry.explicitIndex != null) return '[' + entry.explicitIndex + ']';
  const author = entry.fields.authors && entry.fields.authors[0];
  if (author) {
    const surname = author.includes(',') ? author.split(',')[0].trim() : author.trim();
    return surname + (entry.fields.year ? ' ' + entry.fields.year : '');
  }
  return entry.id.replace('bib_', '#');
}

function shortTitle(entry: BibEntry): string {
  return entry.fields.title || entry.rawText.slice(0, 120);
}

export default function EntryList({ variant = 'desktop' }: { variant?: 'desktop' | 'mobile' }): JSX.Element {
  const entries = useAppStore((s) => s.entries);
  const records = useAppStore((s) => s.records);
  const links = useAppStore((s) => s.links);
  const inText = useAppStore((s) => s.inText);
  const selectedKey = useAppStore((s) => s.selectedKey);
  const primaryFilter = useAppStore((s) => s.primaryFilter);
  const statusFilter = useAppStore((s) => s.statusFilter);
  const search = useAppStore((s) => s.search);
  const verifying = useAppStore((s) => s.verifying);
  const selectKey = useAppStore((s) => s.selectKey);
  const openDetail = useAppStore((s) => s.openDetail);
  const setPrimaryFilter = useAppStore((s) => s.setPrimaryFilter);
  const setStatusFilter = useAppStore((s) => s.setStatusFilter);
  const setSearch = useAppStore((s) => s.setSearch);
  const autoAdvance = useAppStore((s) => s.autoAdvance);
  const setAutoAdvance = useAppStore((s) => s.setAutoAdvance);
  const { t } = useI18n();
  const [verifiedExpanded, setVerifiedExpanded] = useState(false);

  const counts = useMemo(() => primaryCounts(entries, records), [entries, records]);
  const visible = useMemo(
    () => filterVisibleEntries({ entries, records, primaryFilter, statusFilter, search }),
    [entries, records, primaryFilter, statusFilter, search],
  );
  const linksMissing = useMemo(() => missingLinks(links), [links]);
  const inTextById = useMemo(() => new Map<string, InTextCitation>(inText.map((c) => [c.id, c])), [inText]);

  const pills = variant === 'mobile' ? PRIMARY_MOBILE : PRIMARY_DESKTOP;

  const handleSelect = (key: string): void => {
    if (variant === 'mobile') openDetail(key);
    else selectKey(key);
  };

  const renderCard = (entry: BibEntry): JSX.Element => {
    const record = records[entry.id];
    const key = 'bib:' + entry.id;
    const active = selectedKey === key;
    const uncited = links.some((l) => l.status === 'uncited' && l.bibEntryIds.includes(entry.id));
    const ambiguous = links.some((l) => l.status === 'ambiguous' && l.bibEntryIds.includes(entry.id));
    const verdict = record?.verdict;
    const processed = records[entry.id] && matchesPrimary(record, 'done');
    return (
      <button
        key={entry.id}
        type="button"
        onClick={() => handleSelect(key)}
        className={cn(
          'relative block w-full min-w-0 rounded-xl border p-2.5 pl-3 text-left transition',
          active
            ? 'border-brand/50 bg-brand-tint shadow-sm'
            : 'border-hairline bg-surface hover:border-brand/30 hover:bg-canvas/60',
        )}
      >
        {verdict && <span className={cn('absolute inset-y-2 left-0 w-1 rounded-r', VERDICT_META[verdict].bar)} />}
        <div className="flex min-w-0 items-start justify-between gap-2">
          <span className="min-w-0 truncate rounded-md bg-canvas px-1.5 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums text-ink-secondary">
            {entryBadge(entry)}
          </span>
          {verdict ? (
            <VerdictBadge verdict={verdict} className="shrink-0" />
          ) : verifying ? (
            <Spinner className="h-3.5 w-3.5 shrink-0 text-ink-muted" />
          ) : null}
        </div>
        <div className="mt-1.5 line-clamp-2 break-words text-[12.5px] font-medium leading-4 text-ink">
          {shortTitle(entry)}
        </div>
        {(processed || uncited || ambiguous) && (
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {record?.userAction === 'accepted_suggestion' && (
              <span className="whitespace-nowrap rounded-full bg-brand-tint px-1.5 py-0.5 text-[10px] font-semibold text-brand">
                {t('action.accepted_suggestion')}
              </span>
            )}
            {record?.userAction === 'kept_original' && (
              <span className="whitespace-nowrap rounded-full bg-unmatched-bg px-1.5 py-0.5 text-[10px] font-semibold text-unmatched">
                {t('action.kept_original')}
              </span>
            )}
            {uncited && (
              <span className="whitespace-nowrap rounded-full bg-conflict-bg px-1.5 py-0.5 text-[10px] font-medium text-conflict">
                {linkStatusLabel(t, 'uncited')}
              </span>
            )}
            {ambiguous && (
              <span className="whitespace-nowrap rounded-full bg-conflict-bg px-1.5 py-0.5 text-[10px] font-medium text-conflict">
                {linkStatusLabel(t, 'ambiguous')}
              </span>
            )}
          </div>
        )}
      </button>
    );
  };

  const regularEntries = visible.filter((e) => records[e.id]?.verdict !== 'verified');
  const verifiedEntries = visible.filter((e) => records[e.id]?.verdict === 'verified');

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col">
      <div className="border-b border-hairline p-3">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
            aria-hidden="true"
          />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('list.searchPlaceholder')}
            aria-label={t('list.searchPlaceholder')}
            className="h-10 w-full min-w-0 rounded-lg border border-hairline bg-canvas/60 pl-8 pr-2.5 text-sm text-ink outline-none placeholder:text-ink-muted focus:border-brand focus:bg-surface lg:h-9"
          />
        </div>
        <div className="mt-2 grid grid-cols-3 gap-1.5">
          {pills.map((key) => {
            const active = primaryFilter === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setPrimaryFilter(key)}
                className={cn(
                  'inline-flex h-9 min-w-0 items-center justify-center gap-1 rounded-full px-2 text-xs font-medium transition',
                  active ? 'bg-brand text-white' : 'bg-canvas text-ink-secondary hover:bg-hairline/70',
                )}
              >
                <span className="truncate">{t('filter.' + key)}</span>
                <span className={cn('font-mono text-[10px] tabular-nums', active ? 'text-white/80' : 'text-ink-muted')}>
                  {counts[key]}
                </span>
              </button>
            );
          })}
        </div>
        <select
          value={statusFilter}
          onChange={(e) => {
            if (isStatusFilter(e.target.value)) setStatusFilter(e.target.value);
          }}
          aria-label={t('filter.any')}
          className="mt-2 h-9 w-full min-w-0 rounded-lg border border-hairline bg-surface px-2.5 text-xs text-ink-secondary outline-none focus:border-brand"
        >
          {STATUS_OPTIONS.map((key) => (
            <option key={key} value={key}>
              {t('filter.' + key)}
            </option>
          ))}
        </select>
        <div className="mt-1.5 flex min-w-0 items-center justify-between gap-2">
          <span className="min-w-0 truncate text-[11px] text-ink-secondary">{t('workbench.autoAdvance')}</span>
          <button
            type="button"
            role="switch"
            aria-checked={autoAdvance}
            aria-label={t('workbench.autoAdvance')}
            onClick={() => setAutoAdvance(!autoAdvance)}
            className="inline-flex h-11 w-12 shrink-0 items-center justify-center rounded-lg lg:h-7 lg:w-10"
          >
            <span
              className={cn(
                'relative inline-flex h-5 w-9 items-center rounded-full transition',
                autoAdvance ? 'bg-brand' : 'bg-hairline',
              )}
            >
              <span
                className={cn(
                  'inline-block h-4 w-4 transform rounded-full bg-surface shadow transition',
                  autoAdvance ? 'translate-x-[18px]' : 'translate-x-0.5',
                )}
              />
            </span>
          </button>
        </div>
      </div>

      <div className="cf-scroll min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2">
        {statusFilter === 'missing' ? (
          <>
            {linksMissing.length === 0 && (
              <div className="rounded-xl border border-dashed border-hairline p-4 text-center text-xs text-ink-muted">
                {t('list.noMissing')}
              </div>
            )}
            {linksMissing.map((link) => {
              const cite = link.inTextId ? inTextById.get(link.inTextId) : undefined;
              const key = 'link:' + link.id;
              const active = selectedKey === key;
              const detail = linkNoteText(t, link);
              return (
                <button
                  key={link.id}
                  type="button"
                  onClick={() => handleSelect(key)}
                  className={cn(
                    'block w-full min-w-0 rounded-xl border p-2.5 text-left transition',
                    active ? 'border-brand/50 bg-brand-tint' : 'border-hairline bg-surface hover:bg-canvas/60',
                  )}
                >
                  <div className="flex min-w-0 items-center justify-between gap-2">
                    <span className="min-w-0 truncate font-mono text-[11.5px] font-semibold text-ink">
                      {cite ? cite.rawText : detail || t('list.citationFallback')}
                    </span>
                    <span className="shrink-0 whitespace-nowrap rounded-full bg-error-bg px-2 py-0.5 text-[10px] font-semibold text-error">
                      {linkStatusLabel(t, link.status)}
                    </span>
                  </div>
                  <div className="mt-1 truncate text-[11px] text-ink-muted">
                    {link.status === 'missing_bib'
                      ? t('list.missingBibDetail')
                      : link.status === 'invalid_ref'
                        ? t('list.invalidRefDetail')
                        : t('list.ambiguousDetail')}
                    {detail ? ' ' + detail : ''}
                  </div>
                </button>
              );
            })}
          </>
        ) : (
          <>
            {visible.length === 0 && (
              <div className="rounded-xl border border-dashed border-hairline p-4 text-center text-xs text-ink-muted">
                {t('list.noMatch')}
              </div>
            )}
            {regularEntries.map(renderCard)}
            {verifiedEntries.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <button
                  type="button"
                  onClick={() => setVerifiedExpanded((v) => !v)}
                  aria-expanded={verifiedExpanded}
                  className="flex min-h-[40px] w-full items-center gap-2 rounded-lg bg-canvas px-2.5 py-2 text-xs font-medium text-ink-secondary transition hover:bg-hairline/60"
                >
                  {verifiedExpanded ? (
                    <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" />
                  ) : (
                    <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                  )}
                  <CircleCheck className="h-4 w-4 shrink-0 text-verified" aria-hidden="true" />
                  <span className="min-w-0 truncate">{t('list.verifiedGroup', { count: verifiedEntries.length })}</span>
                </button>
                {verifiedExpanded && verifiedEntries.map(renderCard)}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
