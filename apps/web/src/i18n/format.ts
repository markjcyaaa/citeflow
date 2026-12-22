import { isFailureStatus } from '@citeflow/core';
import type { CitationLink, ProviderHealthSnapshot, VerificationRecord } from '@citeflow/core';
import type { I18nParams } from '../errors';
import { en } from './en';
import { zh } from './zh';
import type { Dictionary } from './zh';
import type { Lang } from './index';

export type TranslateFn = (key: string, params?: I18nParams) => string;

/** Translate a dynamic code key, falling back to the raw code when unlabeled. */
function tOr(t: TranslateFn, key: string, fallback: string, params?: I18nParams): string {
  const value = t(key, params);
  return value === key ? fallback : value;
}

export function providerStatusLabel(t: TranslateFn, status: string): string {
  return tOr(t, 'providerStatus.' + status, status);
}

export function linkStatusLabel(t: TranslateFn, status: string): string {
  return tOr(t, 'linkStatus.' + status, status);
}

export function diffReasonLabel(t: TranslateFn, code: string): string {
  return tOr(t, 'diffReason.' + code, code);
}

export function fieldLabel(t: TranslateFn, field: string): string {
  return tOr(t, 'field.' + field, field);
}

export function faultLabel(t: TranslateFn, fault: string): string {
  return tOr(t, 'fault.' + fault, fault);
}

export function inputModeLabel(t: TranslateFn, mode: string): string {
  return tOr(t, 'inputMode.' + mode, mode);
}

export function styleLabel(t: TranslateFn, styleId: string): string {
  return tOr(t, 'style.' + styleId, styleId);
}

export function demoName(t: TranslateFn, id: string): string {
  return tOr(t, 'demos.' + id + '.name', id);
}

export function demoDescription(t: TranslateFn, id: string): string {
  return tOr(t, 'demos.' + id + '.desc', '');
}

export function linkNoteText(t: TranslateFn, link: CitationLink): string {
  if (!link.noteCode) return '';
  return tOr(t, 'linkNote.' + link.noteCode, String(link.noteCode), link.noteParams);
}

export function recordNoteText(t: TranslateFn, record: VerificationRecord): string {
  const code = record.noteCode;
  if (!code) return '';
  if (code === 'provider_failure') {
    const failures = Object.values(record.providerResults)
      .filter((p) => isFailureStatus(p.status))
      .sort((a, b) => a.providerId.localeCompare(b.providerId))
      .map((p) => p.providerId + ' (' + providerStatusLabel(t, p.status) + ')')
      .join(', ');
    return t('note.provider_failure', { failures });
  }
  if (code === 'major_diff') {
    const fields = record.diffs
      .filter((d) => d.severity === 'major')
      .map(
        (d) =>
          fieldLabel(t, d.field) +
          (d.reasonCode ? ' (' + diffReasonLabel(t, d.reasonCode) + ')' : ''),
      )
      .join('; ');
    return t('note.major_diff', { fields });
  }
  if (code === 'provider_disagreement') {
    const field = fieldLabel(t, String(record.noteParams?.field ?? ''));
    const providerA = String(record.noteParams?.providerA ?? '');
    const providerB = String(record.noteParams?.providerB ?? '');
    return t('note.provider_disagreement', { field, providerA, providerB });
  }
  return tOr(t, 'note.' + code, String(code), record.noteParams);
}

export function healthErrorText(t: TranslateFn, snapshot: ProviderHealthSnapshot): string {
  const code = snapshot.healthErrorCode;
  if (!code) return '';
  if (code === 'fault_simulation_active') {
    const fault = String(snapshot.healthErrorParams?.fault ?? snapshot.simulatedFault ?? 'none');
    return t('monitor.health.fault_simulation_active', { fault: faultLabel(t, fault) });
  }
  if (code === 'health_check_error') {
    const errorCode = String(snapshot.healthErrorParams?.errorCode ?? 'UNKNOWN_ERROR');
    return t('monitor.health.health_check_error', { errorCode });
  }
  return tOr(t, 'monitor.health.' + code, String(code));
}

const CSV_DICTS: Record<Lang, Dictionary> = { 'zh-CN': zh, 'en-US': en };

/** Flatten the active dictionary into the flat labels map consumed by ReportExporter.export(). */
export function buildCsvLabels(lang: Lang): Record<string, string> {
  const dict = CSV_DICTS[lang];
  const labels: Record<string, string> = {};
  for (const [key, value] of Object.entries(dict.csv)) labels[key] = value;
  for (const [key, value] of Object.entries(dict.verdict)) labels['verdict.' + key] = value.label;
  for (const [key, value] of Object.entries(dict.action)) labels['action.' + key] = value;
  for (const [key, value] of Object.entries(dict.severity)) labels['severity.' + key] = value;
  for (const [key, value] of Object.entries(dict.providerStatus)) labels['providerStatus.' + key] = value;
  for (const [key, value] of Object.entries(dict.linkStatus)) labels['linkStatus.' + key] = value;
  for (const [key, value] of Object.entries(dict.diffReason)) labels['diffReason.' + key] = value;
  for (const [key, value] of Object.entries(dict.linkNote)) labels['linkNote.' + key] = value;
  for (const [key, value] of Object.entries(dict.note)) labels['note.' + key] = value;
  for (const [key, value] of Object.entries(dict.field)) labels['field.' + key] = value;
  return labels;
}
