import { RotateCw } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { useI18n } from '../i18n';
import EntryInspector, { MissingLinkView } from './EntryInspector';
import { Spinner } from './ui';

export default function DiffPane(): JSX.Element {
  const selectedKey = useAppStore((s) => s.selectedKey);
  const links = useAppStore((s) => s.links);
  const inText = useAppStore((s) => s.inText);
  const entries = useAppStore((s) => s.entries);
  const records = useAppStore((s) => s.records);
  const verifying = useAppStore((s) => s.verifying);
  const workingId = useAppStore((s) => s.workingId);
  const retryEntry = useAppStore((s) => s.retryEntry);
  const requeryByTitle = useAppStore((s) => s.requeryByTitle);
  const { t } = useI18n();

  if (!selectedKey) {
    return (
      <div className="flex h-full items-center justify-center p-8 text-center text-sm text-ink-muted">
        {t('diff.selectPrompt')}
      </div>
    );
  }

  if (selectedKey.startsWith('link:')) {
    const linkId = selectedKey.slice(5);
    const link = links.find((l) => l.id === linkId);
    const cite = link && link.inTextId ? inText.find((c) => c.id === link.inTextId) : undefined;
    return <MissingLinkView link={link} cite={cite} />;
  }

  const bibId = selectedKey.startsWith('bib:') ? selectedKey.slice(4) : selectedKey;
  const entry = entries.find((e) => e.id === bibId);
  const record = records[bibId];
  if (!entry) {
    return <div className="p-8 text-center text-sm text-ink-muted">{t('diff.noRecord')}</div>;
  }
  if (!record) {
    const working = workingId === bibId;
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center text-sm text-ink-muted">
        {verifying ? (
          <>
            <Spinner className="text-brand" />
            {t('diff.noRecord')}
          </>
        ) : (
          <>
            <div>{t('diff.noRecord')}</div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                disabled={working}
                onClick={() => void requeryByTitle(bibId)}
                className="inline-flex h-9 items-center whitespace-nowrap rounded-lg border border-hairline bg-surface px-3 text-xs font-semibold text-ink-secondary transition hover:bg-canvas disabled:opacity-40"
              >
                {t('diff.requeryByTitle')}
              </button>
              <button
                type="button"
                disabled={working}
                onClick={() => void retryEntry(bibId)}
                className="inline-flex h-9 items-center gap-1 whitespace-nowrap rounded-lg bg-brand px-3 text-xs font-semibold text-white transition hover:bg-brand/90 disabled:opacity-40"
              >
                {working ? <Spinner className="h-3.5 w-3.5" /> : <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />}
                {t('diff.retry')}
              </button>
            </div>
          </>
        )}
      </div>
    );
  }
  return <EntryInspector entry={entry} record={record} variant="desktop" />;
}
