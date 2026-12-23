import { useEffect } from 'react';
import { CircleCheck, Sparkles, WifiOff, X } from 'lucide-react';
import { DEMO_FIXTURES, useAppStore } from '../store/useAppStore';
import { useI18n } from '../i18n';
import { demoName } from '../i18n/format';
import { cn } from './ui';

const DEMO_ICON: Record<string, { Icon: typeof CircleCheck; cls: string }> = {
  normal: { Icon: CircleCheck, cls: 'bg-verified-bg text-verified' },
  conflict: { Icon: Sparkles, cls: 'bg-conflict-bg text-conflict' },
  outage: { Icon: WifiOff, cls: 'bg-error-bg text-error' },
};

export default function ExamplesModal(): JSX.Element | null {
  const open = useAppStore((s) => s.examplesOpen);
  const closeExamples = useAppStore((s) => s.closeExamples);
  const loadDemo = useAppStore((s) => s.loadDemo);
  const { t } = useI18n();

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') closeExamples();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, closeExamples]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/30 p-4"
      onClick={closeExamples}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('examples.title')}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl border border-hairline bg-surface p-4 shadow-xl"
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-ink">{t('examples.title')}</h2>
          <button
            type="button"
            onClick={closeExamples}
            aria-label={t('examples.close')}
            className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-ink-muted transition hover:bg-canvas hover:text-ink lg:h-9 lg:w-9"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
        <div className="space-y-2">
          {DEMO_FIXTURES.map((demo) => {
            const meta = DEMO_ICON[demo.id] ?? DEMO_ICON.normal;
            const Icon = meta.Icon;
            return (
              <button
                key={demo.id}
                type="button"
                onClick={() => void loadDemo(demo.id)}
                className="flex min-h-[56px] w-full items-center gap-3 rounded-xl border border-hairline bg-surface px-3 py-2 text-left transition hover:border-brand/40 hover:bg-brand-tint"
              >
                <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', meta.cls)}>
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink">
                  {demoName(t, demo.id)}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
