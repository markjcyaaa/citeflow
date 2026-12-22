import { useMemo } from 'react';
import { DIFF_FIELDS, rankCandidates, userFieldValue, workFieldValue } from '@citeflow/core';
import type { BibEntry, DiffField, FieldDiff, InTextCitation, NormalizedWork, ProviderResponse, VerificationRecord } from '@citeflow/core';
import { useAppStore } from '../store/useAppStore';
import { useI18n } from '../i18n';
import {
  diffReasonLabel,
  fieldLabel,
  linkNoteText,
  linkStatusLabel,
  providerStatusLabel,
  recordNoteText,
} from '../i18n/format';
import { cn, IconExternal, IconRefresh, Spinner, VerdictBadge, VERDICT_META } from './ui';

function formatAuthorList(authors?: string[]): string {
  return (authors ?? []).join('; ');
}

function suggestedText(field: DiffField, value: unknown): string {
  if (Array.isArray(value)) return value.join('; ');
  if (value == null) return '—';
  return String(value);
}

export default function DiffPane(): JSX.Element {
  const selectedKey = useAppStore((s) => s.selectedKey);
  const links = useAppStore((s) => s.links);
  const inText = useAppStore((s) => s.inText);
  const entries = useAppStore((s) => s.entries);
  const records = useAppStore((s) => s.records);
  const { t } = useI18n();

  if (!selectedKey) {
    return (
      <div className="flex h-full items-center justify-center p-8 text-center text-sm text-slate-400">
        {t('diff.selectPrompt')}
      </div>
    );
  }

  if (selectedKey.startsWith('link:')) {
    const linkId = selectedKey.slice(5);
    const link = links.find((l) => l.id === linkId);
    const cite = link && link.inTextId ? inText.find((c) => c.id === link.inTextId) : undefined;
    return <MissingCitationView link={link} cite={cite} />;
  }

  const bibId = selectedKey.startsWith('bib:') ? selectedKey.slice(4) : selectedKey;
  const entry = entries.find((e) => e.id === bibId);
  const record = records[bibId];
  if (!entry) {
    return <div className="p-8 text-center text-sm text-slate-400">{t('diff.noRecord')}</div>;
  }
  if (!record) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center text-sm text-slate-400">
        <Spinner className="text-indigo-500" />
        {t('workbench.verifying')}
      </div>
    );
  }
  return <EntryDiffView entry={entry} record={record} />;
}

