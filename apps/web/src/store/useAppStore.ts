import { create } from 'zustand';
import {
  buildDocumentFromText,
  createDefaultParserRegistry,
  defaultCitationStyleRegistry,
  defaultExporterRegistry,
  extractBibEntries,
  getBodySegments,
  reparseBibEntry,
} from '@citeflow/core';
import type {
  BibEntry,
  CitationLink,
  DocumentModel,
  FaultType,
  InTextCitation,
  ParsedBibFields,
  ProviderHealthSnapshot,
  UserAction,
  VerdictLevel,
  VerificationRecord,
} from '@citeflow/core';
import demoData from '@fixtures/demo-fixtures.json';
import { getTransport, getTransportMode } from '../transports';
import type { TransportMode } from '../transports';
import type { MessageRef } from '../errors';
import { toMessageRef } from '../errors';
import { buildCsvLabels } from '../i18n';
import type { Lang } from '../i18n';

export interface DemoFixture {
  id: string;
  name: string;
  description: string;
  body: string;
  references: string;
  staticScenario?: { faults?: Record<string, FaultType> };
}

export const DEMO_FIXTURES: DemoFixture[] = (demoData as unknown as { fixtures: DemoFixture[] }).fixtures;

export type FilterKey = 'all' | VerdictLevel | 'missing';

export const VERDICT_RANK: Record<VerdictLevel, number> = {
  conflict: 0,
  error: 1,
  minor_diff: 2,
  unmatched: 3,
  verified: 4,
};

