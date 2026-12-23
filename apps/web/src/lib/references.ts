import type { BibEntry, DiffField, FieldDiff, VerificationRecord } from '@citeflow/core';

function escapeRegExp(value: string): string {
  let out = '';
  for (const ch of value) {
    out += '\\^$.*+?()[]{}|'.includes(ch) ? '\\' + ch : ch;
  }
  return out;
}

function replaceToken(
  text: string,
  search: string,
  replacement: string,
  caseInsensitive = false,
): string | null {
  if (!search) return null;
  if (caseInsensitive) {
    const re = new RegExp(escapeRegExp(search), 'i');
    if (!re.test(text)) return null;
    return text.replace(re, () => replacement);
  }
  const idx = text.indexOf(search);
  if (idx < 0) return null;
  return text.slice(0, idx) + replacement + text.slice(idx + search.length);
}

function rebuildReference(entry: BibEntry): string {
  const { authors, year, title, venue, doi } = entry.fields;
  const prefix = entry.explicitIndex != null ? '[' + entry.explicitIndex + '] ' : '';
  const parts: string[] = [];
  if (authors && authors.length > 0) parts.push(authors.join(', '));
  if (year != null) parts.push('(' + year + ').');
  if (title) parts.push(/[.!?]$/.test(title) ? title : title + '.');
  if (venue) parts.push(/[.!?]$/.test(venue) ? venue : venue + '.');
  if (doi) parts.push('https://doi.org/' + doi);
  return prefix + parts.join(' ');
}

function applyAcceptedCorrections(entry: BibEntry, record: VerificationRecord): string {
  const suggested = record.suggestedFields;
  if (!suggested || Object.keys(suggested).length === 0) return entry.rawText;
  const diffs = new Map<DiffField, FieldDiff>();
  for (const diff of record.diffs) diffs.set(diff.field, diff);

  let text = entry.rawText;
  let fallback = false;
  for (const field of Object.keys(suggested) as DiffField[]) {
    const oldValue = diffs.get(field)?.userValue;
    if (field === 'doi') {
      const next = entry.fields.doi?.trim();
      if (!next) continue;
      if (oldValue) {
        const replaced = replaceToken(text, oldValue, next, true);
        if (replaced == null) {
          fallback = true;
          continue;
        }
        text = replaced;
        continue;
      }
      if (text.toLowerCase().includes(next.toLowerCase())) continue;
      const url = 'https://doi.org/' + next;
      const trimmed = text.replace(/\s+$/, '');
      text = /[.!?]$/.test(trimmed) ? trimmed + ' ' + url : trimmed + '. ' + url;
      continue;
    }
    if (field === 'title') {
      const next = entry.fields.title?.trim();
      if (!next) continue;
      if (!oldValue) {
        fallback = true;
        continue;
      }
      const replaced = replaceToken(text, oldValue, next);
      if (replaced == null) fallback = true;
      else text = replaced;
      continue;
    }
    if (field === 'authors') {
      const next = entry.fields.authors ?? [];
      if (next.length === 0) continue;
      if (oldValue) {
        const authorSlot = text.match(/^(\s*(?:[[【]\s*\d+\s*[\]】])?\s*)([\s\S]+?)(\s*\((?:19|20)\d{2}[a-z]?\))/);
        if (authorSlot && authorSlot[2].trim()) {
          const rawAuthors = authorSlot[2];
          const joined = rawAuthors.includes('&') && next.length > 1
            ? next.slice(0, -1).join(', ') + ', & ' + next[next.length - 1]
            : next.join(', ');
          text = authorSlot[1] + joined + authorSlot[3] + text.slice(authorSlot[0].length);
          continue;
        }
        const replaced = replaceToken(text, oldValue, next.join(', '));
        if (replaced != null) {
          text = replaced;
          continue;
        }
      }
      fallback = true;
      continue;
    }
    if (field === 'year') {
      const next = entry.fields.year;
      if (next == null) continue;
      if (!oldValue) {
        fallback = true;
        continue;
      }
      const re = new RegExp('\\b' + escapeRegExp(oldValue) + '\\b');
      if (!re.test(text)) {
        fallback = true;
        continue;
      }
      text = text.replace(re, String(next));
      continue;
    }
    if (field === 'venue') {
      const next = entry.fields.venue?.trim();
      if (!next) continue;
      if (!oldValue) {
        fallback = true;
        continue;
      }
      const replaced = replaceToken(text, oldValue, next);
      if (replaced == null) fallback = true;
      else text = replaced;
    }
  }
  return fallback ? rebuildReference(entry) : text;
}

/** Build a plain-text reference list with accepted suggestions applied in place. */
export function buildCorrectedReferenceText(
  entries: BibEntry[],
  records: Record<string, VerificationRecord>,
): string {
  return entries
    .map((entry) => {
      const record = records[entry.id];
      if (!record || record.userAction !== 'accepted_suggestion' || !record.suggestedFields) {
        return entry.rawText;
      }
      return applyAcceptedCorrections(entry, record);
    })
    .join('\n');
}
