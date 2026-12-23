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
import { getTransport, getTransportMode, setReplayMode } from '../transports';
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
export type PrimaryFilter = 'pending' | 'done' | 'all';
export type StatusFilter = 'all' | 'conflict' | 'minor_diff' | 'error' | 'missing';

export const VERDICT_RANK: Record<VerdictLevel, number> = {
  conflict: 0,
  error: 1,
  minor_diff: 2,
  unmatched: 3,
  verified: 4,
};

export interface UndoEntry {
  entryId: string;
  prevAction: UserAction;
  prevNote?: string;
  prevFields?: ParsedBibFields;
}

export interface ActionToast {
  entryId: string;
  kind: 'accepted' | 'kept';
}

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

function cloneFields(fields: ParsedBibFields): ParsedBibFields {
  const copy: ParsedBibFields = { ...fields };
  if (fields.authors) copy.authors = [...fields.authors];
  return copy;
}

function findNextPendingId(
  entries: BibEntry[],
  records: Record<string, VerificationRecord>,
  excludeId: string,
): string | undefined {
  const sorted = sortEntriesBySeverity(entries, records);
  for (const e of sorted) {
    if (e.id === excludeId) continue;
    const r = records[e.id];
    if (r && r.userAction === 'pending' && r.verdict !== 'verified') return e.id;
  }
  return undefined;
}

