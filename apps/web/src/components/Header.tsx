import { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Copy,
  Download,
  Ellipsis,
  Plus,
  TriangleExclamationPoint,
  WifiOff,
  X,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import { useI18n } from '../i18n';
import { buildCorrectedReferenceText } from '../lib/references';
import { cn, LogoMark } from './ui';

function LangToggle(): JSX.Element {
  const { lang, toggleLang, t } = useI18n();
  return (
    <button
      type="button"
      onClick={toggleLang}
      title={t('header.switchLang')}
      aria-label={t('header.switchLang')}
      className="inline-flex h-11 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-1.5 text-xs font-semibold text-ink-muted transition hover:bg-canvas lg:h-9 lg:px-2"
    >
      <span className={cn(lang === 'zh-CN' && 'text-brand')}>中文</span>
      <span className="text-hairline">/</span>
      <span className={cn(lang === 'en-US' && 'text-brand')}>EN</span>
    </button>
  );
}

function fallbackCopy(text: string): boolean {
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.top = '-1000px';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  document.body.removeChild(area);
  return ok;
}

export default function Header(): JSX.Element {
  const stage = useAppStore((s) => s.stage);
  const busy = useAppStore((s) => s.busy);
  const exampleMode = useAppStore((s) => s.exampleMode);
  const doc = useAppStore((s) => s.document);
  const entries = useAppStore((s) => s.entries);
  const records = useAppStore((s) => s.records);
  const health = useAppStore((s) => s.health);
  const healthError = useAppStore((s) => s.healthError);
  const openExamples = useAppStore((s) => s.openExamples);
  const backToImport = useAppStore((s) => s.backToImport);
  const runVerification = useAppStore((s) => s.runVerification);
  const exportReport = useAppStore((s) => s.exportReport);
  const resetAll = useAppStore((s) => s.resetAll);
  const exitExample = useAppStore((s) => s.exitExample);
  const openMonitor = useAppStore((s) => s.openMonitor);
  const { t, lang } = useI18n();
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuShift, setMenuShift] = useState(0);
  const [copyState, setCopyState] = useState<'copied' | 'failed' | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const copyTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== undefined) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: MouseEvent): void => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    const onResize = (): void => setMenuOpen(false);
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
    };
  }, [menuOpen]);

  const toggleMenu = (): void => {
    if (menuOpen) {
      setMenuOpen(false);
      return;
    }
    const rect = menuRef.current?.getBoundingClientRect();
    let shift = 0;
    if (rect) {
      const width = Math.min(256, window.innerWidth - 16);
      const left = rect.right - width;
      if (left < 8) shift = Math.ceil(8 - left);
    }
    setMenuShift(shift);
    setMenuOpen(true);
  };

  const copyCorrectedList = async (): Promise<void> => {
    setMenuOpen(false);
    const text = buildCorrectedReferenceText(entries, records);
    if (!text.trim()) return;
    let copied = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch {
      copied = false;
    }
    if (!copied) copied = fallbackCopy(text);
    if (copyTimerRef.current !== undefined) window.clearTimeout(copyTimerRef.current);
    setCopyState(copied ? 'copied' : 'failed');
    copyTimerRef.current = window.setTimeout(() => {
      setCopyState(null);
      copyTimerRef.current = undefined;
    }, 2000);
  };

  const hasRecords = Object.keys(records).length > 0;
  const tooMany = entries.length > 30;
  const offline = !!healthError;
  const degraded = !offline && Object.values(health).some((h) => !h.ok);

  return (
    <>
      <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-1.5 border-b border-hairline bg-surface/95 px-2 backdrop-blur sm:gap-2 sm:px-5">
        <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
          <LogoMark />
          <span
            className={cn(
              exampleMode ? 'hidden min-[440px]:inline' : 'hidden min-[390px]:inline',
              'shrink-0 text-[15px] font-bold tracking-tight text-ink',
            )}
          >
            CiteFlow
          </span>
          {stage !== 'import' && doc && (
            <>
              <span className="hidden shrink-0 text-ink-muted sm:inline">/</span>
              <span className="hidden min-w-0 truncate text-sm text-ink-secondary sm:inline">{doc.sourceName}</span>
            </>
          )}
          {exampleMode && (
            <span className="hidden min-[375px]:inline-block max-w-[76px] shrink-0 truncate rounded-full bg-brand-tint px-2 py-0.5 text-[11px] font-semibold text-brand">
              {t('header.exampleBadge')}
            </span>
          )}
          {offline && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-error-bg px-2 py-0.5 text-[11px] font-semibold text-error">
              <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">{t('header.offline')}</span>
            </span>
          )}
          {degraded && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-conflict-bg px-2 py-0.5 text-[11px] font-semibold text-conflict">
              <TriangleExclamationPoint className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">{t('header.degraded')}</span>
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1 sm:gap-2">
          {stage === 'import' && (
            <button
              type="button"
              onClick={openExamples}
              className="inline-flex h-11 items-center rounded-lg border border-hairline bg-surface px-3 text-sm font-medium text-ink-secondary transition hover:bg-canvas lg:h-9"
            >
              {t('header.examples')}
            </button>
          )}

          {stage === 'preview' && (
            <>
              <button
                type="button"
                onClick={backToImport}
                className="inline-flex h-11 items-center rounded-lg px-2.5 text-sm font-medium text-ink-secondary transition hover:bg-canvas lg:h-9"
              >
                {t('header.back')}
              </button>
              <button
                type="button"
                disabled={busy || entries.length === 0 || tooMany}
                onClick={() => void runVerification()}
                className="inline-flex h-11 items-center whitespace-nowrap rounded-lg bg-brand px-2.5 text-sm font-semibold text-white transition hover:bg-brand/90 disabled:cursor-not-allowed disabled:opacity-40 lg:h-9 lg:px-3"
              >
                {t('header.verify')}
              </button>
            </>
          )}

          {stage === 'workbench' && (
            <>
              <button
                type="button"
                disabled={!hasRecords}
                onClick={() => exportReport('csv', lang)}
                className="inline-flex h-11 items-center gap-1.5 whitespace-nowrap rounded-lg bg-brand px-2.5 text-sm font-semibold text-white transition hover:bg-brand/90 disabled:cursor-not-allowed disabled:opacity-40 lg:h-9 lg:px-3"
              >
                <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                {t('header.exportCsv')}
              </button>
              <button
              type="button"
              onClick={resetAll}
              aria-label={t('header.newCheck')}
              title={t('header.newCheck')}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-hairline bg-surface text-sm font-medium text-ink-secondary transition hover:bg-canvas sm:w-auto sm:justify-start sm:gap-1 sm:px-3 lg:h-9"
            >
              <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="hidden sm:inline">{t('header.newCheck')}</span>
            </button>
            <div className="relative" ref={menuRef}>
                <button
                  type="button"
                  onClick={toggleMenu}
                  aria-label={t('header.more')}
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-ink-secondary transition hover:bg-canvas lg:h-9 lg:w-9"
                >
                  <Ellipsis className="h-5 w-5" aria-hidden="true" />
                </button>
                {menuOpen && (
                  <div
                    role="menu"
                    style={menuShift ? { right: -menuShift } : undefined}
                    className="absolute right-0 top-[calc(100%+4px)] z-40 w-64 max-w-[calc(100vw-1rem)] overflow-hidden rounded-xl border border-hairline bg-surface py-1 shadow-lg"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      disabled={!hasRecords}
                      onClick={() => {
                        setMenuOpen(false);
                        exportReport('json', lang);
                      }}
                      className="flex min-h-[44px] w-full items-center gap-2 px-3 text-left text-sm text-ink transition hover:bg-canvas disabled:cursor-not-allowed disabled:opacity-40 lg:min-h-[38px]"
                    >
                      <Download className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
                      {t('header.exportJson')}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      disabled={entries.length === 0}
                      onClick={() => void copyCorrectedList()}
                      className="flex min-h-[44px] w-full items-center gap-2 px-3 text-left text-sm text-ink transition hover:bg-canvas disabled:cursor-not-allowed disabled:opacity-40 lg:min-h-[38px]"
                    >
                      <Copy className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
                      {t('header.copyCorrected')}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        openMonitor(true);
                      }}
                      className="flex min-h-[44px] w-full items-center gap-2 px-3 text-left text-sm text-ink transition hover:bg-canvas lg:min-h-[38px]"
                    >
                      <Activity className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
                      {t('header.serviceStatus')}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      disabled={!exampleMode}
                      onClick={() => {
                        setMenuOpen(false);
                        exitExample();
                      }}
                      className="flex min-h-[44px] w-full items-center gap-2 px-3 text-left text-sm text-ink transition hover:bg-canvas disabled:cursor-not-allowed disabled:opacity-40 lg:min-h-[38px]"
                    >
                      <X className="h-4 w-4 shrink-0 text-ink-muted" aria-hidden="true" />
                      {t('header.exitExample')}
                    </button>
                  </div>
                )}
              </div>
            </>
          )}

          <LangToggle />
        </div>
      </header>
      {copyState && (
        <div className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex justify-center px-4 lg:bottom-4">
          <div
            role="status"
            aria-live="polite"
            className="whitespace-nowrap rounded-full bg-ink px-4 py-2 text-sm text-white shadow-xl"
          >
            {t(copyState === 'copied' ? 'header.copiedReferences' : 'header.copyFailed')}
          </div>
        </div>
      )}
    </>
  );
}
