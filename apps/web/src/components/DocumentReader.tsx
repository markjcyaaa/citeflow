import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { stripIndexPrefix } from '@citeflow/core';
import type { BibEntry, CitationLink, DocumentSegment, InTextCitation } from '@citeflow/core';
import { useAppStore } from '../store/useAppStore';
import { useI18n } from '../i18n';
import { linkStatusLabel } from '../i18n/format';
import { cn } from './ui';

const CITATION_STYLES: Record<string, string> = {
  linked: 'border-b-2 border-brand/40 bg-brand-tint/60 text-ink',
  missing_bib: 'border-b-2 border-error/40 bg-error-bg text-error',
  invalid_ref: 'border-b-2 border-error/40 bg-error-bg text-error',
  ambiguous: 'border-b-2 border-conflict/40 bg-conflict-bg text-conflict',
  uncited: 'border-b-2 border-hairline bg-canvas text-ink-secondary',
  not_applicable: 'border-b border-dashed border-hairline',
};

export default function DocumentReader({ compact = false }: { compact?: boolean }): JSX.Element {
  const doc = useAppStore((s) => s.document);
  const entries = useAppStore((s) => s.entries);
  const links = useAppStore((s) => s.links);
  const inText = useAppStore((s) => s.inText);
  const styleId = useAppStore((s) => s.styleId);
  const selectedKey = useAppStore((s) => s.selectedKey);
  const selectKey = useAppStore((s) => s.selectKey);
  const { t } = useI18n();
  const rootRef = useRef<HTMLDivElement | null>(null);
  const pendingOccRef = useRef<string | null>(null);
  const [activeOccId, setActiveOccId] = useState<string | undefined>(undefined);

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

  const occurrences = useMemo(() => {
    if (!doc) return [] as InTextCitation[];
    const order = new Map<string, number>();
    doc.segments.forEach((seg, index) => order.set(seg.id, index));
    let list: InTextCitation[] = [];
    if (selectedBibId) {
      list = inText.filter((c) => {
        const link = linkByInText.get(c.id);
        return !!link && link.bibEntryIds.includes(selectedBibId);
      });
    } else if (selectedLinkId) {
      list = inText.filter((c) => {
        const link = linkByInText.get(c.id);
        return !!link && link.id === selectedLinkId;
      });
    }
    return list.sort((a, b) => {
      const so = (order.get(a.segmentId) ?? 0) - (order.get(b.segmentId) ?? 0);
      return so !== 0 ? so : a.charStart - b.charStart;
    });
  }, [doc, inText, linkByInText, selectedBibId, selectedLinkId]);

  const occurrencesKey = occurrences.map((o) => o.id).join('|');

  useEffect(() => {
    if (!selectedBibId && !selectedLinkId) {
      setActiveOccId(undefined);
      return;
    }
    const pending = pendingOccRef.current;
    pendingOccRef.current = null;
    const target =
      pending && occurrences.some((o) => o.id === pending) ? pending : occurrences[0]?.id;
    setActiveOccId(target);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKey, occurrencesKey]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const target =
      root.querySelector('[data-active-occ="true"]') ?? root.querySelector('[data-active-citation="true"]');
    if (target && typeof (target as HTMLElement).scrollIntoView === 'function') {
      (target as HTMLElement).scrollIntoView({ block: 'center', behavior: 'smooth' });
    }
  }, [activeOccId, selectedKey]);

  const activeIndex = Math.max(
    0,
    occurrences.findIndex((o) => o.id === activeOccId),
  );

  const jumpOccurrence = (delta: number): void => {
    if (occurrences.length === 0) return;
    const next = (activeIndex + delta + occurrences.length) % occurrences.length;
    setActiveOccId(occurrences[next].id);
  };

  const handleCitationClick = (c: InTextCitation): void => {
    const link = linkByInText.get(c.id);
    if (!link) return;
    const key = link.bibEntryIds.length === 1 ? 'bib:' + link.bibEntryIds[0] : 'link:' + link.id;
    if (key === selectedKey) {
      setActiveOccId(c.id);
      return;
    }
    pendingOccRef.current = c.id;
    selectKey(key);
  };

  if (!doc) {
    return (
      <div className="flex h-full items-center justify-center p-8 text-sm text-ink-muted">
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
      const isSelectedCitation =
        (selectedBibId != null && !!link && link.bibEntryIds.includes(selectedBibId)) ||
        (selectedLinkId != null && !!link && link.id === selectedLinkId);
      const isActiveOcc = c.id === activeOccId;
      nodes.push(
        <span
          key={seg.id + '-c' + i}
          role={link ? 'button' : undefined}
          tabIndex={link ? 0 : undefined}
          data-active-citation={isSelectedCitation ? 'true' : undefined}
          data-active-occ={isActiveOcc ? 'true' : undefined}
          title={c.rawText + (link ? ' ' + linkStatusLabel(t, link.status) : '')}
          onClick={(e) => {
            e.stopPropagation();
            handleCitationClick(c);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleCitationClick(c);
            }
          }}
          className={cn(
            'rounded-sm px-0.5 transition',
            link ? 'cursor-pointer' : '',
            CITATION_STYLES[status] ?? '',
            isSelectedCitation && 'bg-brand-tint text-ink ring-1 ring-brand/30',
            isActiveOcc && 'bg-brand text-white ring-0',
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
    <div className="relative flex h-full min-h-0 min-w-0 flex-col">
      {!compact && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-hairline bg-surface px-4 py-2.5">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-ink">{t('reader.title')}</div>
            <div className="truncate text-[11px] text-ink-muted">{doc.sourceName}</div>
          </div>
          <span className="shrink-0 whitespace-nowrap rounded-full bg-brand-tint px-2 py-0.5 text-[10px] font-medium text-brand">
            {t(styleId === 'author_year' ? 'reader.styleAuthorYear' : 'reader.styleNumeric')}
          </span>
        </div>
      )}

      <div ref={rootRef} className="cf-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4 py-4 sm:px-6">
        <div className="mx-auto max-w-3xl space-y-1">
          {doc.segments.map((seg) => {
            const bib = bibBySegment.get(seg.id);
            const isRefHeading = seg.zone === 'references' && seg.meta && seg.meta.heading === true;
            if (seg.zone === 'front_matter') {
              return (
                <p
                  key={seg.id}
                  className="break-words border-l-2 border-hairline pl-3 font-serif text-[13px] leading-6 text-ink-secondary"
                >
                  {renderCitations(seg)}
                </p>
              );
            }
            if (seg.zone === 'appendix') {
              return (
                <p key={seg.id} className="break-words pt-3 font-serif text-[13px] leading-6 text-ink-muted">
                  {renderCitations(seg)}
                </p>
              );
            }
            if (seg.zone === 'references') {
              if (isRefHeading) {
                return (
                  <div
                    key={seg.id}
                    className="!mt-6 border-t border-hairline pb-1 pt-4 text-[11px] font-semibold uppercase tracking-widest text-ink-muted"
                  >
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
                    'cursor-pointer break-words rounded-lg border-l-2 px-3 py-2 font-serif text-[13px] leading-5 transition',
                    active
                      ? 'border-l-brand bg-brand-tint/70 text-ink'
                      : 'border-l-transparent text-ink-secondary hover:bg-canvas',
                  )}
                >
                  {bib && (
                    <span className="mr-1.5 rounded bg-canvas px-1 py-0.5 font-mono text-[10px] font-semibold tabular-nums text-ink-secondary">
                      {bib.explicitIndex != null ? '[' + bib.explicitIndex + ']' : bib.id.replace('bib_', '#')}
                    </span>
                  )}
                  {bib && bib.explicitIndex != null ? stripIndexPrefix(seg.text) : renderCitations(seg)}
                  {uncited && (
                    <span className="ml-1.5 inline-block rounded bg-conflict-bg px-1.5 py-0.5 align-middle text-[9.5px] font-medium text-conflict">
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
                  'break-words font-serif text-[15px] leading-7 text-ink',
                  activeRef && 'rounded-lg bg-brand-tint/40',
                )}
              >
                {renderCitations(seg)}
              </p>
            );
          })}
        </div>
      </div>

      {occurrences.length > 1 && (
        <div className="absolute bottom-4 left-1/2 z-10 flex -translate-x-1/2 items-center gap-0.5 rounded-full border border-hairline bg-surface/95 px-1 py-0.5 shadow-md backdrop-blur">
          <button
            type="button"
            onClick={() => jumpOccurrence(-1)}
            aria-label={t('reader.prevOccurrence')}
            className="inline-flex h-11 w-11 items-center justify-center rounded-full text-ink-secondary transition hover:bg-canvas lg:h-8 lg:w-8"
          >
            <ChevronUp className="h-4 w-4" aria-hidden="true" />
          </button>
          <span className="min-w-[3rem] text-center font-mono text-xs font-medium tabular-nums text-ink">
            {activeIndex + 1} / {occurrences.length}
          </span>
          <button
            type="button"
            onClick={() => jumpOccurrence(1)}
            aria-label={t('reader.nextOccurrence')}
            className="inline-flex h-11 w-11 items-center justify-center rounded-full text-ink-secondary transition hover:bg-canvas lg:h-8 lg:w-8"
          >
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}
