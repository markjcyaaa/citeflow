import { useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  CircleCheck,
  ExternalLink,
  RotateCw,
  TriangleExclamationPoint,
} from 'lucide-react';
import { DIFF_FIELDS, rankCandidates, userFieldValue, workFieldValue } from '@citeflow/core';
import type {
  BibEntry,
  CitationLink,
  DiffField,
  FieldDiff,
  InTextCitation,
  NormalizedWork,
  ProviderResponse,
  VerificationRecord,
} from '@citeflow/core';
import { useAppStore } from '../store/useAppStore';
import { useI18n } from '../i18n';
import type { TranslateFn } from '../i18n/format';
import {
  diffReasonLabel,
  fieldLabel,
  linkNoteText,
  linkStatusLabel,
  providerStatusLabel,
  recordNoteText,
} from '../i18n/format';
import { cn, Spinner, VerdictBadge } from './ui';
import { providerDisplayName } from '../lib/providers';

function authorList(authors?: string[]): string | undefined {
  if (!authors || authors.length === 0) return undefined;
  return authors.join('; ');
}

function originalValue(entry: BibEntry, field: DiffField): string {
  if (field === 'authors') return authorList(entry.fields.authors) ?? '—';
  return userFieldValue(entry.fields, field) ?? '—';
}

function workValue(work: NormalizedWork | undefined, field: DiffField): string | undefined {
  if (!work) return undefined;
  if (field === 'authors') return authorList(work.authors);
  return workFieldValue(work, field);
}

function suggestedValue(record: VerificationRecord, field: DiffField): string | undefined {
  if (!record.suggestedFields) return undefined;
  const raw = (record.suggestedFields as Record<string, unknown>)[field];
  if (raw == null || raw === '') return undefined;
  if (Array.isArray(raw)) return raw.length > 0 ? raw.join('; ') : undefined;
  return String(raw);
}

function primaryFixLabel(t: TranslateFn, entry: BibEntry, record: VerificationRecord): string {
  const keys = record.suggestedFields ? Object.keys(record.suggestedFields) : [];
  if (keys.length === 1) {
    const field = keys[0] as DiffField;
    if (field === 'doi') return entry.fields.doi?.trim() ? t('diff.fixDoi') : t('diff.fixAddDoi');
    if (field === 'year') return t('diff.fixYear', { value: String(record.suggestedFields!.year ?? '') });
    if (field === 'title') return t('diff.fixTitle');
    if (field === 'authors') return t('diff.fixAuthors');
    if (field === 'venue') return t('diff.fixVenue');
  }
  return t('diff.acceptSuggestion');
}

