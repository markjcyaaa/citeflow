import { useEffect } from 'react';
import { useAppStore } from './store/useAppStore';
import { useI18n } from './i18n';
import Header from './components/Header';
import ImportView from './components/ImportView';
import MonitorDrawer from './components/MonitorDrawer';
import Workbench from './components/Workbench';
import { IconClose } from './components/ui';

export default function App(): JSX.Element {
  const stage = useAppStore((s) => s.stage);
  const error = useAppStore((s) => s.error);
  const setError = useAppStore((s) => s.setError);
  const { t } = useI18n();

  useEffect(() => {
    if (!error) return;
    const timer = window.setTimeout(() => setError(undefined), 9000);
    return () => window.clearTimeout(timer);
  }, [error, setError]);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <Header />
      <div className="flex min-h-0 flex-1 flex-col">
        {stage === 'workbench' ? <Workbench /> : <ImportView />}
      </div>
      <MonitorDrawer />
      {error && (
        <div className="pointer-events-none fixed inset-x-0 bottom-5 z-50 flex justify-center px-4">
          <div className="pointer-events-auto flex max-w-xl items-start gap-3 rounded-xl border border-rose-200 bg-white px-4 py-3 text-sm text-rose-800 shadow-xl">
            <span className="min-w-0 flex-1 break-words leading-5">{t(error.key, error.params)}</span>
            <button
              type="button"
              onClick={() => setError(undefined)}
              className="shrink-0 rounded-md p-1 text-rose-500 hover:bg-rose-50"
              aria-label={t('app.dismissError')}
            >
              <IconClose />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
