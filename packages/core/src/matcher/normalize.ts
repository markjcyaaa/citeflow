/**
 * Pure field normalizers and similarity helpers.
 * No I/O, no DOM, no Node APIs.
 */

export function stripDiacritics(input: string): string {
  return input.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
}

/** Normalize a DOI: strip prefixes, decode, trim trailing punctuation, keep balanced parentheses. */
export function normalizeDoi(input?: string | null): string | undefined {
  if (input == null) return undefined;
  let v = String(input).trim();
  if (!v) return undefined;
  v = v.replace(/^doi:\s*/i, '');
  v = v.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, '');
  try {
    if (/%[0-9a-f]{2}/i.test(v)) v = decodeURIComponent(v);
  } catch {
    // keep raw value when percent-decoding fails
  }
  v = v.trim();
  let changed = true;
  while (changed && v.length > 0) {
    changed = false;
    const last = v[v.length - 1];
    if (last === '.' || last === ',' || last === ';') {
      v = v.slice(0, -1);
      changed = true;
      continue;
    }
    if (last === ')' || last === ']') {
      const open = last === ')' ? '(' : '[';
      const openCount = v.split(open).length - 1;
      const closeCount = v.split(last).length - 1;
      if (closeCount > openCount) {
        v = v.slice(0, -1);
        changed = true;
      }
    }
  }
  v = v.replace(/\s+/g, '').toLowerCase();
  return v || undefined;
}

export function extractDoiFromText(text?: string | null): string | undefined {
  if (!text) return undefined;
  const m = String(text).match(/10\.\d{4,9}\/[^\s"'<>]+/i);
  return m ? normalizeDoi(m[0]) : undefined;
}

/** Unicode NFKC, lowercase, strip diacritics and punctuation, collapse whitespace. */
export function normalizeTitle(input?: string | null): string {
  if (!input) return '';
  const folded = stripDiacritics(String(input).normalize('NFKC').toLowerCase());
  return folded.replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

export function titleTokens(input?: string | null): string[] {
  const n = normalizeTitle(input);
  return n ? n.split(' ').filter(Boolean) : [];
}

/** Token Jaccard similarity in [0, 1]. */
export function titleSimilarity(a?: string | null, b?: string | null): number {
  const ta = new Set(titleTokens(a));
  const tb = new Set(titleTokens(b));
  if (ta.size === 0 || tb.size === 0) return 0;
  let inter = 0;
  for (const t of ta) if (tb.has(t)) inter += 1;
  return inter / (ta.size + tb.size - inter);
}

export function venueSimilarity(a?: string | null, b?: string | null): number {
  return titleSimilarity(a, b);
}

function nameWordTokens(part: string): string[] {
  return stripDiacritics(part.normalize('NFKC').toLowerCase())
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
}

function namePart(author: string): { part: string; hasComma: boolean } {
  const t = author.trim();
  const hasComma = t.includes(',');
  return { part: hasComma ? t.split(',')[0] : t, hasComma };
}

/**
 * Normalized surname key. "Dzyabura, D." -> "dzyabura";
 * "Dan Dzyabura" (display style, no comma) -> last token "dzyabura";
 * "Rita Gonçalves, A." -> "ritagoncalves".
 */
export function surnameKey(author?: string | null): string {
  if (!author) return '';
  const t = String(author).trim();
  if (!t) return '';
  const { part, hasComma } = namePart(t);
  const tokens = nameWordTokens(part);
  if (tokens.length === 0) return '';
  return hasComma ? tokens.join('') : tokens[tokens.length - 1];
}

function surnameTokenSet(author: string): Set<string> {
  const { part } = namePart(author);
  return new Set(nameWordTokens(part));
}

/** Tolerant comparison of two person names based on surname tokens. */
export function authorsLikelySame(a?: string | null, b?: string | null): boolean {
  if (!a || !b) return false;
  const ka = surnameKey(a);
  const kb = surnameKey(b);
  if (!ka || !kb) return false;
  if (ka === kb) return true;
  if (ka.length >= 3 && kb.length >= 3 && (ka.endsWith(kb) || kb.endsWith(ka))) return true;
  const ta = surnameTokenSet(String(a));
  const tb = surnameTokenSet(String(b));
  for (const t of ta) {
    if (t.length >= 3 && tb.has(t)) return true;
  }
  return false;
}

/** undefined when either side is missing, otherwise whether first authors match. */
export function firstAuthorMatch(userAuthors?: string[], providerAuthors?: string[]): boolean | undefined {
  const ua = (userAuthors ?? []).filter(Boolean);
  const pa = (providerAuthors ?? []).filter(Boolean);
  if (ua.length === 0 || pa.length === 0) return undefined;
  return authorsLikelySame(ua[0], pa[0]);
}

export function formatAuthors(authors?: string[]): string | undefined {
  const list = (authors ?? []).filter(Boolean);
  return list.length > 0 ? list.join('; ') : undefined;
}

export function formatAuthorsForCsv(authors?: string[]): string {
  return (authors ?? []).filter(Boolean).join('; ');
}

/** Normalize an author display string to "Family, G. I." style used by user references. */
export function toInitialsAuthor(family: string, given?: string): string {
  const fam = family.trim();
  if (!fam) return '';
  const g = (given ?? '').trim();
  if (!g) return fam;
  const initials = g
    .split(/[\s.-]+/)
    .filter(Boolean)
    .map((p) => p[0].toUpperCase() + '.')
    .join(' ');
  return fam + ', ' + initials;
}