export default function EntryInspector({
  entry,
  record,
  variant,
}: {
  entry: BibEntry;
  record: VerificationRecord;
  variant: 'desktop' | 'mobile';
}): JSX.Element {
  const workingId = useAppStore((s) => s.workingId);
  const acceptSuggestion = useAppStore((s) => s.acceptSuggestion);
  const keepOriginal = useAppStore((s) => s.keepOriginal);
  const requeryByTitle = useAppStore((s) => s.requeryByTitle);
  const retryEntry = useAppStore((s) => s.retryEntry);
  const { t } = useI18n();
  const [showAll, setShowAll] = useState(false);

  const providerMeta = useMemo(() => {
    const ids = Object.keys(record.providerResults).sort();
    return ids.map((pid) => {
      const response = record.providerResults[pid];
      const top = response.status === 'ok' ? rankCandidates(entry.fields, response.candidates)[0] : undefined;
      return { pid, response, top };
    });
  }, [entry.fields, record.providerResults]);

  const successful = useMemo(() => providerMeta.filter((p) => !!p.top), [providerMeta]);
  const providersAgree = useMemo(() => {
    if (successful.length === 0 || successful.length !== providerMeta.length) return false;
    return DIFF_FIELDS.every((field) => {
      const values = new Set(
        successful
          .map((p) => workValue(p.top, field))
          .filter((v): v is string => !!v && v.trim() !== ''),
      );
      return values.size <= 1;
    });
  }, [successful, providerMeta]);

  const mismatches = useMemo(() => record.diffs.filter((d) => d.severity !== 'match'), [record.diffs]);
  const diffByField = useMemo(() => {
    const map = new Map<DiffField, FieldDiff>();
    for (const d of record.diffs) map.set(d.field, d);
    return map;
  }, [record.diffs]);

  const hasSuggestion = !!record.suggestedFields && Object.keys(record.suggestedFields).length > 0;
  const accepted = record.userAction === 'accepted_suggestion';
  const kept = record.userAction === 'kept_original';
  const working = workingId === entry.id;
  const noteText = recordNoteText(t, record);
  const primaryLabel = primaryFixLabel(t, entry, record);

  const fieldSuggested = (field: DiffField): string | undefined => {
    const fromRecord = suggestedValue(record, field);
    if (fromRecord !== undefined) return fromRecord;
    if (providersAgree && successful.length > 0) return workValue(successful[0].top, field);
    return undefined;
  };

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col">
      <div className="shrink-0 border-b border-hairline bg-surface px-4 py-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-ink-secondary">{t('diff.fieldComparison')}</div>
            <div className="mt-1 line-clamp-2 break-words text-sm font-medium leading-5 text-ink">
              {entry.fields.title || entry.rawText}
            </div>
          </div>
          <VerdictBadge verdict={record.verdict} className="shrink-0" />
        </div>

        {noteText && <div className="mt-1.5 break-words text-[11px] leading-4 text-ink-muted">{noteText}</div>}

        {(accepted || kept) && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {accepted && (
              <span className="inline-flex items-center gap-1 rounded-full bg-verified-bg px-2 py-0.5 text-[11px] font-semibold text-verified">
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                {t('diff.applied')}
              </span>
            )}
            {kept && (
              <span className="inline-flex items-center gap-1 rounded-full bg-unmatched-bg px-2 py-0.5 text-[11px] font-semibold text-unmatched">
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                {t('diff.kept')}
              </span>
            )}
          </div>
        )}

        {variant === 'desktop' ? (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {hasSuggestion && (
              <button
                type="button"
                disabled={accepted || working}
                onClick={() => acceptSuggestion(entry.id)}
                className="inline-flex h-9 items-center whitespace-nowrap rounded-lg bg-brand px-3 text-xs font-semibold text-white transition hover:bg-brand/90 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {primaryLabel}
              </button>
            )}
            <button
              type="button"
              disabled={kept || working}
              onClick={() => keepOriginal(entry.id)}
              className="inline-flex h-9 items-center whitespace-nowrap rounded-lg border border-hairline bg-surface px-3 text-xs font-semibold text-ink-secondary transition hover:bg-canvas disabled:cursor-not-allowed disabled:opacity-40"
            >
              {t('diff.keepOriginal')}
            </button>
            <button
              type="button"
              disabled={working}
              onClick={() => void requeryByTitle(entry.id)}
              className="inline-flex h-9 items-center whitespace-nowrap rounded-lg border border-hairline bg-surface px-3 text-xs font-semibold text-ink-secondary transition hover:bg-canvas disabled:cursor-not-allowed disabled:opacity-40"
            >
              {t('diff.requeryByTitle')}
            </button>
            <button
              type="button"
              disabled={working}
              onClick={() => void retryEntry(entry.id)}
              className="inline-flex h-9 items-center gap-1 whitespace-nowrap rounded-lg border border-hairline bg-surface px-3 text-xs font-semibold text-ink-secondary transition hover:bg-canvas disabled:cursor-not-allowed disabled:opacity-40"
            >
              {working ? (
                <Spinner className="h-3.5 w-3.5" />
              ) : (
                <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {t('diff.retry')}
            </button>
          </div>
        ) : (
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              disabled={working}
              onClick={() => void requeryByTitle(entry.id)}
              className="inline-flex h-10 flex-1 items-center justify-center whitespace-nowrap rounded-lg border border-hairline bg-surface px-3 text-xs font-semibold text-ink-secondary transition hover:bg-canvas disabled:opacity-40"
            >
              {t('diff.requeryByTitle')}
            </button>
            <button
              type="button"
              disabled={working}
              onClick={() => void retryEntry(entry.id)}
              className="inline-flex h-10 flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-lg border border-hairline bg-surface px-3 text-xs font-semibold text-ink-secondary transition hover:bg-canvas disabled:opacity-40"
            >
              {working ? <Spinner className="h-3.5 w-3.5" /> : <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />}
              {t('diff.retry')}
            </button>
          </div>
        )}
      </div>

      <div className="cf-scroll min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
        {mismatches.length > 0 ? (
          <div
            className={cn(
              'rounded-xl border p-3',
              providersAgree ? 'border-minor/30 bg-minor-bg/60' : 'border-conflict/30 bg-conflict-bg/50',
            )}
          >
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
              <div
                className={cn(
                  'text-[11px] font-semibold uppercase tracking-wide',
                  providersAgree ? 'text-minor' : 'text-conflict',
                )}
              >
                {providersAgree ? t('diff.suggestedTitle') : t('diff.mismatchTitle')}
              </div>
              {providersAgree && successful.length > 0 && (
                <div className="min-w-0 break-words text-[10.5px] text-ink-secondary">
                  {t('diff.sources', {
                    sources: successful.map((p) => providerDisplayName(p.pid)).join(', '),
                  })}
                </div>
              )}
            </div>

            <div className="mt-2 space-y-2">
              {mismatches.map((diff) => {
                const reason = diff.reasonCode ? diffReasonLabel(t, diff.reasonCode) : '';
                const original = originalValue(entry, diff.field);
                const suggested = fieldSuggested(diff.field);
                const fieldIsDoi = diff.field === 'doi';
                return (
                  <div key={diff.field} className="rounded-lg border border-hairline bg-surface p-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-semibold text-ink">{fieldLabel(t, diff.field)}</span>
                      <span
                        className={cn(
                          'rounded px-1.5 py-0.5 text-[10px] font-semibold',
                          diff.severity === 'major'
                            ? 'bg-conflict-bg text-conflict'
                            : 'bg-minor-bg text-minor',
                        )}
                      >
                        {t('severity.' + diff.severity)}
                      </span>
                      {reason && <span className="text-[10.5px] text-ink-muted">{reason}</span>}
                    </div>
                    <div className="mt-1.5 space-y-1 text-xs">
                      <div className="flex min-w-0 items-start gap-1.5">
                        <span className="w-12 shrink-0 text-[10.5px] text-ink-muted">{t('diff.original')}</span>
                        <span
                          className={cn(
                            'min-w-0 break-words text-ink-secondary',
                            original !== '—' && 'line-through decoration-ink-muted/50',
                            fieldIsDoi && 'break-all font-mono text-[11px]',
                          )}
                        >
                          {original}
                        </span>
                      </div>
                      {providersAgree ? (
                        <div className="flex min-w-0 items-start gap-1.5">
                          <span className="w-12 shrink-0 text-[10.5px] text-ink-muted">
                            {t('diff.suggestedValue')}
                          </span>
                          <span
                            className={cn(
                              'min-w-0 break-words font-medium text-ink',
                              fieldIsDoi && 'break-all font-mono text-[11px]',
                            )}
                          >
                            {suggested ?? '—'}
                          </span>
                        </div>
                      ) : (
                        providerMeta.map(({ pid, response, top }) => (
                          <div key={pid} className="flex min-w-0 items-start gap-1.5">
                            <span className="w-12 shrink-0 truncate text-[10.5px] text-ink-muted">
                              {providerDisplayName(pid)}
                            </span>
                            <span
                              className={cn(
                                'min-w-0 break-words text-ink',
                                fieldIsDoi && 'break-all font-mono text-[11px]',
                              )}
                            >
                              {top ? workValue(top, diff.field) ?? '—' : providerStatusLabel(t, response.status)}
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : record.verdict === 'verified' ? (
          <div className="flex items-center gap-2 rounded-xl border border-verified/30 bg-verified-bg px-3 py-2.5 text-xs font-medium text-verified">
            <CircleCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
            {t('diff.allMatch')}
          </div>
        ) : (
          <div className="flex items-start gap-2 rounded-xl border border-error/20 bg-error-bg px-3 py-2.5 text-xs font-medium text-error">
            <TriangleExclamationPoint className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words">
              {record.verdict === 'unmatched'
                ? record.noteCode === 'insufficient_fields'
                  ? t('diff.unmatchedInsufficient')
                  : t('diff.unmatchedNoRecord')
                : record.verdict === 'conflict'
                  ? t('diff.conflictShort')
                  : t('diff.errorShort')}
            </span>
          </div>
        )}

        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          aria-expanded={showAll}
          className="inline-flex h-11 items-center gap-1.5 rounded-lg px-1 text-xs font-medium text-brand transition hover:bg-brand-tint lg:h-9"
        >
          {showAll ? (
            <ChevronUp className="h-4 w-4" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
          )}
          {showAll ? t('diff.hideAllFields') : t('diff.viewAllFields')}
        </button>

        {showAll && (
          <div className="space-y-2.5 rounded-xl border border-hairline bg-surface p-3">
            {DIFF_FIELDS.map((field) => {
              const diff = diffByField.get(field);
              const severity = diff?.severity ?? 'match';
              const original = originalValue(entry, field);
              return (
                <div key={field} className="min-w-0 border-b border-hairline pb-2.5 last:border-b-0 last:pb-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-semibold text-ink">{fieldLabel(t, field)}</span>
                    {severity !== 'match' && (
                      <span
                        className={cn(
                          'rounded px-1.5 py-0.5 text-[10px] font-semibold',
                          severity === 'major' ? 'bg-conflict-bg text-conflict' : 'bg-minor-bg text-minor',
                        )}
                      >
                        {t('severity.' + severity)}
                      </span>
                    )}
                  </div>
                  <div className="mt-1 space-y-1 text-[11px]">
                    <div className="flex min-w-0 items-start gap-1.5">
                      <span className="w-12 shrink-0 text-ink-muted">{t('diff.original')}</span>
                      <span
                        className={cn(
                          'min-w-0 break-words text-ink-secondary',
                          field === 'doi' && 'break-all font-mono',
                        )}
                      >
                        {original}
                      </span>
                    </div>
                    {providerMeta.map(({ pid, response, top }) => (
                      <div key={pid} className="flex min-w-0 items-start gap-1.5">
                        <span className="w-12 shrink-0 truncate text-ink-muted">{providerDisplayName(pid)}</span>
                        <span className={cn('min-w-0 break-words text-ink', field === 'doi' && 'break-all font-mono')}>
                          {top ? workValue(top, field) ?? '—' : providerStatusLabel(t, response.status)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}

            <div className="space-y-1.5 border-t border-hairline pt-2.5">
              {providerMeta.map(({ pid, response, top }) => {
                const href = top?.url || (top?.doi ? 'https://doi.org/' + top.doi : undefined);
                return (
                  <div key={pid} className="flex min-w-0 items-center justify-between gap-2 text-[11px] text-ink-muted">
                    <span className="min-w-0 truncate font-medium text-ink-secondary">{providerDisplayName(pid)}</span>
                    <span className="flex shrink-0 items-center gap-2 whitespace-nowrap font-mono tabular-nums">
                      <span>
                        {t('diff.providerMeta', {
                          status: providerStatusLabel(t, response.status),
                          latency: response.latencyMs,
                        })}
                      </span>
                      {response.fromCache && <span>{t('diff.cached')}</span>}
                      {href && (
                        <a
                          href={href}
                          target="_blank"
                          rel="noreferrer"
                          aria-label={t('diff.openRecord', { provider: providerDisplayName(pid) })}
                          className="text-brand hover:text-brand/80"
                        >
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        </a>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function MissingLinkView({
  link,
  cite,
}: {
  link?: CitationLink;
  cite?: InTextCitation;
}): JSX.Element {
  const { t } = useI18n();
  const detail = link ? linkNoteText(t, link) : '';
  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col">
      <div className="shrink-0 border-b border-hairline bg-surface px-4 py-3">
        <div className="text-xs font-semibold text-ink-secondary">{t('diff.auditTitle')}</div>
      </div>
      <div className="cf-scroll min-h-0 flex-1 overflow-y-auto p-4">
        <div className="rounded-xl border border-error/20 bg-error-bg p-4">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-surface px-2 py-0.5 text-[11px] font-semibold text-error ring-1 ring-inset ring-error/20">
            <TriangleExclamationPoint className="h-3.5 w-3.5" aria-hidden="true" />
            {link ? linkStatusLabel(t, link.status) : t('diff.missing')}
          </span>
          <div className="mt-3 break-words rounded-lg bg-surface px-3 py-2 font-mono text-sm font-semibold text-ink ring-1 ring-error/15">
            {cite ? cite.rawText : t('diff.citationMissing')}
          </div>
          {detail && <div className="mt-2 break-words text-xs leading-5 text-error/80">{detail}</div>}
        </div>
      </div>
    </div>
  );
}
