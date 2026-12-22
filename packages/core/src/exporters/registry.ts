import type { CitationLink, VerificationRecord } from '../types/domain';
import type { ReportExporter } from './types';
import { csvExporter } from './csv';
import { jsonExporter } from './json';

export class ReportExporterRegistry {
  private exporters = new Map<string, ReportExporter>();

  register(exporter: ReportExporter): this {
    this.exporters.set(exporter.id, exporter);
    return this;
  }

  get(id: string): ReportExporter | undefined {
    return this.exporters.get(id);
  }

  list(): ReportExporter[] {
    return Array.from(this.exporters.values());
  }

  export(
    id: string,
    records: VerificationRecord[],
    links: CitationLink[],
    meta: { taskId: string },
    labels?: Record<string, string>,
  ): string | Blob {
    const exporter = this.exporters.get(id);
    if (!exporter) throw new Error('UNKNOWN_REPORT_EXPORTER:' + id);
    return exporter.export(records, links, meta, labels);
  }
}

export function createDefaultExporterRegistry(): ReportExporterRegistry {
  return new ReportExporterRegistry().register(csvExporter).register(jsonExporter);
}

export const defaultExporterRegistry = createDefaultExporterRegistry();
