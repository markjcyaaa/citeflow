import { useEffect } from 'react';
import { RefreshCw, TriangleExclamationPoint, X } from 'lucide-react';
import type { FaultType, ProviderHealthSnapshot } from '@citeflow/core';
import { useAppStore } from '../store/useAppStore';
import { useI18n } from '../i18n';
import { faultLabel, healthErrorText } from '../i18n/format';
import { providerDisplayName } from '../lib/providers';
import { cn, Spinner } from './ui';

const FAULTS: FaultType[] = ['none', 'timeout', 'rate_limit_429', 'server_500', 'schema_drift'];

const CIRCUIT_BADGE: Record<string, string> = {
  closed: 'bg-verified-bg text-verified',
  half_open: 'bg-conflict-bg text-conflict',
  open: 'bg-error-bg text-error',
};

function HealthCard({ snapshot, allowFaults }: { snapshot: ProviderHealthSnapshot; allowFaults: boolean }): JSX.Element {
  const setFault = useAppStore((s) => s.setFault);
  const { t } = useI18n();
  const badge = CIRCUIT_BADGE[snapshot.circuitState] ?? CIRCUIT_BADGE.closed;
  const stats = snapshot.stats;
  const activeFault: FaultType = snapshot.simulatedFault ?? 'none';
  const errorText = healthErrorText(t, snapshot);

  return (
    <div
      className={cn(
        'min-w-0 rounded-xl border bg-surface p-3 shadow-sm',
        snapshot.ok ? 'border-hairline' : 'border-error/25',
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className={cn('h-2.5 w-2.5 shrink-0 rounded-full', snapshot.ok ? 'bg-verified' : 'bg-error')} />
          <span className="truncate text-sm font-semibold text-ink">{providerDisplayName(snapshot.providerId)}</span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <span
            className={cn(
              'whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-semibold',
              badge,
            )}
          >
            {t('circuit.' + snapshot.circuitState)}
          </span>
          <span className="whitespace-nowrap font-mono text-[11px] tabular-nums text-ink-secondary">
            {snapshot.ok ? snapshot.latencyMs + ' ms' : t('monitor.offline')}
          </span>
        </div>
      </div>

      <div className="mt-2.5 grid grid-cols-4 gap-1.5 text-center">
        <div className="min-w-0 rounded-lg bg-canvas px-1 py-1.5">
          <div className="truncate text-[10px] text-ink-muted">{t('monitor.statReq')}</div>
          <div className="font-mono text-xs font-semibold tabular-nums text-ink">{stats.requests}</div>
        </div>
        <div className="min-w-0 rounded-lg bg-canvas px-1 py-1.5">
          <div className="truncate text-[10px] text-ink-muted">{t('monitor.statOk')}</div>
          <div className="font-mono text-xs font-semibold tabular-nums text-verified">{stats.success}</div>
        </div>
        <div className="min-w-0 rounded-lg bg-canvas px-1 py-1.5">
          <div className="truncate text-[10px] text-ink-muted">{t('monitor.statErr')}</div>
          <div className="font-mono text-xs font-semibold tabular-nums text-error">{stats.errors}</div>
        </div>
        <div className="min-w-0 rounded-lg bg-canvas px-1 py-1.5">
          <div className="truncate text-[10px] text-ink-muted">{t('monitor.statAvg')}</div>
          <div className="font-mono text-xs font-semibold tabular-nums text-ink">{stats.avgLatencyMs} ms</div>
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] tabular-nums text-ink-muted">
        <span>{t('monitor.consecutive', { count: snapshot.consecutiveFailures })}</span>
        <span>{t('monitor.notFound', { count: stats.notFound })}</span>
      </div>

      {errorText && (
        <div className="mt-2 flex items-start gap-1.5 break-words rounded-lg bg-error-bg px-2 py-1.5 text-[11px] text-error">
          <TriangleExclamationPoint className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 break-words">{errorText}</span>
        </div>
      )}
      {stats.lastError && (
        <div
          className="mt-1.5 truncate rounded-lg bg-canvas px-2 py-1.5 font-mono text-[10px] text-ink-muted"
          title={stats.lastError}
        >
          {t('monitor.lastError')}: {stats.lastError}
        </div>
      )}

      {allowFaults && (
        <div className="mt-2.5">
          <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-ink-muted">
            {t('monitor.faultInjection')}
          </div>
          <div className="grid grid-cols-5 gap-1">
            {FAULTS.map((fault) => (
              <button
                key={fault}
                type="button"
                onClick={() => void setFault(snapshot.providerId, fault)}
                title={faultLabel(t, fault)}
                className={cn(
                  'min-h-[44px] min-w-0 truncate rounded-md border px-1 py-1 text-[10px] font-semibold transition md:min-h-[32px]',
                  activeFault === fault
                    ? 'border-brand bg-brand text-white'
                    : 'border-hairline bg-surface text-ink-secondary hover:bg-canvas',
                )}
              >
                {faultLabel(t, fault)}
              </button>
            ))}
          </div>
        </div>
      )}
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

  const allowFaults =
    mode === 'static_replay' || (mode === 'local_http' && import.meta.env.DEV === true);
  const ids = Object.keys(health).sort((a, b) => a.localeCompare(b));
  const sub = mode === 'static_replay' ? 'monitor.subStatic' : mode === 'browser_direct' ? 'monitor.subBrowser' : 'monitor.subLocal';

  return (
    <>
      <div
        className={cn(
          'fixed inset-0 z-30 bg-ink/20 transition-opacity',
          open ? 'opacity-100' : 'pointer-events-none opacity-0',
        )}
        onClick={() => openMonitor(false)}
      />
      <aside
        className={cn(
          'fixed right-0 top-0 z-40 flex h-full w-full flex-col border-l border-hairline bg-canvas shadow-2xl transition-transform duration-200 md:w-[380px]',
          open ? 'translate-x-0' : 'translate-x-full',
        )}
        aria-hidden={!open}
      >
        <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-hairline bg-surface px-4">
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-ink">{t('monitor.title')}</div>
            <div className="truncate text-[11px] text-ink-muted">{t(sub)}</div>
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              onClick={() => void refreshHealth()}
              aria-label={t('monitor.refreshNow')}
              title={t('monitor.refreshNow')}
              className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-ink-secondary transition hover:bg-canvas md:h-9 md:w-9"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => openMonitor(false)}
              aria-label={t('monitor.close')}
              title={t('monitor.close')}
              className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-ink-secondary transition hover:bg-canvas md:h-9 md:w-9"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="cf-scroll min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
          {healthError && (
            <div className="break-words rounded-xl border border-error/20 bg-error-bg px-3 py-2 text-xs text-error">
              {t(healthError.key, healthError.params)}
            </div>
          )}
          {ids.length === 0 && !healthError && (
            <div className="flex items-center justify-center gap-2 py-10 text-xs text-ink-muted">
              <Spinner /> {t('monitor.loading')}
            </div>
          )}
          {ids.map((id) => (
            <HealthCard key={id} snapshot={health[id]} allowFaults={allowFaults} />
          ))}
        </div>
      </aside>
    </>
  );
}