async function applyScenarioFaults(faults: Record<string, FaultType> | undefined): Promise<void> {
  const transport = getTransport();
  if (!transport.setFaultSimulation) return;
  let providerIds: string[] = [];
  try {
    providerIds = Object.keys(await transport.getProviderHealth());
  } catch {
    providerIds = [];
  }
  for (const pid of providerIds) {
    const fault = (faults && faults[pid]) || 'none';
    try {
      await transport.setFaultSimulation(pid, fault as FaultType);
    } catch {
      // Example transport keeps working with default state if fault toggle fails.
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

let activeController: AbortController | undefined;
let runToken = 0;

export interface AppState {
  mode: TransportMode;
  exampleMode: boolean;
  activeDemo?: string;
  examplesOpen: boolean;
  stage: 'import' | 'preview' | 'workbench';
  busy: boolean;
  busyMessage?: MessageRef;
  workingId?: string;
  error?: MessageRef;
  toast?: ActionToast;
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
  primaryFilter: PrimaryFilter;
  statusFilter: StatusFilter;
  search: string;
  verifying: boolean;
  verifyProgress: { completed: number; total: number };
  monitorOpen: boolean;
  health: Record<string, ProviderHealthSnapshot>;
  healthError?: MessageRef;
  undoStack: UndoEntry[];
  autoAdvance: boolean;
  detailOpen: boolean;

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
  exitExample(): void;
  openExamples(): void;
  closeExamples(): void;
  runVerification(): Promise<void>;
  cancelVerification(): void;
  selectKey(key?: string): void;
  openDetail(key: string): void;
  closeDetail(): void;
  closeDetailFromPop(): void;
  setPrimaryFilter(filter: PrimaryFilter): void;
  setStatusFilter(filter: StatusFilter): void;
  setSearch(search: string): void;
  setAutoAdvance(enabled: boolean): void;
  dismissToast(): void;
  acceptSuggestion(bibId: string): void;
  keepOriginal(bibId: string): void;
  undo(): void;
  requeryByTitle(bibId: string): Promise<void>;
  retryEntry(bibId: string): Promise<void>;
  exportReport(format: 'csv' | 'json', lang: Lang): void;
  openMonitor(open: boolean): void;
  refreshHealth(): Promise<void>;
  setFault(providerId: string, fault: FaultType): Promise<void>;
}

const initialState = () => ({
  mode: getTransportMode() as TransportMode,
  exampleMode: false,
  activeDemo: undefined,
  examplesOpen: false,
  stage: 'import' as const,
  busy: false,
  busyMessage: undefined,
  workingId: undefined,
  error: undefined,
  toast: undefined,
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
  primaryFilter: 'pending' as PrimaryFilter,
  statusFilter: 'all' as StatusFilter,
  search: '',
  verifying: false,
  verifyProgress: { completed: 0, total: 0 },
  monitorOpen: false,
  health: {} as Record<string, ProviderHealthSnapshot>,
  healthError: undefined,
  undoStack: [] as UndoEntry[],
  autoAdvance: true,
  detailOpen: false,
});

export const useAppStore = create<AppState>((set, get) => {
  const advanceAfterAction = (bibId: string): void => {
    const state = get();
    if (!state.autoAdvance || state.primaryFilter === 'done') return;
    const next = findNextPendingId(state.entries, state.records, bibId);
    if (next) set({ selectedKey: 'bib:' + next });
  };

  return {
    ...initialState(),

    setError(message) {
      set({ error: message });
    },

    async importBuffer(fileName, buffer, mimeType) {
      setReplayMode(false);
      set({
        ...initialState(),
        mode: getTransportMode(),
        busy: true,
        busyMessage: { key: 'busy.parsingFile', params: { name: fileName } },
      });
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
          ...derived,
        });
        void get().refreshHealth();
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
      if (refsText) {
        const parts: string[] = [];
        if (bodyText) parts.push(bodyText);
        parts.push('References\n' + refsText);
        await get().parseRawText(parts.join('\n\n'), 'pasted-text.txt');
      } else {
        await get().parseRawText(bodyText, 'pasted-text.txt');
      }
    },

    async parseRawText(text, sourceName) {
      setReplayMode(false);
      set({
        ...initialState(),
        mode: getTransportMode(),
        busy: true,
        busyMessage: { key: 'busy.segmenting' },
      });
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
          ...derived,
        });
        void get().refreshHealth();
      } catch (err) {
        set({ busy: false, busyMessage: undefined, error: { key: 'errors.parseFailed' } });
      }
    },

    async loadDemo(id) {
      const demo = DEMO_FIXTURES.find((f) => f.id === id);
      if (!demo) return;
      if (activeController) activeController.abort();
      runToken += 1;
      setReplayMode(false);
      setReplayMode(true);
      set({
        ...initialState(),
        mode: 'static_replay',
        exampleMode: true,
        activeDemo: id,
        examplesOpen: false,
        busy: true,
        busyMessage: { key: 'busy.loadingDemo' },
      });
      await applyScenarioFaults(demo.staticScenario?.faults);
      await get().refreshHealth();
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
          ...derived,
        });
        await get().runVerification();
      } catch (err) {
        set({ busy: false, busyMessage: undefined, error: { key: 'errors.parseFailed' } });
      }
    },

    adjustReferencesStart(index) {
      const { document } = get();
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
      const { entries, inText, styleId, selectedKey, detailOpen } = get();
      const nextEntries = entries.filter((e) => e.id !== id);
      const records = { ...get().records };
      delete records[id];
      const removedSelected = selectedKey === 'bib:' + id;
      set({
        entries: nextEntries,
        links: relink(nextEntries, inText, styleId),
        records,
        selectedKey: removedSelected ? undefined : selectedKey,
        detailOpen: removedSelected ? false : detailOpen,
      });
    },

    backToImport() {
      if (activeController) activeController.abort();
      runToken += 1;
      setReplayMode(false);
      set({
        ...initialState(),
        mode: getTransportMode(),
        monitorOpen: get().monitorOpen,
      });
      void get().refreshHealth();
    },

    resetAll() {
      if (activeController) activeController.abort();
      runToken += 1;
      setReplayMode(false);
      if (window.history.state && (window.history.state as { citeflowDetail?: boolean }).citeflowDetail) {
        try {
          window.history.replaceState({ ...(window.history.state ?? {}), citeflowDetail: false }, '');
        } catch {
          // Ignore history failures; resetting the UI state is sufficient.
        }
      }
      set({
        ...initialState(),
        mode: getTransportMode(),
      });
      void get().refreshHealth();
    },

    exitExample() {
      get().resetAll();
    },

    openExamples() {
      set({ examplesOpen: true });
    },

    closeExamples() {
      set({ examplesOpen: false });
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
      if (activeController) activeController.abort();
      const token = ++runToken;
      const controller = new AbortController();
      activeController = controller;
      const transport = getTransport();
      set({
        verifying: true,
        busy: false,
        busyMessage: undefined,
        error: undefined,
        stage: 'workbench',
        records: {},
        selectedKey: undefined,
        detailOpen: false,
        primaryFilter: 'pending',
        statusFilter: 'all',
        search: '',
        verifyProgress: { completed: 0, total: entries.length },
        undoStack: [],
        toast: undefined,
      });
      try {
        const result = await transport.verifyBatch(entries, {
          signal: controller.signal,
          onProgress: (evt) => {
            if (runToken !== token) return;
            set((s) => {
              const records = { ...s.records, [evt.entryId]: evt.record };
              const selectedKey = s.selectedKey ?? 'bib:' + evt.entryId;
              return {
                records,
                selectedKey,
                verifyProgress: { completed: evt.completed, total: evt.total },
              };
            });
          },
        });
        if (runToken !== token) return;
        set((s) => {
          const records = { ...s.records };
          for (const r of result) records[r.bibEntryId] = r;
          let selectedKey = s.selectedKey;
          if (!selectedKey) {
            const sorted = sortEntriesBySeverity(entries, records);
            const first = sorted.find((e) => records[e.id]);
            selectedKey = first ? 'bib:' + first.id : undefined;
          }
          return {
            verifying: false,
            records,
            selectedKey,
            verifyProgress: { completed: entries.length, total: entries.length },
          };
        });
        void get().refreshHealth();
      } catch (err) {
        if (runToken !== token) return;
        if (controller.signal.aborted) {
          set({ verifying: false });
          const current = get();
          if (!current.selectedKey) {
            const sorted = sortEntriesBySeverity(current.entries, current.records);
            const first = sorted.find((e) => current.records[e.id]);
            if (first) set({ selectedKey: 'bib:' + first.id });
          }
          void get().refreshHealth();
          return;
        }
        const message = toMessageRef(err);
        const current = get();
        if (Object.keys(current.records).length === 0) {
          set({ verifying: false, stage: 'preview', error: message });
        } else {
          set({ verifying: false, error: message });
        }
        void get().refreshHealth();
      } finally {
        if (activeController === controller) activeController = undefined;
      }
    },

    cancelVerification() {
      if (activeController) activeController.abort();
      set({ verifying: false });
    },

    selectKey(key) {
      set({ selectedKey: key });
    },

    openDetail(key) {
      const wasOpen = get().detailOpen;
      set({ selectedKey: key, detailOpen: true });
      if (!wasOpen) {
        try {
          window.history.pushState({ ...(window.history.state ?? {}), citeflowDetail: true }, '');
        } catch {
          // History may be unavailable; the back button still closes the detail view.
        }
      }
    },

    closeDetail() {
      const state = window.history.state as { citeflowDetail?: boolean } | null;
      if (state && state.citeflowDetail) {
        window.history.back();
      } else {
        set({ detailOpen: false });
      }
    },

    closeDetailFromPop() {
      set({ detailOpen: false });
    },

    setPrimaryFilter(filter) {
      set({ primaryFilter: filter });
    },

    setStatusFilter(filter) {
      set({ statusFilter: filter });
    },

    setSearch(search) {
      set({ search });
    },

    setAutoAdvance(enabled) {
      set({ autoAdvance: enabled });
    },

    dismissToast() {
      set({ toast: undefined });
    },

    acceptSuggestion(bibId) {
      const state = get();
      const entry = state.entries.find((e) => e.id === bibId);
      const record = state.records[bibId];
      if (!entry || !record || !record.suggestedFields) return;
      if (record.userAction === 'accepted_suggestion') return;
      const prevFields = cloneFields(entry.fields);
      const nextEntries = state.entries.map((e) =>
        e.id === bibId ? { ...e, fields: { ...e.fields, ...record.suggestedFields } } : e,
      );
      const nextRecord: VerificationRecord = {
        ...record,
        userAction: 'accepted_suggestion',
        userNote: undefined,
      };
      const undoEntry: UndoEntry = {
        entryId: bibId,
        prevAction: record.userAction,
        prevNote: record.userNote,
        prevFields,
      };
      set({
        entries: nextEntries,
        links: relink(nextEntries, state.inText, state.styleId),
        records: { ...state.records, [bibId]: nextRecord },
        undoStack: [...state.undoStack, undoEntry],
        toast: { entryId: bibId, kind: 'accepted' },
      });
      advanceAfterAction(bibId);
    },

    keepOriginal(bibId) {
      const state = get();
      const entry = state.entries.find((e) => e.id === bibId);
      const record = state.records[bibId];
      if (!entry || !record) return;
      if (record.userAction === 'kept_original') return;
      const undoEntry: UndoEntry = {
        entryId: bibId,
        prevAction: record.userAction,
        prevNote: record.userNote,
        prevFields: cloneFields(entry.fields),
      };
      const nextRecord: VerificationRecord = {
        ...record,
        userAction: 'kept_original',
        userNote: undefined,
      };
      set({
        records: { ...state.records, [bibId]: nextRecord },
        undoStack: [...state.undoStack, undoEntry],
        toast: { entryId: bibId, kind: 'kept' },
      });
      advanceAfterAction(bibId);
    },

    undo() {
      const state = get();
      const stack = state.undoStack;
      if (stack.length === 0) return;
      const last = stack[stack.length - 1];
      const record = state.records[last.entryId];
      if (!record) {
        set({ undoStack: stack.slice(0, -1), toast: undefined });
        return;
      }
      const restoredRecord: VerificationRecord = {
        ...record,
        userAction: last.prevAction,
      };
      if (last.prevNote !== undefined) restoredRecord.userNote = last.prevNote;
      else delete restoredRecord.userNote;
      let entries = state.entries;
      let links = state.links;
      if (last.prevFields) {
        const prevFields = last.prevFields;
        entries = state.entries.map((e) => (e.id === last.entryId ? { ...e, fields: cloneFields(prevFields) } : e));
        links = relink(entries, state.inText, state.styleId);
      }
      set({
        undoStack: stack.slice(0, -1),
        records: { ...state.records, [last.entryId]: restoredRecord },
        entries,
        links,
        selectedKey: 'bib:' + last.entryId,
        toast: undefined,
      });
    },

    async requeryByTitle(bibId) {
      const entry = get().entries.find((e) => e.id === bibId);
      if (!entry) return;
      set({ workingId: bibId, error: undefined });
      try {
        const record = await getTransport().verifySingle(entry, undefined, { strategy: 'title' });
        set((s) => ({
          workingId: undefined,
          records: {
            ...s.records,
            [bibId]: { ...record, bibEntryId: bibId, userAction: 'pending', userNote: undefined },
          },
        }));
        void get().refreshHealth();
      } catch (err) {
        set({ workingId: undefined, error: toMessageRef(err) });
      }
    },

    async retryEntry(bibId) {
      const entry = get().entries.find((e) => e.id === bibId);
      if (!entry) return;
      set({ workingId: bibId, error: undefined });
      try {
        const record = await getTransport().verifySingle(entry, undefined, { strategy: 'auto' });
        set((s) => ({
          workingId: undefined,
          records: {
            ...s.records,
            [bibId]: { ...record, bibEntryId: bibId, userAction: 'pending', userNote: undefined },
          },
        }));
        void get().refreshHealth();
      } catch (err) {
        set({ workingId: undefined, error: toMessageRef(err) });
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
      const state = get();
      const allowed =
        state.mode === 'static_replay' || (state.mode === 'local_http' && import.meta.env.DEV === true);
      if (!allowed) return;
      const transport = getTransport();
      if (!transport.setFaultSimulation) return;
      try {
        await transport.setFaultSimulation(providerId, fault);
        await get().refreshHealth();
      } catch (err) {
        set({ error: toMessageRef(err) });
      }
    },
  };
});
