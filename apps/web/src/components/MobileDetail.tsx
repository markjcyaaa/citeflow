import { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { filterVisibleEntries, missingLinks } from '../lib/selection';
import { useI18n } from '../i18n';
import EntryInspector, { MissingLinkView } from './EntryInspector';
import DocumentReader from './DocumentReader';
import { cn, Spinner } from './ui';

export default function MobileDetail(): JSX.Element | null {
  const detailOpen = useAppStore((s) => s.detailOpen);
  const selectedKey = useAppStore((s) => s.selectedKey);
  const entries = useAppStore((s) => s.entries);
  const records = useAppStore((s) => s.records);
  const links = useAppStore((s) => s.links);
  const inText = useAppStore((s) => s.inText);
  const primaryFilter = useAppStore((s) => s.primaryFilter);
  const statusFilter = useAppStore((s) => s.statusFilter);
  const search = useAppStore((s) => s.search);
  const verifying = useAppStore((s) => s.verifying);
  const workingId = useAppStore((s) => s.workingId);
  const closeDetail = useAppStore((s) => s.closeDetail);
  const acceptSuggestion = useAppStore((s) => s.acceptSuggestion);
  const keepOriginal = useAppStore((s) => s.keepOriginal);
  const { t } = useI18n();
  const [tab, setTab] = useState<'compare' | 'context'>('compare');

  if (!detailOpen) return null;

  const visible = filterVisibleEntries({ entries, records, primaryFilter, statusFilter, search });
  const isLink = !!selectedKey && selectedKey.startsWith('link:');
  const bibId = selectedKey && selectedKey.startsWith('bib:') ? selectedKey.slice(4) : undefined;
  const linkId = isLink && selectedKey ? selectedKey.slice(5) : undefined;
  const entry = bibId ? entries.find((e) => e.id === bibId) : undefined;
  const record = bibId ? records[bibId] : undefined;
  const link = linkId ? links.find((l) => l.id === linkId) : undefined;
  const cite = link && link.inTextId ? inText.find((c) => c.id === link.inTextId) : undefined;

  let counter = '1 / 1';
  if (isLink) {
    const missing = missingLinks(links);
    const index = linkId ? missing.findIndex((l) => l.id === linkId) : -1;
    counter = (index >= 0 ? index + 1 : 1) + ' / ' + Math.max(1, missing.length);
  } else if (bibId) {
    const index = visible.findIndex((e) => e.id === bibId);
    const total = Math.max(1, visible.length);
    const position = index >= 0 ? index + 1 : 1;
    counter = t('mobile.counter', { index: position, total });
  }

  const working = !!bibId && workingId === bibId;

  return (
    <div className="fixed inset-x-0 bottom-0 top-14 z-20 flex min-h-0 flex-col bg-canvas lg:hidden">
      <div className="grid h-12 shrink-0 grid-cols-3 items-center border-b border-hairline bg-surface px-1">
        <button
          type="button"
          onClick={closeDetail}
          className="inline-flex h-11 items-center gap-1 justify-self-start rounded-lg px-2 text-sm font-medium text-ink transition hover:bg-canvas"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {t('mobile.back')}
        </button>
        <span className="justify-self-center font-mono text-xs font-medium tabular-nums text-ink-secondary">
          {counter}
        </span>
        <span />
      </div>

      <div className="flex shrink-0 border-b border-hairline bg-surface">
        <button
          type="button"
          onClick={() => setTab('compare')}
          className={cn(
            'inline-flex h-11 flex-1 items-center justify-center border-b-2 text-sm font-medium transition',
            tab === 'compare' ? 'border-brand text-brand' : 'border-transparent text-ink-secondary',
          )}
        >
          {t('mobile.compare')}
        </button>
        <button
          type="button"
          onClick={() => setTab('context')}
          className={cn(
            'inline-flex h-11 flex-1 items-center justify-center border-b-2 text-sm font-medium transition',
            tab === 'context' ? 'border-brand text-brand' : 'border-transparent text-ink-secondary',
          )}
        >
          {t('mobile.context')}
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {isLink ? (
          <MissingLinkView link={link} cite={cite} />
        ) : !entry ? (
          <div className="flex flex-1 items-center justify-center p-8 text-sm text-ink-muted">
            {t('diff.noRecord')}
          </div>
        ) : tab === 'compare' ? (
          record ? (
            <EntryInspector entry={entry} record={record} variant="mobile" />
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-sm text-ink-muted">
              {verifying && <Spinner className="text-brand" />}
              {t('diff.noRecord')}
            </div>
          )
        ) : (
          <DocumentReader compact />
        )}
      </div>

      {!isLink && entry && (
        <div
          className="flex shrink-0 gap-2 border-t border-hairline bg-surface px-3 py-2.5"
          style={{ paddingBottom: 'calc(0.625rem + env(safe-area-inset-bottom))' }}
        >
          <button
            type="button"
            disabled={!record || working || record.userAction === 'kept_original'}
            onClick={() => keepOriginal(entry.id)}
            className="inline-flex h-12 min-h-[44px] flex-1 items-center justify-center rounded-lg border border-hairline bg-surface text-sm font-semibold text-ink transition active:bg-canvas disabled:cursor-not-allowed disabled:opacity-40"
          >
            {t('diff.keepOriginal')}
          </button>
          <button
            type="button"
            disabled={
              !record ||
              !record.suggestedFields ||
              Object.keys(record.suggestedFields).length === 0 ||
              working ||
              record.userAction === 'accepted_suggestion'
            }
            onClick={() => acceptSuggestion(entry.id)}
            className="inline-flex h-12 min-h-[44px] flex-1 items-center justify-center rounded-lg bg-brand text-sm font-semibold text-white transition active:bg-brand/90 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {t('diff.acceptSuggestion')}
          </button>
        </div>
      )}
    </div>
  );
}
