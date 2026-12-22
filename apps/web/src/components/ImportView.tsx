import { useRef, useState } from 'react';
import type { ChangeEvent, DragEvent } from 'react';
import type { BibEntry } from '@citeflow/core';
import { DEMO_FIXTURES, useAppStore } from '../store/useAppStore';
import type { DemoFixture } from '../store/useAppStore';
import { useI18n } from '../i18n';
import { demoDescription, demoName, inputModeLabel, styleLabel } from '../i18n/format';
import { cn, IconFile, IconPlay, IconUpload, PanelCard, Spinner, ZoneBadge } from './ui';

const MAX_BYTES = 5 * 1024 * 1024;

const DEMO_THEME: Record<string, { ring: string; badge: string; button: string }> = {
  normal: { ring: 'hover:border-emerald-300', badge: 'bg-emerald-50 text-emerald-700', button: 'bg-emerald-600 hover:bg-emerald-700' },
  conflict: { ring: 'hover:border-orange-300', badge: 'bg-orange-50 text-orange-700', button: 'bg-orange-600 hover:bg-orange-700' },
  outage: { ring: 'hover:border-rose-300', badge: 'bg-rose-50 text-rose-700', button: 'bg-rose-600 hover:bg-rose-700' },
};

export default function ImportView(): JSX.Element {
  const stage = useAppStore((s) => s.stage);
  if (stage === 'preview') return <SplitPreview />;
  return <ImportLanding />;
}

