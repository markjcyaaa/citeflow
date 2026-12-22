import { useMemo } from 'react';
import type { BibEntry, InTextCitation, VerdictLevel } from '@citeflow/core';
import { sortEntriesBySeverity, useAppStore } from '../store/useAppStore';
import type { FilterKey } from '../store/useAppStore';
import { useI18n } from '../i18n';
import { linkNoteText, linkStatusLabel, providerStatusLabel } from '../i18n/format';
import { cn, VerdictBadge, VERDICT_META } from './ui';

const VERDICTS: VerdictLevel[] = ['conflict', 'error', 'minor_diff', 'unmatched', 'verified'];

const FILTER_KEYS: FilterKey[] = ['all', 'conflict', 'error', 'minor_diff', 'unmatched', 'verified', 'missing'];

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

export default function EntryList(): JSX.Element {
  const entries = useAppStore((s) => s.entries);
  const records = useAppStore((s) => s.records);
  const links = useAppStore((s) => s.links);
  const inText = useAppStore((s) => s.inText);
  const selectedKey = useAppStore((s) => s.selectedKey);
  const filter = useAppStore((s) => s.filter);
  const search = useAppStore((s) => s.search);
  const selectKey = useAppStore((s) => s.selectKey);
  const setFilter = useAppStore((s) => s.setFilter);
  const setSearch = useAppStore((s) => s.setSearch);
  const { t } = useI18n();

  const sorted = useMemo(() => sortEntriesBySeverity(entries, records), [entries, records]);
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: entries.length, missing: 0 };
    for (const v of VERDICTS) c[v] = 0;
    for (const e of entries) {
      const r = records[e.id];
      if (r) c[r.verdict] = (c[r.verdict] ?? 0) + 1;
    }
    c.missing = links.filter((l) => l.status === 'missing_bib' || l.status === 'invalid_ref' || l.status === 'ambiguous').length;
    return c;
  }, [entries, records, links]);

  const q = search.trim().toLowerCase();
  const visible = sorted.filter((e) => {
    if (filter !== 'all' && filter !== 'missing') {
      const r = records[e.id];
      if (!r || r.verdict !== filter) return false;
    }
    if (q) {
      const hay = [e.rawText, e.fields.title ?? '', e.fields.doi ?? '', (e.fields.authors ?? []).join(' ')].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const missingLinks = links.filter((l) => l.status === 'missing_bib' || l.status === 'invalid_ref' || l.status === 'ambiguous');
  const inTextById = new Map<string, InTextCitation>(inText.map((c) => [c.id, c]));

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col">
      <div className="border-b border-slate-100 p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <h2 className="text-xs font-bold uppercase tracking-wide text-slate-500">{t('list.references')}</h2>
          <span className="shrink-0 whitespace-nowrap text-[11px] text-slate-400">{t('list.entryCount', { count: entries.length })}</span>
        </div>
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('list.searchPlaceholder')}
          className="w-full min-w-0 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700 outline-none placeholder:text-slate-400 focus:border-indigo-400 focus:bg-white"
        />
        <div className="mt-2 flex flex-wrap gap-1">
          {FILTER_KEYS.map((key) => {
            const active = filter === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={cn(
                  'inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-1 text-[10.5px] font-semibold transition',
                  active ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200',
                )}
              >
                {t('filter.' + key)}
                <span className={cn('rounded px-1 text-[9.5px]', active ? 'bg-white/20' : 'bg-white/70 text-slate-500')}>
                  {counts[key] ?? 0}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="cf-scroll min-h-0 flex-1 overflow-y-auto p-2">
        {filter === 'missing' ? (
          <div className="space-y-1.5">
            {missingLinks.length === 0 && (
              <div className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-400">
                {t('list.noMissing')}
              </div>
            )}
            {missingLinks.map((link) => {
              const cite = link.inTextId ? inTextById.get(link.inTextId) : undefined;
              const key = 'link:' + link.id;
              const active = selectedKey === key;
              const statusCls =
                link.status === 'ambiguous'
                  ? 'bg-amber-50 text-amber-700 ring-amber-600/20'
                  : 'bg-rose-50 text-rose-700 ring-rose-600/20';
              const detail = linkNoteText(t, link);
              return (
                <button
                  key={link.id}
                  type="button"
                  onClick={() => selectKey(key)}
                  className={cn(
                    'block w-full rounded-xl border p-2.5 text-left transition',
                    active ? 'border-rose-300 bg-rose-50/50 ring-1 ring-rose-200' : 'border-slate-200 bg-white hover:bg-slate-50',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate font-mono text-[11.5px] font-semibold text-slate-800">
                      {cite ? cite.rawText : detail || t('list.citationFallback')}
                    </span>
                    <span className={cn('shrink-0 whitespace-nowrap rounded-full px-1.5 py-0.5 text-[10px] font-semibold ring-1 ring-inset', statusCls)}>
                      {linkStatusLabel(t, link.status)}
                    </span>
                  </div>
                  <div className="mt-1 truncate text-[11px] text-slate-500">
                    {link.status === 'missing_bib'
                      ? t('list.missingBibDetail', { detail })
                      : link.status === 'invalid_ref'
                        ? t('list.invalidRefDetail', { detail })
                        : t('list.ambiguousDetail', { detail })}
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="space-y-1.5">
            {visible.length === 0 && (
              <div className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-xs text-slate-400">
                {t('list.noMatchFilter')}
              </div>
            )}
            {visible.map((entry) => {
              const record = records[entry.id];
              const key = 'bib:' + entry.id;
              const active = selectedKey === key;
              const uncited = links.some((l) => l.status === 'uncited' && l.bibEntryIds.includes(entry.id));
              const ambiguous = links.some((l) => l.status === 'ambiguous' && l.bibEntryIds.includes(entry.id));
              const verdict = record?.verdict;
              return (
                <button
                  key={entry.id}
                  type="button"
                  onClick={() => selectKey(key)}
                  className={cn(
                    'relative block w-full rounded-xl border p-2.5 pl-3 text-left transition',
                    active ? 'border-indigo-300 bg-indigo-50/50 shadow-sm ring-1 ring-indigo-200' : 'border-slate-200 bg-white hover:bg-slate-50',
                  )}
                >
                  {verdict && <span className={cn('absolute inset-y-2 left-0 w-1 rounded-r', VERDICT_META[verdict].bar)} />}
                  <div className="flex items-start justify-between gap-2">
                    <span className="min-w-0 truncate rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-slate-700">
                      {entryBadge(entry)}
                    </span>
                    {verdict && <VerdictBadge verdict={verdict} className="shrink-0" />}
                  </div>
                  <div className="mt-1.5 line-clamp-2 text-[12px] font-medium leading-4 text-slate-800">{shortTitle(entry)}</div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1">
                    {entry.fields.year != null && (
                      <span className="text-[10px] text-slate-400">{entry.fields.year}</span>
                    )}
                    {uncited && <span className="whitespace-nowrap rounded bg-amber-50 px-1.5 py-0.5 text-[9.5px] font-semibold text-amber-700">{linkStatusLabel(t, 'uncited')}</span>}
                    {ambiguous && <span className="whitespace-nowrap rounded bg-amber-50 px-1.5 py-0.5 text-[9.5px] font-semibold text-amber-700">{linkStatusLabel(t, 'ambiguous')}</span>}
                    {record &&
                      Object.values(record.providerResults)
                        .sort((a, b) => a.providerId.localeCompare(b.providerId))
                        .map((p) => (
                          <span
                            key={p.providerId}
                            title={p.providerId + ': ' + providerStatusLabel(t, p.status)}
                            className={cn(
                              'inline-flex items-center gap-1 whitespace-nowrap text-[9.5px] font-medium',
                              p.status === 'ok' ? 'text-emerald-600' : p.status === 'not_found' ? 'text-slate-400' : 'text-rose-600',
                            )}
                          >
                            <span className={cn('h-1.5 w-1.5 rounded-full', p.status === 'ok' ? 'bg-emerald-500' : p.status === 'not_found' ? 'bg-slate-300' : 'bg-rose-500')} />
                            {p.providerId}
                          </span>
                        ))}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