function MissingCitationView({ link, cite }: { link?: ReturnType<typeof useAppStore.getState>['links'][number]; cite?: InTextCitation }): JSX.Element {
  const { t } = useI18n();
  const detail = link ? linkNoteText(t, link) : '';
  return (
    <div className="flex h-full min-w-0 flex-col">
      <div className="border-b border-slate-200 px-4 py-3">
        <div className="text-xs font-bold uppercase tracking-wide text-slate-500">{t('diff.auditTitle')}</div>
      </div>
      <div className="cf-scroll min-h-0 flex-1 overflow-y-auto p-4">
        <div className="rounded-2xl border border-rose-200 bg-rose-50/60 p-4">
          <div className="flex items-center gap-2">
            <span className="whitespace-nowrap rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
              {link ? linkStatusLabel(t, link.status) : t('diff.missing')}
            </span>
          </div>
          <div className="mt-3 break-words rounded-lg bg-white px-3 py-2 font-mono text-sm font-semibold text-slate-800 ring-1 ring-rose-200">
            {cite ? cite.rawText : t('diff.citationMissing')}
          </div>
          <p className="mt-3 break-words text-xs leading-5 text-slate-600">
            {link?.status === 'missing_bib' && t('diff.missingBibExplain')}
            {link?.status === 'invalid_ref' && t('diff.invalidRefExplain', { detail })}
            {link?.status === 'ambiguous' && t('diff.ambiguousExplain')}
          </p>
          {link?.noteCode && <div className="mt-2 break-words text-[11px] text-slate-500">{t('diff.detail', { detail })}</div>}
          {cite && (
            <div className="mt-2 text-[11px] text-slate-500">
              {t('diff.charSpan', { start: cite.charStart, end: cite.charEnd })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function EntryDiffView({ entry, record }: { entry: BibEntry; record: VerificationRecord }): JSX.Element {
  const busy = useAppStore((s) => s.busy);
  const acceptSuggestion = useAppStore((s) => s.acceptSuggestion);
  const keepOriginal = useAppStore((s) => s.keepOriginal);
  const requeryByTitle = useAppStore((s) => s.requeryByTitle);
  const retryEntry = useAppStore((s) => s.retryEntry);
  const { t } = useI18n();
  const meta = VERDICT_META[record.verdict];

  const providerIds = useMemo(() => Object.keys(record.providerResults).sort(), [record.providerResults]);
  const topByProvider = useMemo(() => {
    const map: Record<string, NormalizedWork | undefined> = {};
    for (const pid of providerIds) {
      const resp = record.providerResults[pid];
      map[pid] = resp.status === 'ok' ? rankCandidates(entry.fields, resp.candidates)[0] : undefined;
    }
    return map;
  }, [providerIds, record.providerResults, entry.fields]);
  const diffByField = useMemo(() => {
    const map = new Map<DiffField, FieldDiff>();
    for (const d of record.diffs) map.set(d.field, d);
    return map;
  }, [record.diffs]);

  const hasSuggestion = !!record.suggestedFields && Object.keys(record.suggestedFields).length > 0;
  const accepted = record.userAction === 'accepted_suggestion';
  const kept = record.userAction === 'kept_original';
  const noteText = recordNoteText(t, record);

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col">
      <div className="shrink-0 border-b border-slate-200 px-4 py-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-bold uppercase tracking-wide text-slate-500">{t('diff.fieldComparison')}</div>
            <div className="mt-0.5 line-clamp-2 break-words text-[11px] leading-4 text-slate-400">{entry.rawText}</div>
          </div>
          <VerdictBadge verdict={record.verdict} className="shrink-0" />
        </div>
        <p className="mt-2 text-[11px] leading-4 text-slate-500">{t('verdict.' + record.verdict + '.description')}</p>
        {noteText && <div className="mt-1 break-words text-[10.5px] text-slate-400">{t('diff.noteLabel')}{noteText}</div>}

        <div className="mt-3 flex flex-wrap gap-1.5">
          <button
            type="button"
            disabled={!hasSuggestion || accepted || busy}
            onClick={() => acceptSuggestion(entry.id)}
            className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[11px] font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {t('diff.acceptSuggestion')}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => keepOriginal(entry.id)}
            className={cn(
              'whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition disabled:opacity-40',
              kept ? 'border-slate-400 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
            )}
          >
            {t('diff.keepOriginal')}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void requeryByTitle(entry.id)}
            className="whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40"
          >
            {t('diff.requeryByTitle')}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void retryEntry(entry.id)}
            className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40"
          >
            <IconRefresh className="h-3.5 w-3.5" />
            {t('diff.retry')}
          </button>
        </div>

        {accepted && (
          <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-medium text-emerald-800">
            {t('diff.appliedBanner')}
          </div>
        )}
        {kept && (
          <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] font-medium text-slate-600">
            {t('diff.keptBanner')}
          </div>
        )}
        {record.verdict === 'conflict' && (
          <div className="mt-3 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-[11px] font-medium text-orange-800">
            {t('diff.conflictBanner')}
          </div>
        )}
        {record.verdict === 'error' && (
          <div className="mt-3 rounded-lg border border-slate-300 bg-slate-100 px-3 py-2 text-[11px] font-medium text-slate-700">
            {t('diff.errorBanner')}
          </div>
        )}
        {record.verdict === 'unmatched' && (
          <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] font-medium text-slate-600">
            {record.noteCode === 'insufficient_fields' ? t('diff.unmatchedInsufficient') : t('diff.unmatchedNoRecord')}
          </div>
        )}
      </div>

      <div className="cf-scroll min-h-0 flex-1 overflow-y-auto">
        {hasSuggestion && record.suggestedFields && (
          <div className="mx-4 mt-3 rounded-xl border border-sky-200 bg-sky-50/70 p-3">
            <div className="text-[11px] font-bold uppercase tracking-wide text-sky-800">{t('diff.suggestedTitle')}</div>
            <div className="mt-1.5 space-y-1">
              {(Object.keys(record.suggestedFields) as Array<keyof typeof record.suggestedFields>).map((key) => {
                const field = key as DiffField;
                return (
                  <div key={key} className="break-words text-[11px] leading-4 text-slate-700">
                    <span className="font-semibold text-sky-900">{fieldLabel(t, field)}:</span>{' '}
                    <span className="text-slate-500 line-through">{field === 'authors' ? formatAuthorList(entry.fields.authors) || '—' : userFieldValue(entry.fields, field) ?? '—'}</span>{' '}
                    <span className="text-slate-400">→</span>{' '}
                    <span className="font-medium text-slate-900">{suggestedText(field, record.suggestedFields![key as keyof typeof record.suggestedFields])}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="p-4">
          <div className="overflow-hidden rounded-xl border border-slate-200">
            <div className="grid grid-cols-[76px_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)] gap-x-2.5 bg-slate-50 px-3 py-2.5 text-[10.5px] font-bold uppercase tracking-wide text-slate-500">
              <div className="min-w-0">{t('diff.colField')}</div>
              <div className="min-w-0">{t('diff.colOriginal')}</div>
              {providerIds.map((pid) => (
                <ProviderHeader key={pid} providerId={pid} response={record.providerResults[pid]} top={topByProvider[pid]} />
              ))}
            </div>
            {DIFF_FIELDS.map((field) => {
              const diff = diffByField.get(field);
              const severity = diff?.severity ?? 'match';
              const userText = field === 'authors' ? formatAuthorList(entry.fields.authors) || '—' : userFieldValue(entry.fields, field) ?? '—';
              const reasonText = diff?.reasonCode ? diffReasonLabel(t, diff.reasonCode) : '';
              return (
                <div
                  key={field}
                  className={cn(
                    'grid grid-cols-[76px_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)] gap-x-2.5 border-t border-slate-100 px-3 py-2.5 text-[11px] leading-4',
                    severity === 'major' ? 'bg-rose-50/70' : severity === 'minor' ? 'bg-sky-50/50' : '',
                  )}
                >
                  <div className="min-w-0">
                    <div className="break-words font-semibold text-slate-700">{fieldLabel(t, field)}</div>
                    {diff && diff.severity !== 'match' && (
                      <div
                        className={cn(
                          'mt-0.5 inline-block whitespace-nowrap rounded px-1 py-0.5 text-[9px] font-bold uppercase',
                          severity === 'major' ? 'bg-rose-100 text-rose-700' : 'bg-sky-100 text-sky-700',
                        )}
                        title={reasonText}
                      >
                        {t('severity.' + severity)}
                      </div>
                    )}
                    {reasonText && diff && diff.severity !== 'match' && (
                      <div className="mt-0.5 break-words text-[9.5px] text-slate-400">{reasonText}</div>
                    )}
                  </div>
                  <div className="min-w-0 break-words text-slate-800">
                    {field === 'doi' && userText !== '—' ? (
                      <a
                        href={'https://doi.org/' + userText}
                        target="_blank"
                        rel="noreferrer"
                        className="break-all font-mono text-[10.5px] text-indigo-600 underline decoration-indigo-200 underline-offset-2 hover:text-indigo-800"
                      >
                        {userText}
                      </a>
                    ) : (
                      <span className={field === 'doi' ? 'break-all font-mono text-[10.5px]' : ''}>{userText}</span>
                    )}
                  </div>
                  {providerIds.map((pid) => (
                    <ProviderCell
                      key={pid}
                      response={record.providerResults[pid]}
                      top={topByProvider[pid]}
                      text={field === 'authors' ? formatAuthorList((topByProvider[pid]?.authors ?? [])) || '—' : workFieldValue(topByProvider[pid], field) ?? '—'}
                      field={field}
                      severity={severity}
                    />
                  ))}
                </div>
              );
            })}
          </div>

          <div className="mt-3 space-y-1">
            {providerIds.map((pid) => {
              const r = record.providerResults[pid];
              return (
                <div key={pid} className="flex items-center justify-between gap-2 text-[10.5px] text-slate-400">
                  <span className="min-w-0 truncate font-semibold text-slate-500">{pid}</span>
                  <span className="whitespace-nowrap">
                    {providerStatusLabel(t, r.status)} · {r.latencyMs} ms{r.fromCache ? ' · ' + t('diff.cached') : ''}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

function ProviderHeader({ providerId, response, top }: { providerId: string; response: ProviderResponse; top?: NormalizedWork }): JSX.Element {
  const { t } = useI18n();
  const href = top?.url || (top?.doi ? 'https://doi.org/' + top.doi : undefined);
  return (
    <div className="min-w-0 normal-case">
      <div className="flex items-center gap-1">
        <span className="truncate text-[10.5px] font-bold tracking-wide text-slate-600">{providerId}</span>
        {href && (
          <a href={href} target="_blank" rel="noreferrer" title={t('diff.openRecord', { provider: providerId })} className="shrink-0 text-indigo-500 hover:text-indigo-700">
            <IconExternal />
          </a>
        )}
      </div>
      <div
        className={cn(
          'mt-0.5 truncate text-[9.5px] font-medium',
          response.status === 'ok' ? 'text-emerald-600' : response.status === 'not_found' ? 'text-slate-400' : 'text-rose-600',
        )}
      >
        {response.status === 'ok' ? t('diff.found') : providerStatusLabel(t, response.status)}
      </div>
    </div>
  );
}

function ProviderCell({
  response,
  top,
  text,
  field,
  severity,
}: {
  response: ProviderResponse;
  top?: NormalizedWork;
  text: string;
  field: DiffField;
  severity: string;
}): JSX.Element {
  const { t } = useI18n();
  if (response.status !== 'ok' || !top) {
    return (
      <div className="min-w-0 break-words text-[10.5px] italic text-slate-400">
        {response.status === 'not_found' ? t('diff.noRecord') : providerStatusLabel(t, response.status)}
      </div>
    );
  }
  if (field === 'doi' && text !== '—') {
    return (
      <div className="min-w-0 break-all font-mono text-[10.5px] text-slate-700">
        <a href={'https://doi.org/' + text} target="_blank" rel="noreferrer" className="underline decoration-slate-200 underline-offset-2 hover:text-indigo-700">
          {text}
        </a>
      </div>
    );
  }
  return (
    <div className={cn('min-w-0 break-words', field === 'doi' ? 'font-mono text-[10.5px]' : '', severity === 'major' ? 'font-medium text-rose-800' : 'text-slate-700')}>
      {text}
    </div>
  );
}
