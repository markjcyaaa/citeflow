import type { CitationLink, VerificationRecord } from '../types/domain';

export interface ReportExporter {
  id: string;
  mimeType: string;
  fileExtension: string;
  /**
   * Render a report. Optional `labels` maps column headers and status codes to
   * localized strings supplied by the UI layer; missing entries fall back to
   * the raw machine code so core stays language-neutral.
   */
  export(
    records: VerificationRecord[],
    links: CitationLink[],
    meta: { taskId: string },
    labels?: Record<string, string>,
  ): string | Blob;
}
