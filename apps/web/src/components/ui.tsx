import type { ReactNode } from 'react';
import type { VerdictLevel } from '@citeflow/core';
import { useI18n } from '../i18n';

export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export const VERDICT_META: Record<
  VerdictLevel,
  { badge: string; dot: string; bar: string; border: string; softBg: string }
> = {
  verified: {
    badge: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
    dot: 'bg-emerald-500',
    bar: 'bg-emerald-500',
    border: 'border-emerald-200',
    softBg: 'bg-emerald-50/60',
  },
  minor_diff: {
    badge: 'bg-sky-50 text-sky-700 ring-sky-600/20',
    dot: 'bg-sky-500',
    bar: 'bg-sky-500',
    border: 'border-sky-200',
    softBg: 'bg-sky-50/60',
  },
  conflict: {
    badge: 'bg-orange-50 text-orange-700 ring-orange-600/20',
    dot: 'bg-orange-500',
    bar: 'bg-orange-500',
    border: 'border-orange-200',
    softBg: 'bg-orange-50/60',
  },
  unmatched: {
    badge: 'bg-slate-100 text-slate-600 ring-slate-500/20',
    dot: 'bg-slate-400',
    bar: 'bg-slate-400',
    border: 'border-slate-200',
    softBg: 'bg-slate-50',
  },
  error: {
    badge: 'bg-slate-200 text-slate-800 ring-slate-500/30',
    dot: 'bg-slate-700',
    bar: 'bg-slate-700',
    border: 'border-slate-300',
    softBg: 'bg-slate-100',
  },
};

export const ZONE_META: Record<string, { labelKey: string; badge: string; line: string }> = {
  front_matter: { labelKey: 'zone.front_matter', badge: 'bg-slate-100 text-slate-600', line: 'border-slate-200' },
  body: { labelKey: 'zone.body', badge: 'bg-indigo-50 text-indigo-700', line: 'border-indigo-300' },
  references: { labelKey: 'zone.references', badge: 'bg-amber-50 text-amber-700', line: 'border-amber-300' },
  appendix: { labelKey: 'zone.appendix', badge: 'bg-purple-50 text-purple-700', line: 'border-purple-300' },
};

export function VerdictBadge({ verdict, className }: { verdict: VerdictLevel; className?: string }): JSX.Element {
  const meta = VERDICT_META[verdict];
  const { t } = useI18n();
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset',
        meta.badge,
        className,
      )}
    >
      <span className={cn('h-1.5 w-1.5 rounded-full', meta.dot)} />
      {t('verdict.' + verdict + '.label')}
    </span>
  );
}

export function Spinner({ className }: { className?: string }): JSX.Element {
  return (
    <svg className={cn('h-4 w-4 animate-spin', className)} viewBox="0 0 24 24" fill="none">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
    </svg>
  );
}

export function LogoMark({ className }: { className?: string }): JSX.Element {
  return (
    <div className={cn('flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-sky-500 text-white shadow-sm', className)}>
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M7 4h7l4 4v12H7z" />
        <path d="M14 4v4h4" />
        <path d="M9.5 14.5l2 2 4-4.5" />
      </svg>
    </div>
  );
}

export function IconUpload({ className }: { className?: string }): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className={cn('h-5 w-5', className)} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 16V4" />
      <path d="M7 9l5-5 5 5" />
      <path d="M4 16v3a1 1 0 001 1h14a1 1 0 001-1v-3" />
    </svg>
  );
}

export function IconFile({ className }: { className?: string }): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className={cn('h-4 w-4', className)} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M7 3h7l4 4v14H7z" />
      <path d="M14 3v4h4" />
    </svg>
  );
}

export function IconPlay({ className }: { className?: string }): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className={cn('h-4 w-4', className)} fill="currentColor">
      <path d="M8 5v14l11-7z" />
    </svg>
  );
}

export function IconMonitor({ className }: { className?: string }): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className={cn('h-4 w-4', className)} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 12h4l2.5-6 4 12 2.5-6h5" />
    </svg>
  );
}

export function IconDownload({ className }: { className?: string }): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className={cn('h-4 w-4', className)} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 4v11" />
      <path d="M7 11l5 5 5-5" />
      <path d="M4 19h16" />
    </svg>
  );
}

export function IconExternal({ className }: { className?: string }): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className={cn('h-3.5 w-3.5', className)} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 5h5v5" />
      <path d="M10 14L19 5" />
      <path d="M19 14v5H5V5h5" />
    </svg>
  );
}

export function IconClose({ className }: { className?: string }): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className={cn('h-4 w-4', className)} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

export function IconRefresh({ className }: { className?: string }): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" className={cn('h-4 w-4', className)} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 11a8 8 0 10-2.3 6.3" />
      <path d="M20 5v6h-6" />
    </svg>
  );
}

export function ZoneBadge({ zone, heading }: { zone: string; heading?: boolean }): JSX.Element {
  const meta = ZONE_META[zone] ?? ZONE_META.body;
  const { t } = useI18n();
  const label = t(meta.labelKey);
  return (
    <span className={cn('inline-flex items-center whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide', meta.badge)}>
      {heading ? t('zone.heading', { label }) : label}
    </span>
  );
}

export function PanelCard({ children, className }: { children: ReactNode; className?: string }): JSX.Element {
  return <div className={cn('rounded-2xl border border-slate-200 bg-white shadow-card', className)}>{children}</div>;
}
