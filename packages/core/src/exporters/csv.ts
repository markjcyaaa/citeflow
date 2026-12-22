import type { CitationLink, StructuredParams, VerificationRecord } from '../types/domain';
import { isFailureStatus } from '../matcher/verdict';
import type { ReportExporter } from './types';

/**
 * Escape a CSV cell and neutralize spreadsheet formula injection.
 * Leading =, +, -, @ (and tab/CR) are prefixed with an apostrophe.
 */
export function csvEscapeCell(value: unknown): string {
  let s = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  if (/[",\n\r]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}

export const CSV_COLUMNS = [
  'taskId',
  'bibEntryId',
  'verdict',
  'userAction',
  'userNote',
  'doiUser',
  'titleUser',
  'authorsUser',
  'yearUser',
  'venueUser',
  'diffSummary',
  'suggestedFields',
  'providerStatuses',
  'linkStatuses',
  'linkedInTextIds',
  'note',
] as const;

/**
 * Resolve a localized label. Keys are never natural-language sentences produced
 * here: they are machine codes such as "verdict.verified" or column ids. The UI
 * supplies the dictionary; when absent the raw code is emitted.
 */
export function resolveCsvLabel(
  labels: Record<string, string> | undefined,
  key: string,
  fallback: string,
  params?: StructuredParams,
): string {
  const template = labels?.[key];
  if (!template) return fallback;
  if (!params) return template;
  return template.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => {
    const v = params[name];
    if (v == null) return '';
    return Array.isArray(v) ? v.join(', ') : String(v);
  });
}

function diffFor(record: VerificationRecord, field: string): string {
  const d = record.diffs.find((x) => x.field === field);
  return d && d.severity !== 'match' ? d.severity : '';
}

function cellFor(record: VerificationRecord, field: string): string {
  const d = record.diffs.find((x) => x.field === field);
  return d?.userValue ?? '';
}

function noteText(record: VerificationRecord, labels?: Record<string, string>): string {
  if (!record.noteCode) return '';
  const code = record.noteCode;
  if (code === 'provider_failure') {
    const failures = Object.values(record.providerResults)
      .filter((p) => isFailureStatus(p.status))
      .sort((a, b) => a.providerId.localeCompare(b.providerId))
      .map((p) => p.providerId + '=' + resolveCsvLabel(labels, 'providerStatus.' + p.status, p.status))
      .join(', ');
    return resolveCsvLabel(labels, 'note.provider_failure', 'provider_failure: ' + failures, { failures });
  }
  if (code === 'major_diff') {
    const fields = record.diffs
      .filter((d) => d.severity === 'major')
      .map(
        (d) =>
          d.field + (d.reasonCode ? ':' + resolveCsvLabel(labels, 'diffReason.' + d.reasonCode, d.reasonCode) : ''),
      )
      .join(', ');
    return resolveCsvLabel(labels, 'note.major_diff', 'major_diff: ' + fields, { fields });
  }
  if (code === 'provider_disagreement') {
    const rawField = String(record.noteParams?.field ?? '');
    const providerA = String(record.noteParams?.providerA ?? '');
    const providerB = String(record.noteParams?.providerB ?? '');
    const field = resolveCsvLabel(labels, 'field.' + rawField, rawField);
    return resolveCsvLabel(labels, 'note.provider_disagreement', 'provider_disagreement: ' + field + ' (' + providerA + ' vs ' + providerB + ')', {
      field,
      providerA,
      providerB,
    });
  }
  return resolveCsvLabel(labels, 'note.' + code, code, record.noteParams);
}

export function buildCsv(
  records: VerificationRecord[],
  links: CitationLink[],
  meta: { taskId: string },
  labels?: Record<string, string>,
): string {
  const lines: string[] = [];
  lines.push(CSV_COLUMNS.map((c) => resolveCsvLabel(labels, c, c)).join(','));
  for (const r of records) {
    const entryLinks = links.filter(
      (l) => (l.inTextId && (l.status === 'linked' || l.status === 'ambiguous' || l.status === 'missing_bib' || l.status === 'invalid_ref') && r.bibEntryId && l.bibEntryIds.includes(r.bibEntryId)) ||
        (l.status === 'uncited' && l.bibEntryIds.includes(r.bibEntryId)),
    );
    const diffSummary = r.diffs
      .map(
        (d) =>
          d.field +
          '=' +
          resolveCsvLabel(labels, 'severity.' + d.severity, d.severity) +
          (d.reasonCode ? '(' + resolveCsvLabel(labels, 'diffReason.' + d.reasonCode, d.reasonCode) + ')' : ''),
      )
      .join('; ');
    const suggested = r.suggestedFields ? JSON.stringify(r.suggestedFields) : '';
    const providerStatuses = Object.values(r.providerResults)
      .map((p) => p.providerId + ':' + resolveCsvLabel(labels, 'providerStatus.' + p.status, p.status))
      .join('; ');
    const linkStatuses = entryLinks
      .map(
        (l) =>
          resolveCsvLabel(labels, 'linkStatus.' + l.status, l.status) +
          (l.noteCode ? '(' + resolveCsvLabel(labels, 'linkNote.' + l.noteCode, l.noteCode, l.noteParams) + ')' : ''),
      )
      .join('; ');
    const linkedInText = entryLinks
      .map((l) => l.inTextId)
      .filter((v): v is string => !!v)
      .join('; ');
    const row: unknown[] = [
      meta.taskId,
      r.bibEntryId,
      resolveCsvLabel(labels, 'verdict.' + r.verdict, r.verdict),
      resolveCsvLabel(labels, 'action.' + r.userAction, r.userAction),
      r.userNote ?? '',
      cellFor(r, 'doi'),
      cellFor(r, 'title'),
      cellFor(r, 'authors'),
      cellFor(r, 'year'),
      cellFor(r, 'venue'),
      diffSummary,
      suggested,
      providerStatuses,
      linkStatuses,
      linkedInText,
      noteText(r, labels),
    ];
    void diffFor;
    lines.push(row.map(csvEscapeCell).join(','));
  }
  return '\uFEFF' + lines.join('\r\n');
}

export const csvExporter: ReportExporter = {
  id: 'csv',
  mimeType: 'text/csv;charset=utf-8',
  fileExtension: 'csv',
  export(records, links, meta, labels) {
    return buildCsv(records, links, meta, labels);
  },
};
