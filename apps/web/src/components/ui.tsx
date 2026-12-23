import type { ReactNode } from 'react';
import type { VerdictLevel } from '@citeflow/core';
import {
  CircleCheck,
  CircleQuestionMark,
  FileCheck,
  LoaderCircle,
  Sparkles,
  TriangleExclamationPoint,
  WifiOff,
} from 'lucide-react';
import { useI18n } from '../i18n';

export function cn(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export const VERDICT_META: Record<
  VerdictLevel,
  { badge: string; bar: string; border: string; softBg: string; Icon: typeof CircleCheck }
> = {
  verified: {
    badge: 'bg-verified-bg text-verified ring-verified/20',
    bar: 'bg-verified',
    border: 'border-verified/30',
    softBg: 'bg-verified-bg',
    Icon: CircleCheck,
  },
  minor_diff: {
    badge: 'bg-minor-bg text-minor ring-minor/20',
    bar: 'bg-minor',
    border: 'border-minor/30',
    softBg: 'bg-minor-bg',
    Icon: Sparkles,
  },
  conflict: {
    badge: 'bg-conflict-bg text-conflict ring-conflict/20',
    bar: 'bg-conflict',
    border: 'border-conflict/30',
    softBg: 'bg-conflict-bg',
    Icon: TriangleExclamationPoint,
  },
  unmatched: {
    badge: 'bg-unmatched-bg text-unmatched ring-unmatched/20',
    bar: 'bg-unmatched',
    border: 'border-unmatched/30',
    softBg: 'bg-unmatched-bg',
    Icon: CircleQuestionMark,
  },
  error: {
    badge: 'bg-error-bg text-error ring-error/20',
    bar: 'bg-error',
    border: 'border-error/30',
    softBg: 'bg-error-bg',
    Icon: WifiOff,
  },
};

export const ZONE_META: Record<string, { labelKey: string; badge: string }> = {
  front_matter: { labelKey: 'zone.front_matter', badge: 'bg-unmatched-bg text-ink-secondary' },
  body: { labelKey: 'zone.body', badge: 'bg-brand-tint text-brand' },
  references: { labelKey: 'zone.references', badge: 'bg-conflict-bg text-conflict' },
  appendix: { labelKey: 'zone.appendix', badge: 'bg-unmatched-bg text-ink-secondary' },
};

export function VerdictBadge({ verdict, className }: { verdict: VerdictLevel; className?: string }): JSX.Element {
  const meta = VERDICT_META[verdict];
  const Icon = meta.Icon;
  const { t } = useI18n();
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset',
        meta.badge,
        className,
      )}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      {t('verdict.' + verdict + '.label')}
    </span>
  );
}

export function Spinner({ className }: { className?: string }): JSX.Element {
  return <LoaderCircle className={cn('h-4 w-4 animate-spin', className)} aria-hidden="true" />;
}

export function LogoMark({ className }: { className?: string }): JSX.Element {
  return (
    <div className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand text-white', className)}>
      <FileCheck className="h-[18px] w-[18px]" aria-hidden="true" />
    </div>
  );
}

export function ZoneBadge({ zone, heading }: { zone: string; heading?: boolean }): JSX.Element {
  const meta = ZONE_META[zone] ?? ZONE_META.body;
  const { t } = useI18n();
  const label = t(meta.labelKey);
  return (
    <span
      className={cn(
        'inline-flex items-center whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide',
        meta.badge,
      )}
    >
      {heading ? t('zone.heading', { label }) : label}
    </span>
  );
}

export function PanelCard({ children, className }: { children: ReactNode; className?: string }): JSX.Element {
  return <div className={cn('rounded-2xl border border-hairline bg-surface shadow-card', className)}>{children}</div>;
}
