import { normalizeDoi } from '../matcher/normalize';

export const DEFAULT_CROSSREF_BASE_URL = 'https://api.crossref.org';
export const DEFAULT_OPENALEX_BASE_URL = 'https://api.openalex.org';

export const CROSSREF_SELECT_FIELDS =
  'DOI,title,subtitle,author,issued,published-print,published-online,container-title,URL,type';

function normalizedBase(baseUrl: string | undefined, fallback: string): string {
  return (baseUrl ?? fallback).replace(/\/+$/, '');
}

function withMailto(u: URL, mailto?: string): URL {
  if (mailto) u.searchParams.set('mailto', mailto);
  return u;
}

function withOpenAlexAuth(u: URL, opts: { apiKey?: string; mailto?: string }): URL {
  if (opts.apiKey) u.searchParams.set('api_key', opts.apiKey);
  if (opts.mailto) u.searchParams.set('mailto', opts.mailto);
  return u;
}

export interface CrossrefUrlOptions {
  baseUrl?: string;
  mailto?: string;
}

export function buildCrossrefWorkUrl(doi: string, opts: CrossrefUrlOptions = {}): string | undefined {
  const norm = normalizeDoi(doi);
  if (!norm) return undefined;
  const base = normalizedBase(opts.baseUrl, DEFAULT_CROSSREF_BASE_URL);
  const u = new URL(base + '/works/' + encodeURIComponent(norm));
  return withMailto(u, opts.mailto).toString();
}

export function buildCrossrefSearchUrl(title: string, limit = 5, opts: CrossrefUrlOptions = {}): string {
  const base = normalizedBase(opts.baseUrl, DEFAULT_CROSSREF_BASE_URL);
  const u = new URL(base + '/works');
  u.searchParams.set('query.bibliographic', title);
  u.searchParams.set('rows', String(Math.min(20, Math.max(limit * 2, 5))));
  u.searchParams.set('select', CROSSREF_SELECT_FIELDS);
  return withMailto(u, opts.mailto).toString();
}

export function buildCrossrefHealthUrl(opts: CrossrefUrlOptions = {}): string {
  const base = normalizedBase(opts.baseUrl, DEFAULT_CROSSREF_BASE_URL);
  const u = new URL(base + '/works');
  u.searchParams.set('rows', '0');
  return withMailto(u, opts.mailto).toString();
}

export interface OpenAlexUrlOptions {
  baseUrl?: string;
  apiKey?: string;
  mailto?: string;
}

export function buildOpenAlexWorkUrl(doi: string, opts: OpenAlexUrlOptions = {}): string | undefined {
  const norm = normalizeDoi(doi);
  if (!norm) return undefined;
  const base = normalizedBase(opts.baseUrl, DEFAULT_OPENALEX_BASE_URL);
  const encoded = norm.split('/').map(encodeURIComponent).join('/');
  const u = new URL(base + '/works/https://doi.org/' + encoded);
  return withOpenAlexAuth(u, opts).toString();
}

export function buildOpenAlexSearchUrl(title: string, limit = 5, opts: OpenAlexUrlOptions = {}): string {
  const base = normalizedBase(opts.baseUrl, DEFAULT_OPENALEX_BASE_URL);
  const u = new URL(base + '/works');
  u.searchParams.set('filter', 'title.search:' + title);
  u.searchParams.set('per-page', String(Math.min(25, Math.max(limit * 2, 5))));
  return withOpenAlexAuth(u, opts).toString();
}

export function buildOpenAlexHealthUrl(opts: OpenAlexUrlOptions = {}): string {
  const base = normalizedBase(opts.baseUrl, DEFAULT_OPENALEX_BASE_URL);
  const u = new URL(base + '/works');
  u.searchParams.set('per-page', '1');
  u.searchParams.set('select', 'id');
  return withOpenAlexAuth(u, opts).toString();
}
