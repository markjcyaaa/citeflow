import { useEffect } from 'react';
import { X } from 'lucide-react';
import { useAppStore } from './store/useAppStore';
import { useI18n } from './i18n';
import Header from './components/Header';
import ImportView from './components/ImportView';
import MonitorDrawer from './components/MonitorDrawer';
import Workbench from './components/Workbench';
import ExamplesModal from './components/ExamplesModal';
import ActionToast from './components/ActionToast';

export default function App(): JSX.Element {
  const stage = useAppStore((s) => s.stage);
  const error = useAppStore((s) => s.error);
  const toast = useAppStore((s) => s.toast);
  const setError = useAppStore((s) => s.setError);
  const refreshHealth = useAppStore((s) => s.refreshHealth);
  const { t } = useI18n();

  useEffect(() => {
    void refreshHealth();
  }, [refreshHealth]);

  useEffect(() => {
    const onPopState = (): void => {
      const state = useAppStore.getState();
      if (state.detailOpen) state.closeDetailFromPop();
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (!error) return;
    const timer = window.setTimeout(() => setError(undefined), 9000);
    return () => window.clearTimeout(timer);
  }, [error, setError]);

  return (
    <div className="flex h-full min-h-0 flex-col overflow-x-hidden">
      <Header />
      <div className="flex min-h-0 flex-1 flex-col">
        {stage === 'workbench' ? <Workbench /> : <ImportView />}
      </div>
      <MonitorDrawer />
      <ExamplesModal />
      <ActionToast />
      {error && (
        <div
          className={
            'pointer-events-none fixed inset-x-0 z-50 flex justify-center px-4 ' +
            (toast ? 'bottom-20' : 'bottom-5')
          }
        >
          <div className="pointer-events-auto flex max-w-xl items-start gap-3 rounded-xl border border-error/20 bg-surface px-4 py-3 text-sm text-error shadow-xl">
            <span className="min-w-0 flex-1 break-words leading-5">{t(error.key, error.params)}</span>
            <button
              type="button"
              onClick={() => setError(undefined)}
              aria-label={t('app.dismissError')}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-error/70 transition hover:bg-error-bg"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
