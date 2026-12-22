import { describe, it, expect } from 'vitest';
import { buildCsv, csvEscapeCell, csvExporter, jsonExporter, createDefaultExporterRegistry } from '../src/index';
import type { VerificationRecord, CitationLink } from '../src/index';

describe('CSV exporter', () => {
  it('neutralizes formula injection for leading = + - @', () => {
    expect(csvEscapeCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(csvEscapeCell('+1+2')).toBe("'+1+2");
    expect(csvEscapeCell('-2+3')).toBe("'-2+3");
    expect(csvEscapeCell('@cmd')).toBe("'@cmd");
    expect(csvEscapeCell('plain')).toBe('plain');
  });

  it('escapes quotes, commas, and newlines', () => {
    expect(csvEscapeCell('a,b')).toBe('"a,b"');
    expect(csvEscapeCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvEscapeCell('line1\nline2')).toBe('"line1\nline2"');
    expect(csvEscapeCell('=HYPERLINK("x,y")')).toBe('"\'=HYPERLINK(""x,y"")"');
  });

  it('prepends UTF-8 BOM and includes verdict/userAction/link info', () => {
    const records: VerificationRecord[] = [
      {
        bibEntryId: 'b1',
        providerResults: {
          crossref: { providerId: 'crossref', ok: true, status: 'ok', latencyMs: 5, fetchedAt: '2026-01-01T00:00:00.000Z', candidates: [] },
        },
        diffs: [{ field: 'year', userValue: '2020', providerValues: { crossref: '2019' }, severity: 'minor', reasonCode: 'year_off_by_one' }],
        verdict: 'minor_diff',
        suggestedFields: { year: 2019 },
        userAction: 'accepted_suggestion',
      },
    ];
    const links: CitationLink[] = [{ id: 'l1', inTextId: 'c1', bibEntryIds: ['b1'], status: 'linked' }];
    const csv = buildCsv(records, links, { taskId: 't1' });
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.slice(1).split('\r\n').length).toBe(2);
    expect(csv).toContain('b1,minor_diff,accepted_suggestion');
    expect(csv).toContain('year=minor(year_off_by_one)');
    expect(csv).toContain('crossref:ok');
    expect(csv).toContain('linked');
  });

  it('localizes headers and status cells through optional labels (fallback stays raw codes)', () => {
    const records: VerificationRecord[] = [
      {
        bibEntryId: 'b1',
        providerResults: {
          crossref: { providerId: 'crossref', ok: false, status: 'timeout', latencyMs: 0, fetchedAt: '2026-01-01T00:00:00.000Z', candidates: [], errorCode: 'TIMEOUT' },
          openalex: { providerId: 'openalex', ok: true, status: 'ok', latencyMs: 5, fetchedAt: '2026-01-01T00:00:00.000Z', candidates: [] },
        },
        diffs: [{ field: 'year', userValue: '2020', providerValues: { openalex: '2019' }, severity: 'minor', reasonCode: 'year_off_by_one' }],
        verdict: 'minor_diff',
        suggestedFields: { year: 2019 },
        userAction: 'kept_original',
        noteCode: 'provider_failure',
        noteParams: { failures: 'crossref=timeout' },
      },
    ];
    const links: CitationLink[] = [{ id: 'l1', inTextId: 'c1', bibEntryIds: ['b1'], status: 'linked' }];
    const labels: Record<string, string> = {
      taskId: '任务编号',
      bibEntryId: '条目编号',
      verdict: '判定',
      'verdict.minor_diff': '轻微差异',
      userAction: '用户操作',
      'action.kept_original': '保留原文',
      severity: '级别',
      'severity.minor': '轻微',
      diffReason: '原因',
      'diffReason.year_off_by_one': '年份相差一年',
      providerStatus: '源状态',
      'providerStatus.timeout': '超时',
      'providerStatus.ok': '正常',
      linkStatus: '链接状态',
      'linkStatus.linked': '已链接',
      note: '备注',
      'note.provider_failure': '源失败：{{failures}}',
    };
    const csv = buildCsv(records, links, { taskId: 't1' }, labels);
    const lines = csv.slice(1).split('\r\n');
    expect(lines[0].startsWith('任务编号,条目编号,判定,用户操作')).toBe(true);
    expect(csv).toContain('轻微差异');
    expect(csv).toContain('保留原文');
    expect(csv).toContain('year=轻微(年份相差一年)');
    expect(csv).toContain('crossref:超时; openalex:正常');
    expect(csv).toContain('已链接');
    expect(csv).toContain('源失败：crossref=超时');
    const csvFallback = buildCsv(records, links, { taskId: 't1' });
    expect(csvFallback).toContain('year=minor(year_off_by_one)');
    expect(csvFallback).toContain('provider_failure: crossref=timeout');
  });

  it('registry exposes csv and json exporters', () => {
    const reg = createDefaultExporterRegistry();
    expect(reg.list().map((e) => e.id).sort()).toEqual(['csv', 'json']);
    expect(csvExporter.mimeType).toContain('text/csv');
    const json = jsonExporter.export([], [], { taskId: 't9' }) as string;
    expect(JSON.parse(json)).toEqual({ taskId: 't9', records: [], links: [] });
    expect(() => reg.export('nope', [], [], { taskId: 'x' })).toThrow();
    const localized = reg.export('csv', [], [], { taskId: 'x' }, { taskId: '任务' }) as string;
    expect(localized.startsWith('\uFEFF任务,')).toBe(true);
  });
});