export function sortEntriesBySeverity(entries: BibEntry[], records: Record<string, VerificationRecord>): BibEntry[] {
  return entries
    .map((entry, index) => ({ entry, index, rank: records[entry.id] ? VERDICT_RANK[records[entry.id].verdict] : 9 }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((x) => x.entry);
}

function newTaskId(): string {
  return 'task_' + Math.random().toString(36).slice(2, 10);
}

function relink(entries: BibEntry[], inText: InTextCitation[], styleId: string): CitationLink[] {
  const plugin = defaultCitationStyleRegistry.get(styleId) ?? defaultCitationStyleRegistry.get('numeric');
  return plugin ? plugin.link(inText, entries) : [];
}

interface DerivedDoc {
  entries: BibEntry[];
  inText: InTextCitation[];
  links: CitationLink[];
  styleId: string;
  styleConfidence: number;
}

function deriveFromDocument(doc: DocumentModel): DerivedDoc {
  const bodySegments = getBodySegments(doc.segments);
  const detected = defaultCitationStyleRegistry.detect(bodySegments);
  const styleId = defaultCitationStyleRegistry.get(detected.styleId) ? detected.styleId : 'numeric';
  const plugin = defaultCitationStyleRegistry.get(styleId)!;
  const entries = extractBibEntries(doc.segments);
  const inText = plugin.extractInText(bodySegments);
  const links = plugin.link(inText, entries);
  return {
    entries,
    inText,
    links,
    styleId,
    styleConfidence: detected.scores[styleId] ?? detected.confidence,
  };
}

async function applyFaults(faults: Record<string, FaultType> | undefined): Promise<void> {
  const transport = getTransport();
  if (!transport.setFaultSimulation) return;
  const providerIds = ['crossref', 'openalex'];
  for (const pid of providerIds) {
    const fault = (faults && faults[pid]) || 'none';
    try {
      await transport.setFaultSimulation(pid, fault as FaultType);
    } catch {
      // Local server may be offline; verification will surface a clear error.
    }
  }
}

function downloadFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface AppState {
  mode: TransportMode;
  stage: 'import' | 'preview' | 'workbench';
  busy: boolean;
  busyMessage?: MessageRef;
  error?: MessageRef;
  taskId: string;
  document?: DocumentModel;
  entries: BibEntry[];
  inText: InTextCitation[];
  links: CitationLink[];
  styleId: string;
  styleConfidence: number;
  referencesStartIndex?: number;
  records: Record<string, VerificationRecord>;
  selectedKey?: string;
  filter: FilterKey;
  search: string;
  monitorOpen: boolean;
  health: Record<string, ProviderHealthSnapshot>;
  healthError?: MessageRef;
  activeDemo?: string;

  setError(message?: MessageRef): void;
  importBuffer(fileName: string, buffer: ArrayBuffer, mimeType?: string): Promise<void>;
  parsePasted(body: string, references: string): Promise<void>;
  parseRawText(text: string, sourceName: string): Promise<void>;
  loadDemo(id: string): Promise<void>;
  adjustReferencesStart(index: number | undefined): void;
  updateEntryRaw(id: string, rawText: string): void;
  updateEntryFields(id: string, patch: Partial<ParsedBibFields>): void;
  removeEntry(id: string): void;
  backToImport(): void;
  resetAll(): void;
  runVerification(): Promise<void>;
  selectKey(key?: string): void;
  setFilter(filter: FilterKey): void;
  setSearch(search: string): void;
  acceptSuggestion(bibId: string): void;
  keepOriginal(bibId: string): void;
  requeryByTitle(bibId: string): Promise<void>;
  retryEntry(bibId: string): Promise<void>;
  exportReport(format: 'csv' | 'json', lang: Lang): void;
  openMonitor(open: boolean): void;
  refreshHealth(): Promise<void>;
  setFault(providerId: string, fault: FaultType): Promise<void>;
}

const initialState = () => ({
  mode: getTransportMode(),
  stage: 'import' as const,
  busy: false,
  busyMessage: undefined,
  error: undefined,
  taskId: newTaskId(),
  document: undefined,
  entries: [] as BibEntry[],
  inText: [] as InTextCitation[],
  links: [] as CitationLink[],
  styleId: 'numeric',
  styleConfidence: 0,
  referencesStartIndex: undefined,
  records: {} as Record<string, VerificationRecord>,
  selectedKey: undefined,
  filter: 'all' as FilterKey,
  search: '',
  monitorOpen: false,
  health: {} as Record<string, ProviderHealthSnapshot>,
  healthError: undefined,
  activeDemo: undefined,
});

export const useAppStore = create<AppState>((set, get) => ({
  ...initialState(),

  setError(message) {
    set({ error: message });
  },

  async importBuffer(fileName, buffer, mimeType) {
    set({ busy: true, busyMessage: { key: 'busy.parsingFile', params: { name: fileName } }, error: undefined });
    try {
      const registry = createDefaultParserRegistry();
      const doc = await registry.parse({ buffer, fileName, mimeType });
      const derived = deriveFromDocument(doc);
      set({
        busy: false,
        busyMessage: undefined,
        stage: 'preview',
        document: doc,
        referencesStartIndex: undefined,
        records: {},
        selectedKey: undefined,
        activeDemo: undefined,
        taskId: newTaskId(),
        ...derived,
      });
    } catch (err) {
      set({ busy: false, busyMessage: undefined, error: { key: 'errors.parseFailed' } });
    }
  },

  async parsePasted(body, references) {
    const bodyText = body.trim();
    const refsText = references.trim();
    if (!bodyText && !refsText) {
      set({ error: { key: 'errors.emptyPaste' } });
      return;
    }
    const parts: string[] = [];
    if (bodyText) parts.push(bodyText);
    if (refsText) parts.push('References\n' + refsText);
    await get().parseRawText(parts.join('\n\n'), 'pasted-text.txt');
  },

  async parseRawText(text, sourceName) {
    set({ busy: true, busyMessage: { key: 'busy.segmenting' }, error: undefined });
    try {
      const registry = createDefaultParserRegistry();
      const fileName = sourceName.includes('.') ? sourceName : sourceName + '.txt';
      const doc = await registry.parse({ text, fileName });
      const derived = deriveFromDocument(doc);
      set({
        busy: false,
        busyMessage: undefined,
        stage: 'preview',
        document: doc,
        referencesStartIndex: undefined,
        records: {},
        selectedKey: undefined,
        activeDemo: undefined,
        taskId: newTaskId(),
        ...derived,
      });
    } catch (err) {
      set({ busy: false, busyMessage: undefined, error: { key: 'errors.parseFailed' } });
    }
  },

  async loadDemo(id) {
    const demo = DEMO_FIXTURES.find((f) => f.id === id);
    if (!demo) return;
    set({ busy: true, busyMessage: { key: 'busy.loadingDemo' }, error: undefined, activeDemo: id });
    if (get().mode === 'static_replay') {
      await applyFaults(demo.staticScenario?.faults);
    }
    try {
      const combined = demo.body.trim() + '\n\nReferences\n' + demo.references.trim();
      const registry = createDefaultParserRegistry();
      const doc = await registry.parse({ text: combined, fileName: 'demo-' + demo.id + '.txt' });
      const derived = deriveFromDocument(doc);
      set({
        busy: false,
        busyMessage: undefined,
        stage: 'preview',
        document: doc,
        referencesStartIndex: undefined,
        records: {},
        selectedKey: undefined,
        filter: 'all',
        search: '',
        taskId: newTaskId(),
        ...derived,
      });
      await get().runVerification();
    } catch (err) {
      set({ busy: false, busyMessage: undefined, error: { key: 'errors.parseFailed' } });
    }
  },

  adjustReferencesStart(index) {
    const { document, mode } = get();
    if (!document) return;
    set({ busy: true, busyMessage: { key: 'busy.resegmenting' }, error: undefined });
    try {
      const doc = buildDocumentFromText(document.rawText, document.sourceName, document.mimeType, {
        referencesStartIndex: index,
      });
      const derived = deriveFromDocument(doc);
      set({
        busy: false,
        busyMessage: undefined,
        document: doc,
        referencesStartIndex: index,
        records: {},
        selectedKey: undefined,
        ...derived,
      });
      void mode;
    } catch (err) {
      set({ busy: false, busyMessage: undefined, error: { key: 'errors.parseFailed' } });
    }
  },

  updateEntryRaw(id, rawText) {
    const { entries, inText, styleId } = get();
    const nextEntries = entries.map((e) => (e.id === id ? reparseBibEntry(e, rawText) : e));
    const records = { ...get().records };
    delete records[id];
    set({ entries: nextEntries, links: relink(nextEntries, inText, styleId), records });
  },

  updateEntryFields(id, patch) {
    const { entries, inText, styleId } = get();
    const nextEntries = entries.map((e) => {
      if (e.id !== id) return e;
      const fields: ParsedBibFields = { ...e.fields, ...patch };
      Object.keys(fields).forEach((k) => {
        const key = k as keyof ParsedBibFields;
        if (fields[key] === undefined || fields[key] === '') delete fields[key];
      });
      return { ...e, fields };
    });
    const records = { ...get().records };
    delete records[id];
    set({ entries: nextEntries, links: relink(nextEntries, inText, styleId), records });
  },

  removeEntry(id) {
    const { entries, inText, styleId, selectedKey } = get();
    const nextEntries = entries.filter((e) => e.id !== id);
    const records = { ...get().records };
    delete records[id];
    set({
      entries: nextEntries,
      links: relink(nextEntries, inText, styleId),
      records,
      selectedKey: selectedKey === 'bib:' + id ? undefined : selectedKey,
    });
  },

  backToImport() {
    set({ ...initialState(), mode: get().mode, health: get().health, monitorOpen: get().monitorOpen });
  },

  resetAll() {
    set({ ...initialState(), mode: get().mode });
    void applyFaults(undefined);
  },

  async runVerification() {
    const state = get();
    const { entries } = state;
    if (entries.length === 0) {
      set({ error: { key: 'errors.noEntries' } });
      return;
    }
    if (entries.length > 30) {
      set({ error: { key: 'errors.tooManyEntries', params: { count: entries.length, max: 30 } } });
      return;
    }
    const transport = getTransport();
    set({ busy: true, busyMessage: { key: 'busy.verifying', params: { count: entries.length } }, error: undefined, stage: 'workbench', filter: 'all', search: '' });
    try {
      const recordsArr = await transport.verifyBatch(entries);
      const records: Record<string, VerificationRecord> = {};
      for (const r of recordsArr) records[r.bibEntryId] = r;
      const sorted = sortEntriesBySeverity(entries, records);
      const first = sorted[0];
      set({
        busy: false,
        busyMessage: undefined,
        records,
        stage: 'workbench',
        selectedKey: first ? 'bib:' + first.id : undefined,
      });
      void get().refreshHealth();
    } catch (err) {
      set({ busy: false, busyMessage: undefined, stage: 'preview', error: toMessageRef(err) });
    }
  },

  selectKey(key) {
    set({ selectedKey: key });
  },

  setFilter(filter) {
    set({ filter });
  },

  setSearch(search) {
    set({ search });
  },

  acceptSuggestion(bibId) {
    const record = get().records[bibId];
    if (!record || !record.suggestedFields) return;
    const { entries, inText, styleId } = get();
    const nextEntries = entries.map((e) =>
      e.id === bibId ? { ...e, fields: { ...e.fields, ...record.suggestedFields } } : e,
    );
    const nextRecord: VerificationRecord = { ...record, userAction: 'accepted_suggestion' as UserAction };
    set({
      entries: nextEntries,
      links: relink(nextEntries, inText, styleId),
      records: { ...get().records, [bibId]: nextRecord },
    });
  },

  keepOriginal(bibId) {
    const record = get().records[bibId];
    if (!record) return;
    set({ records: { ...get().records, [bibId]: { ...record, userAction: 'kept_original' } } });
  },

  async requeryByTitle(bibId) {
    const entry = get().entries.find((e) => e.id === bibId);
    if (!entry) return;
    set({ busy: true, busyMessage: { key: 'busy.requerying' }, error: undefined });
    try {
      const record = await getTransport().verifySingle(entry, { strategy: 'title' });
      set({
        busy: false,
        busyMessage: undefined,
        records: { ...get().records, [bibId]: { ...record, bibEntryId: bibId, userAction: 'pending' } },
      });
      void get().refreshHealth();
    } catch (err) {
      set({ busy: false, busyMessage: undefined, error: toMessageRef(err) });
    }
  },

  async retryEntry(bibId) {
    const entry = get().entries.find((e) => e.id === bibId);
    if (!entry) return;
    set({ busy: true, busyMessage: { key: 'busy.retrying' }, error: undefined });
    try {
      const record = await getTransport().verifySingle(entry, { strategy: 'auto' });
      set({
        busy: false,
        busyMessage: undefined,
        records: { ...get().records, [bibId]: { ...record, bibEntryId: bibId, userAction: 'pending' } },
      });
      void get().refreshHealth();
    } catch (err) {
      set({ busy: false, busyMessage: undefined, error: toMessageRef(err) });
    }
  },

  exportReport(format, lang) {
    const { entries, records, links, taskId } = get();
    const recordsArr = entries.map((e) => records[e.id]).filter((r): r is VerificationRecord => !!r);
    const exporter = defaultExporterRegistry.get(format);
    if (!exporter) return;
    const labels = format === 'csv' ? buildCsvLabels(lang) : undefined;
    const content = defaultExporterRegistry.export(format, recordsArr, links, { taskId }, labels);
    const text = typeof content === 'string' ? content : '';
    downloadFile('citeflow-' + taskId + '.' + exporter.fileExtension, text, exporter.mimeType);
  },

  openMonitor(open) {
    set({ monitorOpen: open });
    if (open) void get().refreshHealth();
  },

  async refreshHealth() {
    try {
      const health = await getTransport().getProviderHealth();
      set({ health, healthError: undefined });
    } catch (err) {
      set({ healthError: toMessageRef(err) });
    }
  },

  async setFault(providerId, fault) {
    try {
      await getTransport().setFaultSimulation?.(providerId, fault);
      await get().refreshHealth();
    } catch (err) {
      set({ error: toMessageRef(err) });
    }
  },
}));