function ImportLanding(): JSX.Element {
  const busy = useAppStore((s) => s.busy);
  const busyMessage = useAppStore((s) => s.busyMessage);
  const importBuffer = useAppStore((s) => s.importBuffer);
  const parsePasted = useAppStore((s) => s.parsePasted);
  const loadDemo = useAppStore((s) => s.loadDemo);
  const setError = useAppStore((s) => s.setError);
  const { t } = useI18n();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [body, setBody] = useState('');
  const [references, setReferences] = useState('');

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

  return (
    <div className="cf-scroll h-full overflow-y-auto">
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:py-10">
        <div className="mb-8 max-w-3xl">
          <div className="mb-2 inline-flex items-center gap-2 rounded-full bg-indigo-50 px-3 py-1 text-[11px] font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-600/15">
            {t('import.badge')}
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
            {t('import.title')}
          </h1>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            {t('import.subtitle')}
          </p>
        </div>

        <div className="grid gap-5 lg:grid-cols-2">
          <PanelCard className="flex min-w-0 flex-col p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">{t('import.importManuscript')}</h2>
              <span className="shrink-0 whitespace-nowrap text-[11px] text-slate-400">{t('import.fileHint')}</span>
            </div>
            <div
              role="button"
              tabIndex={0}
              onClick={() => fileRef.current && fileRef.current.click()}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') fileRef.current && fileRef.current.click();
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={onDrop}
              className={cn(
                'flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-8 text-center transition',
                dragActive ? 'border-indigo-400 bg-indigo-50/70' : 'border-slate-200 bg-slate-50/60 hover:border-indigo-300 hover:bg-indigo-50/30',
              )}
            >
              <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-white text-indigo-600 shadow-sm ring-1 ring-slate-200">
                <IconUpload />
              </div>
              <div className="text-sm font-semibold text-slate-800">{t('import.dropTitle')}</div>
              <div className="mt-1 text-xs text-slate-500">{t('import.dropSubtitle')}</div>
              <input ref={fileRef} type="file" accept=".docx,.txt,text/plain,application/vnd.openxmlformats-officedocument.wordprocessingml.document" className="hidden" onChange={onPick} />
            </div>

            <div className="mt-5">
              <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{t('import.demoTitle')}</div>
              <div className="grid gap-2.5">
                {DEMO_FIXTURES.map((demo: DemoFixture) => {
                  const theme = DEMO_THEME[demo.id] ?? DEMO_THEME.normal;
                  return (
                    <button
                      key={demo.id}
                      type="button"
                      disabled={busy}
                      onClick={() => void loadDemo(demo.id)}
                      className={cn(
                        'group flex min-w-0 items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 text-left transition hover:shadow-sm disabled:opacity-50',
                        theme.ring,
                      )}
                    >
                      <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-xs font-bold', theme.badge)}>
                        {demoName(t, demo.id).slice(0, 2).toUpperCase()}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-slate-800">{demoName(t, demo.id)}</span>
                        <span className="mt-0.5 block text-xs leading-5 text-slate-500">{demoDescription(t, demo.id)}</span>
                      </span>
                      <span className={cn('shrink-0 rounded-lg px-2.5 py-1 text-[11px] font-semibold text-white', theme.button)}>
                        {t('import.run')}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </PanelCard>

          <PanelCard className="flex min-w-0 flex-col p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">{t('import.pasteTitle')}</h2>
              <span className="shrink-0 whitespace-nowrap text-[11px] text-slate-400">{t('import.pasteHint')}</span>
            </div>
            <div className="grid flex-1 gap-3 sm:grid-cols-2">
              <label className="flex min-w-0 flex-col">
                <span className="mb-1.5 text-xs font-semibold text-slate-600">{t('import.bodyLabel')}</span>
                <textarea
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder={t('import.bodyPlaceholder')}
                  className="cf-scroll min-h-[220px] flex-1 resize-none rounded-xl border border-slate-200 bg-slate-50/50 p-3 text-xs leading-5 text-slate-800 outline-none focus:border-indigo-400 focus:bg-white focus:ring-2 focus:ring-indigo-100"
                />
              </label>
              <label className="flex min-w-0 flex-col">
                <span className="mb-1.5 text-xs font-semibold text-slate-600">{t('import.refListLabel')}</span>
                <textarea
                  value={references}
                  onChange={(e) => setReferences(e.target.value)}
                  placeholder={t('import.refListPlaceholder')}
                  className="cf-scroll min-h-[220px] flex-1 resize-none rounded-xl border border-slate-200 bg-slate-50/50 p-3 font-mono text-[11px] leading-5 text-slate-800 outline-none focus:border-indigo-400 focus:bg-white focus:ring-2 focus:ring-indigo-100"
                />
              </label>
            </div>
            <div className="mt-4 flex items-center justify-between gap-3">
              <div className="min-w-0 text-[11px] leading-4 text-slate-500">
                {t('import.styleHint')}
              </div>
              <button
                type="button"
                disabled={busy || (!body.trim() && !references.trim())}
                onClick={() => void parsePasted(body, references)}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <IconFile />
                {t('import.parsePasted')}
              </button>
            </div>
          </PanelCard>
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-[11px] text-slate-500">
          <span className="inline-flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />{t('import.featureRate')}</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-sky-500" />{t('import.featureTimeout')}</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-orange-500" />{t('import.featureBreaker')}</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-violet-500" />{t('import.featureKeys')}</span>
        </div>
      </div>

      {busy && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/25 backdrop-blur-[1px]">
          <div className="flex max-w-md items-center gap-3 rounded-2xl bg-white px-5 py-4 text-sm font-semibold text-slate-700 shadow-2xl">
            <Spinner className="shrink-0 text-indigo-600" />
            <span className="min-w-0 break-words">{busyMessage ? t(busyMessage.key, busyMessage.params) : t('common.working')}</span>
          </div>
        </div>
      )}
      <button type="button" className="sr-only" disabled={busy} onClick={() => void loadDemo('normal')}>
        <IconPlay />
      </button>
    </div>
  );
}

function SplitPreview(): JSX.Element {
  const s = useAppStore();
  const { t } = useI18n();
  const doc = s.document;
  if (!doc) return <div />;
  const segments = doc.segments;
  const firstRef = segments.find((seg) => seg.zone === 'references');
  const counts = {
    front: segments.filter((x) => x.zone === 'front_matter').length,
    body: segments.filter((x) => x.zone === 'body').length,
    refs: segments.filter((x) => x.zone === 'references').length,
  };
  const inlineLinks = s.links.filter((l) => l.inTextId);
  const missingCount = inlineLinks.filter((l) => l.status === 'missing_bib' || l.status === 'invalid_ref').length;
  const uncitedCount = s.links.filter((l) => l.status === 'uncited').length;
  const tooMany = s.entries.length > 30;

  return (
    <div className="cf-scroll h-full overflow-y-auto">
      <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-2">
              <h1 className="truncate text-lg font-bold text-slate-900">{t('preview.title')}</h1>
              <span className="max-w-[220px] truncate rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-500">{doc.sourceName}</span>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              {t('preview.subtitle')}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => s.resetAll()}
              className="whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              {t('common.back')}
            </button>
            <button
              type="button"
              disabled={s.busy || s.entries.length === 0 || tooMany}
              onClick={() => void s.runVerification()}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {s.busy ? <Spinner /> : <IconPlay />}
              {t('preview.startVerification')}
            </button>
          </div>
        </div>

        {tooMany && (
          <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {t('preview.tooMany', { count: s.entries.length, max: 30, excess: s.entries.length - 30 })}
          </div>
        )}

        <div className="mb-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
          <StatChip label={t('stats.inputMode')} value={inputModeLabel(t, doc.inputMode)} />
          <StatChip label={t('stats.citationStyle')} value={styleLabel(t, s.styleId)} sub={t('stats.confidence', { value: Math.round(s.styleConfidence * 100) })} />
          <StatChip
            label={t('stats.segments')}
            value={String(segments.length)}
            sub={t('stats.segmentBreakdown', { front: counts.front, body: counts.body, refs: counts.refs })}
          />
          <StatChip
            label={t('stats.entries')}
            value={String(s.entries.length)}
            sub={s.entries.length > 30 ? t('stats.overLimit') : t('stats.max30')}
            accent={s.entries.length > 0 && !tooMany ? 'emerald' : tooMany ? 'rose' : 'slate'}
          />
          <StatChip label={t('stats.inTextCitations')} value={String(inlineLinks.length)} sub={t('stats.spansDetected', { count: s.inText.length })} />
          <StatChip
            label={t('stats.linkAudit')}
            value={String(missingCount + uncitedCount)}
            sub={t('stats.linkBreakdown', { missing: missingCount, uncited: uncitedCount })}
            accent={missingCount > 0 ? 'amber' : 'slate'}
          />
        </div>

        <div className="grid gap-5 xl:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
          <PanelCard className="flex min-w-0 flex-col overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-slate-900">{t('preview.splitTitle')}</h2>
                <p className="text-[11px] text-slate-500">{t('preview.splitHint')}</p>
              </div>
              {s.referencesStartIndex != null ? (
                <button
                  type="button"
                  onClick={() => s.adjustReferencesStart(undefined)}
                  className="shrink-0 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                >
                  {t('preview.autoDetect')}
                </button>
              ) : (
                <span className="shrink-0 whitespace-nowrap rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">{t('preview.autoSplit')}</span>
              )}
            </div>
            <div className="cf-scroll max-h-[560px] divide-y divide-slate-100 overflow-y-auto">
              {segments.map((seg) => {
                const isFirstRef = firstRef && firstRef.index === seg.index;
                return (
                  <div key={seg.id} className={cn('flex gap-3 px-4 py-2.5', isFirstRef && 'border-l-4 border-l-amber-400 bg-amber-50/40')}>
                    <div className="w-7 shrink-0 pt-0.5 text-right font-mono text-[11px] text-slate-400">{seg.index}</div>
                    <div className="min-w-0 flex-1">
                      <div className="mb-1 flex flex-wrap items-center gap-1.5">
                        <ZoneBadge zone={seg.zone} heading={seg.meta && seg.meta.heading === true} />
                        {isFirstRef && <span className="text-[10px] font-semibold text-amber-700">{t('preview.refsStart')}</span>}
                      </div>
                      <div className={cn('whitespace-pre-wrap break-words text-[12.5px] leading-5 text-slate-600', seg.zone === 'references' && 'font-mono text-[11.5px]')}>
                        {seg.text.length > 320 ? seg.text.slice(0, 320) + ' ...' : seg.text}
                      </div>
                    </div>
                    <div className="shrink-0">
                      {!isFirstRef && (
                        <button
                          type="button"
                          onClick={() => s.adjustReferencesStart(seg.index)}
                          className="whitespace-nowrap rounded-md border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-slate-500 hover:border-amber-300 hover:text-amber-700"
                        >
                          {t('preview.setRefsHere')}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </PanelCard>

          <PanelCard className="flex min-w-0 flex-col overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-slate-900">{t('preview.parsedTitle', { count: s.entries.length })}</h2>
                <p className="text-[11px] text-slate-500">{t('preview.parsedHint')}</p>
              </div>
            </div>
            <div className="cf-scroll max-h-[560px] space-y-3 overflow-y-auto p-4">
              {s.entries.length === 0 && (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 p-6 text-center text-sm text-slate-500">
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
    </div>
  );
}

function StatChip({ label, value, sub, accent }: { label: string; value: string; sub?: string; accent?: 'emerald' | 'amber' | 'rose' | 'slate' }): JSX.Element {
  const dot =
    accent === 'emerald' ? 'bg-emerald-500' : accent === 'amber' ? 'bg-amber-500' : accent === 'rose' ? 'bg-rose-500' : 'bg-slate-300';
  return (
    <div className="min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2.5 shadow-sm">
      <div className="flex items-center gap-1.5 whitespace-nowrap text-[10px] font-semibold uppercase tracking-wide text-slate-400">
        <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', dot)} />
        <span className="truncate">{label}</span>
      </div>
      <div className="mt-1 truncate text-base font-bold text-slate-900">{value}</div>
      {sub && <div className="truncate text-[11px] text-slate-500">{sub}</div>}
    </div>
  );
}

function EntryEditor({ entry }: { entry: BibEntry }): JSX.Element {
  const updateEntryRaw = useAppStore((st) => st.updateEntryRaw);
  const updateEntryFields = useAppStore((st) => st.updateEntryFields);
  const removeEntry = useAppStore((st) => st.removeEntry);
  const { t } = useI18n();
  return (
    <div className="min-w-0 rounded-xl border border-slate-200 bg-slate-50/40 p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 rounded-md bg-slate-900 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-white">
            {entry.explicitIndex != null ? '[' + entry.explicitIndex + ']' : entry.id}
          </span>
          {entry.fields.doi ? (
            <span className="shrink-0 rounded bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] text-emerald-700 ring-1 ring-inset ring-emerald-600/15">DOI</span>
          ) : (
            <span className="shrink-0 whitespace-nowrap rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 ring-1 ring-inset ring-amber-600/15">{t('entry.noDoi')}</span>
          )}
        </div>
        <button
          type="button"
          onClick={() => removeEntry(entry.id)}
          className="shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-400 hover:bg-rose-50 hover:text-rose-600"
        >
          {t('entry.remove')}
        </button>
      </div>
      <textarea
        value={entry.rawText}
        onChange={(e) => updateEntryRaw(entry.id, e.target.value)}
        rows={2}
        spellCheck={false}
        className="cf-scroll w-full resize-y rounded-lg border border-slate-200 bg-white p-2 font-mono text-[11.5px] leading-5 text-slate-700 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
      />
      <div className="mt-2 grid grid-cols-6 gap-1.5">
        <input
          value={entry.fields.doi ?? ''}
          onChange={(e) => updateEntryFields(entry.id, { doi: e.target.value || undefined })}
          placeholder="10.xxxx/doi"
          className="col-span-4 min-w-0 rounded-md border border-slate-200 bg-white px-2 py-1 font-mono text-[11px] text-slate-700 outline-none focus:border-indigo-400"
        />
        <input
          value={entry.fields.year != null ? String(entry.fields.year) : ''}
          onChange={(e) => {
            const v = e.target.value.replace(/[^0-9]/g, '');
            updateEntryFields(entry.id, { year: v ? Number(v) : undefined });
          }}
          placeholder={t('entry.yearPlaceholder')}
          className="col-span-2 min-w-0 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700 outline-none focus:border-indigo-400"
        />
        <input
          value={entry.fields.title ?? ''}
          onChange={(e) => updateEntryFields(entry.id, { title: e.target.value || undefined })}
          placeholder={t('entry.titlePlaceholder')}
          className="col-span-6 min-w-0 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700 outline-none focus:border-indigo-400"
        />
      </div>
      <div className="mt-1.5 truncate text-[11px] text-slate-500">
        {(entry.fields.authors && entry.fields.authors.length > 0 ? entry.fields.authors.join('; ') : t('entry.noAuthors'))}
        {entry.fields.venue ? ' · ' + entry.fields.venue : ''}
      </div>
    </div>
  );
}
