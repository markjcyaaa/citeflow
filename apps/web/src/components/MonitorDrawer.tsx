import { useEffect } from 'react';
import type { FaultType, ProviderHealthSnapshot } from '@citeflow/core';
import { useAppStore } from '../store/useAppStore';
import { useI18n } from '../i18n';
import { healthErrorText } from '../i18n/format';
import { cn, IconClose, IconRefresh, Spinner } from './ui';

const FAULTS: FaultType[] = ['none', 'timeout', 'rate_limit_429', 'server_500', 'schema_drift'];

const CIRCUIT_BADGE: Record<string, string> = {
  closed: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  half_open: 'bg-amber-50 text-amber-700 ring-amber-600/20',
  open: 'bg-rose-50 text-rose-700 ring-rose-600/20',
};

function providerLabel(id: string): string {
  if (id === 'crossref') return 'Crossref';
  if (id === 'openalex') return 'OpenAlex';
  if (id === 'mock') return 'Mock';
  return id;
}

function HealthCard({ snapshot }: { snapshot: ProviderHealthSnapshot }): JSX.Element {
  const setFault = useAppStore((s) => s.setFault);
  const { t } = useI18n();
  const badge = CIRCUIT_BADGE[snapshot.circuitState] ?? CIRCUIT_BADGE.closed;
  const stats = snapshot.stats;
  const activeFault: FaultType = snapshot.simulatedFault ?? 'none';
  const healthError = healthErrorText(t, snapshot);
  return (
    <div className={cn('min-w-0 rounded-xl border bg-white p-3 shadow-sm', snapshot.ok ? 'border-slate-200' : 'border-rose-200')}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className={cn('h-2.5 w-2.5 shrink-0 rounded-full', snapshot.ok ? 'bg-emerald-500' : 'bg-rose-500')} />
          <span className="truncate text-sm font-bold text-slate-900">{providerLabel(snapshot.providerId)}</span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <span className={cn('whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ring-inset', badge)}>
            {t('circuit.' + snapshot.circuitState)}
          </span>
          <span className="whitespace-nowrap text-[11px] text-slate-500">{snapshot.ok ? snapshot.latencyMs + ' ms' : t('monitor.offline')}</span>
        </div>
      </div>

      <div className="mt-2.5 grid grid-cols-4 gap-1.5 text-center">
        <div className="min-w-0 rounded-lg bg-slate-50 px-1 py-1.5">
          <div className="truncate text-[10px] uppercase tracking-wide text-slate-400">{t('monitor.statReq')}</div>
          <div className="text-xs font-bold text-slate-800">{stats.requests}</div>
        </div>
        <div className="min-w-0 rounded-lg bg-slate-50 px-1 py-1.5">
          <div className="truncate text-[10px] uppercase tracking-wide text-slate-400">{t('monitor.statOk')}</div>
          <div className="text-xs font-bold text-emerald-700">{stats.success}</div>
        </div>
        <div className="min-w-0 rounded-lg bg-slate-50 px-1 py-1.5">
          <div className="truncate text-[10px] uppercase tracking-wide text-slate-400">{t('monitor.statErr')}</div>
          <div className="text-xs font-bold text-rose-700">{stats.errors}</div>
        </div>
        <div className="min-w-0 rounded-lg bg-slate-50 px-1 py-1.5">
          <div className="truncate text-[10px] uppercase tracking-wide text-slate-400">{t('monitor.statAvg')}</div>
          <div className="text-xs font-bold text-slate-800">{stats.avgLatencyMs}ms</div>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
        <span>{t('monitor.consecutive', { count: snapshot.consecutiveFailures })}</span>
        <span>{t('monitor.notFound', { count: stats.notFound })}</span>
      </div>

      {healthError && (
        <div className="mt-2 break-words rounded-lg bg-rose-50 px-2 py-1.5 text-[11px] text-rose-700">{healthError}</div>
      )}
      {stats.lastError && (
        <div className="mt-1.5 truncate rounded-lg bg-slate-50 px-2 py-1.5 font-mono text-[10px] text-slate-500" title={stats.lastError}>
          {t('monitor.lastError', { error: stats.lastError })}
        </div>
      )}

      <div className="mt-2.5">
        <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">{t('monitor.faultInjection')}</div>
        <div className="grid grid-cols-5 gap-1">
          {FAULTS.map((fault) => (
            <button
              key={fault}
              type="button"
              onClick={() => void setFault(snapshot.providerId, fault)}
              title={t('fault.' + fault)}
              className={cn(
                'min-w-0 truncate rounded-md border px-1 py-1 text-[10px] font-semibold transition',
                activeFault === fault
                  ? 'border-indigo-500 bg-indigo-600 text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
              )}
            >
              {t('fault.' + fault)}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function MonitorDrawer(): JSX.Element {
  const open = useAppStore((s) => s.monitorOpen);
  const health = useAppStore((s) => s.health);
  const healthError = useAppStore((s) => s.healthError);
  const mode = useAppStore((s) => s.mode);
  const openMonitor = useAppStore((s) => s.openMonitor);
  const refreshHealth = useAppStore((s) => s.refreshHealth);
  const { t } = useI18n();

  useEffect(() => {
    if (!open) return;
    void refreshHealth();
    const timer = window.setInterval(() => {
      void refreshHealth();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [open, refreshHealth]);

  const ids = Object.keys(health).sort((a, b) => {
    const order = ['crossref', 'openalex', 'mock'];
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    if (ia !== -1 || ib !== -1) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    return a.localeCompare(b);
  });

  return (
    <>
      <div
        className={cn(
          'fixed inset-0 z-30 bg-slate-900/20 transition-opacity',
          open ? 'opacity-100' : 'pointer-events-none opacity-0',
        )}
        onClick={() => openMonitor(false)}
      />
      <aside
        className={cn(
          'fixed right-0 top-0 z-40 flex h-full w-[380px] max-w-[92vw] flex-col border-l border-slate-200 bg-slate-50 shadow-2xl transition-transform duration-200',
          open ? 'translate-x-0' : 'translate-x-full',
        )}
        aria-hidden={!open}
      >
        <div className="flex h-16 shrink-0 items-center justify-between gap-2 border-b border-slate-200 bg-white px-4">
          <div className="min-w-0">
            <div className="truncate text-sm font-bold text-slate-900">{t('monitor.title')}</div>
            <div className="truncate text-[11px] text-slate-500">
              {mode === 'static_replay' ? t('monitor.subStatic') : t('monitor.subLocal')}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() => void refreshHealth()}
              className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
              title={t('monitor.refreshNow')}
            >
              <IconRefresh />
            </button>
            <button
              type="button"
              onClick={() => openMonitor(false)}
              className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
              title={t('monitor.close')}
            >
              <IconClose />
            </button>
          </div>
        </div>

        <div className="cf-scroll flex-1 space-y-3 overflow-y-auto p-4">
          <div className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-[11px] leading-4 text-slate-500">
            {t('monitor.pollingNote')}
          </div>
          {healthError && (
            <div className="break-words rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {t(healthError.key, healthError.params)}
            </div>
          )}
          {ids.length === 0 && !healthError && (
            <div className="flex items-center justify-center gap-2 py-10 text-xs text-slate-500">
              <Spinner /> {t('monitor.loading')}
            </div>
          )}
          {ids.map((id) => (
            <HealthCard key={id} snapshot={health[id]} />
          ))}
        </div>
      </aside>
    </>
  );
}
