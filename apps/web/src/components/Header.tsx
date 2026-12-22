import { useAppStore } from '../store/useAppStore';
import { useI18n } from '../i18n';
import { cn, IconDownload, IconMonitor, LogoMark } from './ui';

export default function Header(): JSX.Element {
  const s = useAppStore();
  const { t, lang, toggleLang } = useI18n();
  const hasRecords = Object.keys(s.records).length > 0;
  const isStatic = s.mode === 'static_replay';
  return (
    <header className="flex h-16 shrink-0 items-center gap-3 border-b border-slate-200 bg-white px-4 sm:px-6">
      <div className="flex min-w-0 items-center gap-3">
        <LogoMark className="shrink-0" />
        <div className="min-w-0">
          <div className="text-[15px] font-bold leading-5 tracking-tight text-slate-900">CiteFlow</div>
          <div className="hidden truncate text-[11px] leading-4 text-slate-500 sm:block">{t('header.subtitle')}</div>
        </div>
      </div>

      <span
        className={cn(
          'ml-1 inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ring-inset',
          isStatic ? 'bg-violet-50 text-violet-700 ring-violet-600/20' : 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
        )}
        title={isStatic ? t('header.modeStaticTitle') : t('header.modeLocalTitle')}
      >
        <span className={cn('h-1.5 w-1.5 rounded-full', isStatic ? 'bg-violet-500' : 'bg-emerald-500')} />
        {isStatic ? t('header.modeStatic') : t('header.modeLocal')}
      </span>

      <div className="flex-1" />

      <div className="flex shrink-0 items-center gap-2">
        {s.stage === 'workbench' && (
          <>
            <button
              type="button"
              onClick={() => s.exportReport('json', lang)}
              disabled={!hasRecords}
              className="hidden items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 sm:inline-flex"
            >
              {t('header.exportJson')}
            </button>
            <button
              type="button"
              onClick={() => s.exportReport('csv', lang)}
              disabled={!hasRecords}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <IconDownload className="shrink-0" />
              {t('header.exportCsv')}
            </button>
          </>
        )}
        <button
          type="button"
          onClick={() => s.openMonitor(!s.monitorOpen)}
          className={cn(
            'inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition',
            s.monitorOpen
              ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
          )}
        >
          <IconMonitor className="shrink-0" />
          <span className="hidden sm:inline">{t('header.monitor')}</span>
        </button>
        {s.stage !== 'import' && (
          <button
            type="button"
            onClick={() => s.resetAll()}
            className="inline-flex items-center whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
          >
            {t('header.newImport')}
          </button>
        )}
        <button
          type="button"
          onClick={toggleLang}
          title={t('header.switchLang')}
          aria-label={t('header.switchLang')}
          className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-indigo-200 bg-indigo-50/60 px-2.5 py-1.5 text-[11px] font-bold leading-4 text-slate-500 transition hover:border-indigo-300 hover:bg-indigo-50"
        >
          <span className={cn(lang === 'zh-CN' ? 'text-indigo-700' : 'text-slate-400')}>中文</span>
          <span className="text-slate-300">/</span>
          <span className={cn(lang === 'en-US' ? 'text-indigo-700' : 'text-slate-400')}>EN</span>
        </button>
      </div>
    </header>
  );
}
