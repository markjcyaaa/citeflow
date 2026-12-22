import { useAppStore } from '../store/useAppStore';
import { useI18n } from '../i18n';
import DiffPane from './DiffPane';
import DocumentReader from './DocumentReader';
import EntryList from './EntryList';
import { Spinner } from './ui';

export default function Workbench(): JSX.Element {
  const busy = useAppStore((s) => s.busy);
  const busyMessage = useAppStore((s) => s.busyMessage);
  const recordCount = useAppStore((s) => Object.keys(s.records).length);
  const entryCount = useAppStore((s) => s.entries.length);
  const { t } = useI18n();

  const busyText = busyMessage ? t(busyMessage.key, busyMessage.params) : '';

  if (busy && recordCount === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 bg-slate-100 px-4 text-center">
        <Spinner className="h-7 w-7 text-indigo-600" />
        <div className="text-sm font-semibold text-slate-700">{busyText || t('workbench.verifying')}</div>
        <div className="text-xs text-slate-500">{t('workbench.verifyingSub')}</div>
      </div>
    );
  }

  const progress = entryCount > 0 ? Math.min(100, Math.round((recordCount / entryCount) * 100)) : 0;

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {busy && (
        <div className="absolute inset-x-0 top-0 z-20 h-0.5 overflow-hidden bg-indigo-100">
          <div className="h-full w-1/2 animate-pulse bg-indigo-600" />
        </div>
      )}
      <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-[290px_minmax(0,1fr)_440px] lg:overflow-hidden">
        <EntryList />
        <DocumentReader />
        <DiffPane />
      </div>
      <div className="hidden h-7 shrink-0 items-center justify-between gap-3 border-t border-slate-200 bg-white px-4 text-[11px] text-slate-500 lg:flex">
        <span className="min-w-0 truncate">
          {t('workbench.progress', { done: recordCount, total: entryCount })}
          {busy && busyText ? t('workbench.progressBusy', { busy: busyText }) : ''}
        </span>
        <span className="flex shrink-0 items-center gap-2 whitespace-nowrap">
          <span className="h-1.5 w-24 overflow-hidden rounded-full bg-slate-200">
            <span className="block h-full rounded-full bg-emerald-500 transition-all" style={{ width: progress + '%' }} />
          </span>
          {progress}%
        </span>
      </div>
    </div>
  );
}
