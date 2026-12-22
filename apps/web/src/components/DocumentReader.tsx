import { useEffect, useMemo, useRef } from 'react';
import { stripIndexPrefix } from '@citeflow/core';
import type { BibEntry, CitationLink, DocumentSegment, InTextCitation } from '@citeflow/core';
import { useAppStore } from '../store/useAppStore';
import { useI18n } from '../i18n';
import { linkStatusLabel } from '../i18n/format';
import { cn } from './ui';

const CITATION_STYLES: Record<string, string> = {
  linked: 'border-b-2 border-indigo-300 bg-indigo-50/80 text-indigo-900',
  missing_bib: 'border-b-2 border-rose-300 bg-rose-50 text-rose-800',
  invalid_ref: 'border-b-2 border-rose-300 bg-rose-50 text-rose-800',
  ambiguous: 'border-b-2 border-amber-300 bg-amber-50 text-amber-900',
  uncited: 'border-b-2 border-slate-300 bg-slate-100 text-slate-600',
  not_applicable: '',
};

export default function DocumentReader(): JSX.Element {
  const doc = useAppStore((s) => s.document);
  const entries = useAppStore((s) => s.entries);
  const links = useAppStore((s) => s.links);
  const inText = useAppStore((s) => s.inText);
  const styleId = useAppStore((s) => s.styleId);
  const selectedKey = useAppStore((s) => s.selectedKey);
  const selectKey = useAppStore((s) => s.selectKey);
  const { t } = useI18n();
  const rootRef = useRef<HTMLDivElement | null>(null);

  const selectedBibId = selectedKey && selectedKey.startsWith('bib:') ? selectedKey.slice(4) : undefined;
  const selectedLinkId = selectedKey && selectedKey.startsWith('link:') ? selectedKey.slice(5) : undefined;

  const linkByInText = useMemo(() => {
    const map = new Map<string, CitationLink>();
    for (const l of links) if (l.inTextId) map.set(l.inTextId, l);
    return map;
  }, [links]);

  const bibBySegment = useMemo(() => {
    const map = new Map<string, BibEntry>();
    for (const e of entries) if (e.segmentId) map.set(e.segmentId, e);
    return map;
  }, [entries]);

  const citesBySegment = useMemo(() => {
    const map = new Map<string, InTextCitation[]>();
    for (const c of inText) {
      const arr = map.get(c.segmentId) ?? [];
      arr.push(c);
      map.set(c.segmentId, arr);
    }
    for (const arr of map.values()) arr.sort((a, b) => a.charStart - b.charStart);
    return map;
  }, [inText]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const el = root.querySelector('[data-active-citation="true"]');
    if (el && typeof (el as HTMLElement).scrollIntoView === 'function') {
      (el as HTMLElement).scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }, [selectedKey]);

  if (!doc) {
    return (
      <div className="flex h-full items-center justify-center p-8 text-sm text-slate-400">
        {t('reader.noDocument')}
      </div>
    );
  }

  const renderCitations = (seg: DocumentSegment): JSX.Element[] => {
    const cites = citesBySegment.get(seg.id) ?? [];
    if (cites.length === 0) return [<span key={seg.id + '-plain'}>{seg.text}</span>];
    const nodes: JSX.Element[] = [];
    let cursor = 0;
    let i = 0;
    for (const c of cites) {
      const relStart = Math.max(0, c.charStart - seg.charStart);
      const relEnd = Math.min(seg.text.length, c.charEnd - seg.charStart);
      if (relStart < cursor || relEnd <= relStart) continue;
      if (relStart > cursor) {
        nodes.push(<span key={seg.id + '-t' + i}>{seg.text.slice(cursor, relStart)}</span>);
      }
      const link = linkByInText.get(c.id);
      const status = link?.status ?? 'not_applicable';
      const isActive =
        (selectedBibId != null && !!link && link.bibEntryIds.includes(selectedBibId)) ||
        (selectedLinkId != null && !!link && link.id === selectedLinkId);
      nodes.push(
        <span
          key={seg.id + '-c' + i}
          data-active-citation={isActive ? 'true' : undefined}
          title={c.rawText + (link ? ' — ' + linkStatusLabel(t, link.status) : '')}
          className={cn(
            'cursor-default rounded-sm px-0.5',
            CITATION_STYLES[status] ?? '',
            isActive && 'bg-amber-200 px-0.5 font-semibold text-amber-950 shadow-[0_0_0_2px_rgba(251,191,36,0.55)]',
          )}
        >
          {seg.text.slice(relStart, relEnd)}
        </span>,
      );
      cursor = relEnd;
      i += 1;
    }
    if (cursor < seg.text.length) {
      nodes.push(<span key={seg.id + '-tail'}>{seg.text.slice(cursor)}</span>);
    }
    return nodes;
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2.5">
        <div className="min-w-0">
          <div className="text-xs font-bold uppercase tracking-wide text-slate-500">{t('reader.title')}</div>
          <div className="truncate text-[11px] text-slate-400">{doc.sourceName}</div>
        </div>
        <div className="flex items-center gap-1.5 text-[10px] text-slate-500">
          <span className="rounded-full bg-indigo-50 px-2 py-0.5 font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-600/15">
            {t(styleId === 'author_year' ? 'reader.styleAuthorYear' : 'reader.styleNumeric')}
          </span>
          <span className="hidden items-center gap-1 whitespace-nowrap sm:inline-flex"><span className="h-2 w-2 rounded-sm bg-indigo-100 ring-1 ring-indigo-300" />{t('reader.legendLinked')}</span>
          <span className="hidden items-center gap-1 whitespace-nowrap sm:inline-flex"><span className="h-2 w-2 rounded-sm bg-rose-100 ring-1 ring-rose-300" />{t('reader.legendMissing')}</span>
          <span className="hidden items-center gap-1 whitespace-nowrap sm:inline-flex"><span className="h-2 w-2 rounded-sm bg-amber-200 ring-1 ring-amber-400" />{t('reader.legendSelected')}</span>
        </div>
      </div>

      <div ref={rootRef} className="cf-scroll min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
        <div className="mx-auto max-w-3xl space-y-1">
          {doc.segments.map((seg) => {
            const bib = bibBySegment.get(seg.id);
            const isRefHeading = seg.zone === 'references' && seg.meta && seg.meta.heading === true;
            if (seg.zone === 'front_matter') {
              return (
                <p key={seg.id} className="border-l-2 border-slate-200 pl-3 text-[13px] leading-6 text-slate-500">
                  {renderCitations(seg)}
                </p>
              );
            }
            if (seg.zone === 'appendix') {
              return (
                <p key={seg.id} className="pt-3 text-[13px] leading-6 text-slate-500">
                  {renderCitations(seg)}
                </p>
              );
            }
            if (seg.zone === 'references') {
              if (isRefHeading) {
                return (
                  <div key={seg.id} className="!mt-6 border-t border-slate-200 pb-1 pt-4 text-[11px] font-bold uppercase tracking-widest text-slate-400">
                    {seg.text}
                  </div>
                );
              }
              const active = !!bib && selectedBibId === bib.id;
              const uncited = !!bib && links.some((l) => l.status === 'uncited' && l.bibEntryIds.includes(bib.id));
              return (
                <div
                  key={seg.id}
                  data-active-citation={active ? 'true' : undefined}
                  onClick={() => bib && selectKey('bib:' + bib.id)}
                  className={cn(
                    'cursor-pointer rounded-lg border-l-2 px-3 py-2 text-[12.5px] leading-5 text-slate-600 transition',
                    active ? 'border-l-amber-400 bg-amber-50/70 text-slate-900' : 'border-l-transparent hover:bg-slate-100/70',
                  )}
                >
                  {bib && (
                    <span className="mr-1.5 rounded bg-slate-200/80 px-1 py-0.5 font-mono text-[10px] font-semibold text-slate-600">
                      {bib.explicitIndex != null ? '[' + bib.explicitIndex + ']' : bib.id.replace('bib_', '#')}
                    </span>
                  )}
                  {bib && bib.explicitIndex != null ? stripIndexPrefix(seg.text) : renderCitations(seg)}
                  {uncited && (
                    <span className="ml-1.5 inline-block rounded bg-amber-100 px-1.5 py-0.5 align-middle text-[9.5px] font-semibold text-amber-800">
                      {linkStatusLabel(t, 'uncited')}
                    </span>
                  )}
                </div>
              );
            }
            const activeRef = !!bib && selectedBibId === bib.id;
            return (
              <p
                key={seg.id}
                className={cn(
                  'text-[14px] leading-7 text-slate-800',
                  activeRef && 'rounded-lg bg-amber-50/60',
                )}
              >
                {renderCitations(seg)}
              </p>
            );
          })}
        </div>
      </div>
    </div>
  );
}
