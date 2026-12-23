import { useEffect } from 'react';
import { Undo2 } from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { useI18n } from '../i18n';

export default function ActionToast(): JSX.Element | null {
  const toast = useAppStore((s) => s.toast);
  const undo = useAppStore((s) => s.undo);
  const dismissToast = useAppStore((s) => s.dismissToast);
  const { t } = useI18n();

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => dismissToast(), 5000);
    return () => window.clearTimeout(timer);
  }, [toast, dismissToast]);

  if (!toast) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-20 z-40 flex justify-center px-4 lg:bottom-4">
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-auto flex items-center gap-3 rounded-full bg-ink px-4 py-2 text-sm text-white shadow-xl"
      >
        <span className="whitespace-nowrap">{t(toast.kind === 'accepted' ? 'toast.accepted' : 'toast.kept')}</span>
        <button
          type="button"
          onClick={undo}
          className="inline-flex min-h-[36px] items-center gap-1 rounded-full bg-white/15 px-3 text-sm font-semibold text-white transition hover:bg-white/25"
        >
          <Undo2 className="h-4 w-4" aria-hidden="true" />
          {t('common.undo')}
        </button>
      </div>
    </div>
  );
}
