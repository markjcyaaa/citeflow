import type { ReportExporter } from './types';

export const jsonExporter: ReportExporter = {
  id: 'json',
  mimeType: 'application/json',
  fileExtension: 'json',
  // JSON reports carry machine-readable codes; labels do not apply.
  export(records, links, meta, _labels) {
    return JSON.stringify({ taskId: meta.taskId, records, links }, null, 2);
  },
};
