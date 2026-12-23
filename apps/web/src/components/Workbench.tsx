import { useEffect } from 'react';
import { X } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { useI18n } from '../i18n';
import DiffPane from './DiffPane';
import DocumentReader from './DocumentReader';
import EntryList from './EntryList';
import MobileDetail from './MobileDetail';
import { cn } from './ui';

export default function Workbench(): JSX.Element {
  const document = useAppStore((s) => s.document);
  const verifying = useAppStore((s) => s.verifying);
  const verifyProgress = useAppStore((s) => s.verifyProgress);
  const cancelVerification = useAppStore((s) => s.cancelVerification);
  const refreshHealth = useAppStore((s) => s.refreshHealth);
  const { t } = useI18n();

  useEffect(() => {
    void refreshHealth();
  }, [refreshHealth]);

  const showReader =
    !!document &&
    document.inputMode !== 'bib_only' &&
    document.inputMode !== 'single_query' &&
    document.segments.some(
      (seg) => seg.zone === 'body' || seg.zone === 'front_matter' || seg.zone === 'appendix',
    );

  const progress =
    verifyProgress.total > 0
      ? Math.min(100, Math.round((verifyProgress.completed / verifyProgress.total) * 100))
      : 0;

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden lg:h-[calc(100vh-56px)] lg:flex-none lg:overflow-hidden">
      {verifying && (
        <div className="relative shrink-0 border-b border-hairline bg-surface">
          <div className="absolute inset-x-0 top-0 h-0.5 bg-brand-tint">
            <div className="h-full bg-brand transition-all" style={{ width: progress + '%' }} />
          </div>
          <div className="flex items-center justify-between gap-3 px-3 py-1.5 lg:px-4">
            <span className="min-w-0 truncate font-mono text-xs font-medium tabular-nums text-ink-secondary">
              {t('workbench.verifying', {
                completed: verifyProgress.completed,
                total: verifyProgress.total,
              })}
            </span>
            <button
              type="button"
              onClick={cancelVerification}
              className="inline-flex h-9 shrink-0 items-center gap-1 rounded-md px-2 text-xs font-medium text-ink-secondary transition hover:bg-canvas"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              {t('common.cancel')}
            </button>
          </div>
        </div>
      )}

      <div
        className={cn(
          'hidden min-h-0 flex-1 lg:grid',
          showReader ? 'lg:grid-cols-[22%_36%_42%]' : 'lg:grid-cols-[32%_68%]',
        )}
      >
        <div className="flex min-h-0 min-w-0 flex-col overflow-hidden border-r border-hairline bg-surface">
          <EntryList variant="desktop" />
        </div>
        {showReader && (
          <div className="flex min-h-0 min-w-0 flex-col overflow-hidden border-r border-hairline bg-surface">
            <DocumentReader />
          </div>
        )}
        <div className="flex min-h-0 min-w-0 flex-col overflow-hidden bg-surface">
          <DiffPane />
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col bg-surface lg:hidden">
        <EntryList variant="mobile" />
      </div>

      <MobileDetail />
    </div>
  );
}
