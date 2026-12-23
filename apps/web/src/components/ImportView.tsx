import { useRef, useState } from 'react';
import type { ChangeEvent, DragEvent } from 'react';
import { FileUp, ClipboardPaste, Upload, Play } from 'lucide-react';
import type { BibEntry } from '@citeflow/core';
import { useAppStore } from '../store/useAppStore';
import { useI18n } from '../i18n';
import { cn, PanelCard, Spinner, ZoneBadge } from './ui';

const MAX_BYTES = 5 * 1024 * 1024;

export default function ImportView(): JSX.Element {
  const stage = useAppStore((s) => s.stage);
  if (stage === 'preview') return <SplitPreview />;
  return <Home />;
}

function Home(): JSX.Element {
  const busy = useAppStore((s) => s.busy);
  const busyMessage = useAppStore((s) => s.busyMessage);
  const importBuffer = useAppStore((s) => s.importBuffer);
  const parsePasted = useAppStore((s) => s.parsePasted);
  const setError = useAppStore((s) => s.setError);
  const { t } = useI18n();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [tab, setTab] = useState<'upload' | 'paste'>('upload');
  const [dragActive, setDragActive] = useState(false);
  const [splitPaste, setSplitPaste] = useState(false);
  const [single, setSingle] = useState('');
  const [body, setBody] = useState('');
  const [references, setReferences] = useState('');

  const openFilePicker = (): void => {
    fileRef.current?.click();
  };

  const handleFile = async (file: File | undefined | null): Promise<void> => {
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.docx') && !lower.endsWith('.txt')) {
      setError({ key: 'errors.unsupportedType' });
      return;
    }
    if (file.size > MAX_BYTES) {
      setError({ key: 'errors.fileTooLarge' });
      return;
    }
    try {
      const buffer = await file.arrayBuffer();
      await importBuffer(file.name, buffer, file.type || undefined);
    } catch {
      setError({ key: 'errors.parseFailed' });
    }
  };

  const onDrop = (e: DragEvent<HTMLDivElement>): void => {
    e.preventDefault();
    setDragActive(false);
    void handleFile(e.dataTransfer.files && e.dataTransfer.files[0]);
  };

  const onPick = (e: ChangeEvent<HTMLInputElement>): void => {
    void handleFile(e.target.files && e.target.files[0]);
    e.target.value = '';
  };

  const canParse = splitPaste ? !!(body.trim() || references.trim()) : !!single.trim();

  return (
    <div className="cf-scroll min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex min-h-full w-full max-w-[760px] flex-col justify-center px-4 py-10 sm:px-6">
        <h1 className="mb-8 text-center text-2xl font-semibold tracking-tight text-ink sm:text-[28px]">
          {t('home.title')}
        </h1>

        <PanelCard className="p-2">
          <div className="flex gap-1">
            <button
              type="button"
              onClick={() => setTab('upload')}
              className={cn(
                'inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl px-3 text-sm font-medium transition',
                tab === 'upload' ? 'bg-brand-tint text-brand' : 'text-ink-secondary hover:bg-canvas',
              )}
            >
              <FileUp className="h-4 w-4" aria-hidden="true" />
              {t('home.uploadTab')}
            </button>
            <button
              type="button"
              onClick={() => setTab('paste')}
              className={cn(
                'inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl px-3 text-sm font-medium transition',
                tab === 'paste' ? 'bg-brand-tint text-brand' : 'text-ink-secondary hover:bg-canvas',
              )}
            >
              <ClipboardPaste className="h-4 w-4" aria-hidden="true" />
              {t('home.pasteTab')}
            </button>
          </div>

          <div className="p-3 sm:p-4">
            {tab === 'upload' ? (
              <div
                role="button"
                tabIndex={0}
                onClick={openFilePicker}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    openFilePicker();
                  }
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={onDrop}
                className={cn(
                  'flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-12 text-center transition',
                  dragActive
                    ? 'border-brand bg-brand-tint'
                    : 'border-hairline bg-canvas/60 hover:border-brand/40 hover:bg-brand-tint/40',
                )}
              >
                <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-surface text-brand shadow-sm ring-1 ring-hairline">
                  <Upload className="h-5 w-5" aria-hidden="true" />
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openFilePicker();
                  }}
                  className="inline-flex h-11 items-center rounded-lg bg-brand px-4 text-sm font-semibold text-white transition hover:bg-brand/90"
                >
                  {t('home.chooseFile')}
                </button>
                <div className="mt-3 text-sm text-ink-secondary">{t('home.dropzone')}</div>
                <div className="mt-1.5 font-mono text-xs tabular-nums text-ink-muted">{t('home.formatTag')}</div>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".docx,.txt,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  className="hidden"
                  onChange={onPick}
                />
              </div>
            ) : (
              <div className="space-y-3">
                <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-2 text-sm text-ink-secondary">
                  <input
                    type="checkbox"
                    checked={splitPaste}
                    onChange={(e) => setSplitPaste(e.target.checked)}
                    className="h-4 w-4 accent-brand"
                  />
                  {t('home.splitToggle')}
                </label>

                {splitPaste ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="flex min-w-0 flex-col gap-1.5">
                      <span className="text-xs font-medium text-ink-secondary">{t('home.bodyLabel')}</span>
                      <textarea
                        value={body}
                        onChange={(e) => setBody(e.target.value)}
                        placeholder={t('home.bodyPlaceholder')}
                        rows={8}
                        className="cf-scroll w-full min-w-0 resize-y rounded-xl border border-hairline bg-canvas/50 p-3 text-sm leading-6 text-ink outline-none placeholder:text-ink-muted focus:border-brand focus:bg-surface"
                      />
                    </label>
                    <label className="flex min-w-0 flex-col gap-1.5">
                      <span className="text-xs font-medium text-ink-secondary">{t('home.refsLabel')}</span>
                      <textarea
                        value={references}
                        onChange={(e) => setReferences(e.target.value)}
                        placeholder={t('home.refsPlaceholder')}
                        rows={8}
                        className="cf-scroll w-full min-w-0 resize-y rounded-xl border border-hairline bg-canvas/50 p-3 font-mono text-xs leading-6 text-ink outline-none placeholder:text-ink-muted focus:border-brand focus:bg-surface"
                      />
                    </label>
                  </div>
                ) : (
                  <textarea
                    value={single}
                    onChange={(e) => setSingle(e.target.value)}
                    placeholder={t('home.pastePlaceholder')}
                    rows={10}
                    className="cf-scroll w-full min-w-0 resize-y rounded-xl border border-hairline bg-canvas/50 p-3 text-sm leading-6 text-ink outline-none placeholder:text-ink-muted focus:border-brand focus:bg-surface"
                  />
                )}

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={busy || !canParse}
                    onClick={() => {
                      if (splitPaste) void parsePasted(body, references);
                      else void parsePasted(single, '');
                    }}
                    className="inline-flex h-11 items-center gap-1.5 whitespace-nowrap rounded-lg bg-brand px-4 text-sm font-semibold text-white transition hover:bg-brand/90 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Play className="h-4 w-4" aria-hidden="true" />
                    {t('home.parse')}
                  </button>
                </div>
              </div>
            )}
          </div>
        </PanelCard>
      </div>

      {busy && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/20 px-4">
          <div className="flex max-w-md items-center gap-2.5 rounded-xl bg-surface px-4 py-3 text-sm font-medium text-ink shadow-xl">
            <Spinner className="shrink-0 text-brand" />
            <span className="min-w-0 truncate">
              {busyMessage ? t(busyMessage.key, busyMessage.params) : t('common.working')}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

function SplitPreview(): JSX.Element {
  const s = useAppStore();
  const { t } = useI18n();
  const [showSplit, setShowSplit] = useState(false);
  const doc = s.document;
  if (!doc) return <div />;

  const segments = doc.segments;
  const firstRef = segments.find((seg) => seg.zone === 'references');
  const hasBody = segments.some((seg) => seg.zone === 'body' || seg.zone === 'front_matter' || seg.zone === 'appendix');
  const skipSplit = doc.inputMode === 'bib_only' || doc.inputMode === 'single_query' || !hasBody;
  const citationCount = s.inText.length;
  const pendingConfirm = s.links.filter(
    (l) =>
      l.status === 'missing_bib' ||
      l.status === 'invalid_ref' ||
      l.status === 'ambiguous' ||
      l.status === 'uncited',
  ).length;
  const entryCount = s.entries.length;
  const tooMany = entryCount > 30;
  const showLimitWarning = entryCount >= 25;

  return (
    <div className="cf-scroll min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-5xl px-4 py-5 sm:px-6">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="truncate text-lg font-semibold text-ink">{doc.sourceName}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums text-ink-secondary">
              <span>{t('preview.summaryEntries', { count: entryCount })}</span>
              <span>{t('preview.summaryCitations', { count: citationCount })}</span>
              <span className={pendingConfirm > 0 ? 'font-medium text-conflict' : ''}>
                {t('preview.summaryPending', { count: pendingConfirm })}
              </span>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {!skipSplit && (
              <button
                type="button"
                onClick={() => setShowSplit((v) => !v)}
                className="inline-flex h-11 items-center whitespace-nowrap rounded-lg border border-hairline bg-surface px-3 text-sm font-medium text-ink-secondary transition hover:bg-canvas sm:h-9"
              >
                {t('preview.adjustSplit')}
              </button>
            )}
            <button
              type="button"
              disabled={s.busy || entryCount === 0 || tooMany}
              onClick={() => void s.runVerification()}
              className="inline-flex h-11 items-center gap-1.5 whitespace-nowrap rounded-lg bg-brand px-3.5 text-sm font-semibold text-white transition hover:bg-brand/90 disabled:cursor-not-allowed disabled:opacity-40 sm:h-9"
            >
              {s.busy ? <Spinner /> : <Play className="h-4 w-4" aria-hidden="true" />}
              {t('preview.startVerification')}
            </button>
          </div>
        </div>

        {showLimitWarning && (
          <div
            className={cn(
              'mb-4 rounded-xl border px-3 py-2 text-sm',
              tooMany ? 'border-error/20 bg-error-bg text-error' : 'border-conflict/20 bg-conflict-bg text-conflict',
            )}
          >
            {tooMany
              ? t('preview.tooMany', { count: entryCount, max: 30 })
              : t('preview.tooManyNear', { count: entryCount, max: 30 })}
          </div>
        )}

        {showSplit && !skipSplit && (
          <PanelCard className="mb-4 overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-hairline px-4 py-2.5">
              <h2 className="text-sm font-semibold text-ink">{t('preview.splitTitle')}</h2>
              {s.referencesStartIndex != null ? (
                <button
                  type="button"
                  onClick={() => s.adjustReferencesStart(undefined)}
                  className="shrink-0 whitespace-nowrap rounded-lg border border-hairline bg-surface px-2.5 py-1.5 text-xs font-medium text-ink-secondary hover:bg-canvas"
                >
                  {t('preview.autoDetect')}
                </button>
              ) : null}
            </div>
            <div className="cf-scroll max-h-[320px] divide-y divide-hairline overflow-y-auto">
              {segments.map((seg) => {
                const isFirstRef = firstRef && firstRef.index === seg.index;
                return (
                  <div
                    key={seg.id}
                    className={cn('flex items-start gap-2.5 px-4 py-2', isFirstRef && 'border-l-2 border-l-brand bg-brand-tint/40')}
                  >
                    <div className="w-6 shrink-0 pt-0.5 text-right font-mono text-[11px] tabular-nums text-ink-muted">
                      {seg.index}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="mb-1 flex flex-wrap items-center gap-1.5">
                        <ZoneBadge zone={seg.zone} heading={seg.meta && seg.meta.heading === true} />
                        {isFirstRef && <span className="text-[10px] font-medium text-brand">{t('preview.refsStart')}</span>}
                      </div>
                      <div className="whitespace-pre-wrap break-words text-xs leading-5 text-ink-secondary">
                        {seg.text.length > 280 ? seg.text.slice(0, 280) + '...' : seg.text}
                      </div>
                    </div>
                    {!isFirstRef && (
                      <button
                        type="button"
                        onClick={() => s.adjustReferencesStart(seg.index)}
                        className="shrink-0 whitespace-nowrap rounded-md border border-hairline bg-surface px-2 py-1 text-[11px] font-medium text-ink-muted transition hover:border-brand/40 hover:text-brand"
                      >
                        {t('preview.setRefsHere')}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </PanelCard>
        )}

        <PanelCard className="overflow-hidden">
          <div className="flex items-center justify-between gap-2 border-b border-hairline px-4 py-3">
            <h2 className="text-sm font-semibold text-ink">{t('preview.entriesTitle')}</h2>
            <span className="font-mono text-xs tabular-nums text-ink-muted">{entryCount}</span>
          </div>
          <div className="cf-scroll max-h-[calc(100vh-300px)] space-y-2.5 overflow-y-auto p-3 sm:p-4">
            {s.entries.length === 0 && (
              <div className="rounded-xl border border-dashed border-hairline bg-canvas/60 p-6 text-center text-sm text-ink-muted">
                {t('preview.noEntries')}
              </div>
            )}
            {s.entries.map((entry) => (
              <EntryEditor key={entry.id} entry={entry} />
            ))}
          </div>
        </PanelCard>
      </div>
    </div>
  );
}

function EntryEditor({ entry }: { entry: BibEntry }): JSX.Element {
  const updateEntryRaw = useAppStore((st) => st.updateEntryRaw);
  const updateEntryFields = useAppStore((st) => st.updateEntryFields);
  const removeEntry = useAppStore((st) => st.removeEntry);
  const { t } = useI18n();
  return (
    <div className="min-w-0 rounded-xl border border-hairline bg-canvas/40 p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 rounded-md bg-ink px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-white">
            {entry.explicitIndex != null ? '[' + entry.explicitIndex + ']' : entry.id}
          </span>
          {entry.fields.doi ? (
            <span className="shrink-0 rounded bg-verified-bg px-1.5 py-0.5 font-mono text-[10px] font-medium text-verified">
              DOI
            </span>
          ) : (
            <span className="shrink-0 whitespace-nowrap rounded bg-conflict-bg px-1.5 py-0.5 text-[10px] font-medium text-conflict">
              {t('preview.noDoi')}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => removeEntry(entry.id)}
          className="shrink-0 whitespace-nowrap rounded px-2 py-1 text-xs font-medium text-ink-muted transition hover:bg-error-bg hover:text-error"
        >
          {t('preview.remove')}
        </button>
      </div>
      <textarea
        value={entry.rawText}
        onChange={(e) => updateEntryRaw(entry.id, e.target.value)}
        rows={2}
        spellCheck={false}
        className="cf-scroll w-full min-w-0 resize-y rounded-lg border border-hairline bg-surface p-2 font-mono text-[11.5px] leading-5 text-ink-secondary outline-none focus:border-brand focus:ring-1 focus:ring-brand/20"
      />
      <div className="mt-2 grid grid-cols-4 gap-1.5">
        <input
          value={entry.fields.doi ?? ''}
          onChange={(e) => updateEntryFields(entry.id, { doi: e.target.value || undefined })}
          placeholder="10.xxxx/doi"
          className="col-span-3 min-w-0 rounded-md border border-hairline bg-surface px-2 py-1.5 font-mono text-[11px] text-ink outline-none focus:border-brand"
        />
        <input
          value={entry.fields.year != null ? String(entry.fields.year) : ''}
          onChange={(e) => {
            const v = e.target.value.replace(/[^0-9]/g, '');
            updateEntryFields(entry.id, { year: v ? Number(v) : undefined });
          }}
          placeholder={t('preview.yearPlaceholder')}
          className="col-span-1 min-w-0 rounded-md border border-hairline bg-surface px-2 py-1.5 font-mono text-[11px] tabular-nums text-ink outline-none focus:border-brand"
        />
        <input
          value={entry.fields.title ?? ''}
          onChange={(e) => updateEntryFields(entry.id, { title: e.target.value || undefined })}
          placeholder={t('preview.titlePlaceholder')}
          className="col-span-4 min-w-0 rounded-md border border-hairline bg-surface px-2 py-1.5 text-[11px] text-ink outline-none focus:border-brand"
        />
      </div>
      <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-ink-muted">
        <span className="min-w-0 truncate">
          {entry.fields.authors && entry.fields.authors.length > 0
            ? entry.fields.authors.join('; ')
            : t('preview.noAuthors')}
        </span>
        {entry.fields.venue && <span className="min-w-0 truncate">{entry.fields.venue}</span>}
      </div>
    </div>
  );
}
