import type { Article, Author } from './types';
import { cleanDoi, initials, inlineHtml, plain } from './util';

export interface Metadata {
  title: string;
  authors: Author[];
  year: string;
  journal: string;
  volume: string;
  issue: string;
  pages: string;
  doi: string;
  url: string;
  abstract: string;
}

/** Mantém <i>, <b>, <sup>, <sub> (nomes de espécies em itálico) e remove o resto. */
const keepInline = (s: string) =>
  (s || '')
    .replace(/<\/?(?:jats:|mml:)?(italic|i|em)>/gi, (m) => (m.startsWith('</') ? '</i>' : '<i>'))
    .replace(/<\/?(?:jats:)?(bold|b|strong)>/gi, (m) => (m.startsWith('</') ? '</b>' : '<b>'))
    .replace(/<\/?(?:jats:)?(sup|sub)>/gi, (m) => m.replace('jats:', ''))
    .replace(/<(?!\/?(i|b|sup|sub)>)[^>]+>/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

const stripTags = (s: string) =>
  (s || '')
    .replace(/<jats:title>.*?<\/jats:title>/gi, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();

function fromCsl(m: any): Metadata {
  const parts = m.issued?.['date-parts']?.[0] || m['published-print']?.['date-parts']?.[0] || m['published-online']?.['date-parts']?.[0] || [];
  const title = Array.isArray(m.title) ? m.title[0] : m.title;
  const journal = Array.isArray(m['container-title']) ? m['container-title'][0] : m['container-title'];
  return {
    title: keepInline(title || ''),
    authors: (m.author || [])
      .map((a: any) => ({ given: a.given || '', family: a.family || a.name || a.literal || '' }))
      .filter((a: Author) => a.family),
    year: parts[0] ? String(parts[0]) : '',
    journal: stripTags(journal || m.publisher || ''),
    volume: m.volume ? String(m.volume) : '',
    issue: m.issue ? String(m.issue) : '',
    pages: m.page ? String(m.page).replace(/[–—]/g, '-') : m['article-number'] ? String(m['article-number']) : '',
    doi: (m.DOI || '').toLowerCase(),
    url: m.URL || '',
    abstract: stripTags(m.abstract || ''),
  };
}

export async function fetchByDoi(input: string): Promise<Metadata> {
  const doi = cleanDoi(input);
  if (!doi) throw new Error('DOI inválido. Exemplo: 10.1038/s41586-020-2012-7');
  try {
    const r = await fetch(`https://api.crossref.org/works/${encodeURIComponent(doi)}`);
    if (r.ok) {
      const j = await r.json();
      return fromCsl(j.message);
    }
  } catch {
    /* tenta o próximo */
  }
  const r2 = await fetch(`https://doi.org/${doi}`, { headers: { Accept: 'application/vnd.citationstyles.csl+json' } });
  if (!r2.ok) throw new Error('Não encontrei esse DOI no Crossref nem no DataCite.');
  return fromCsl(await r2.json());
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Citação no texto, ABNT NBR 10520:2023 — ex.: (Silva; Souza, 2020) ou (Silva et al., 2020). */
export function inTextCite(a: Pick<Article, 'authors' | 'year'>) {
  const fam = a.authors.map((x) => x.family).filter(Boolean);
  const who = !fam.length ? 'Autor' : fam.length > 3 ? `${fam[0]} et al.` : fam.join('; ');
  return `(${who}, ${a.year || 's.d.'})`;
}

/* ---------------- ABNT NBR 6023:2018 ---------------- */

function abntAuthors(authors: Author[]) {
  if (!authors.length) return '';
  const fmt = (a: Author) => `${a.family.toLocaleUpperCase('pt-BR')}${a.given ? ', ' + a.given : ''}`;
  if (authors.length > 3) return `${fmt(authors[0])} et al.`;
  return authors.map(fmt).join('; ');
}

export function abnt(a: Pick<Article, 'title' | 'authors' | 'year' | 'journal' | 'volume' | 'issue' | 'pages' | 'doi'>) {
  const parts: string[] = [];
  const htmlParts: string[] = [];
  const au = abntAuthors(a.authors);
  const title = plain(a.title).replace(/\.$/, '');
  const auLead = au ? au.replace(/\.$/, '') + '. ' : '';
  parts.push(`${auLead}${title}. `);
  htmlParts.push(`${esc(auLead)}${inlineHtml(a.title).replace(/\.$/, '')}. `);
  const tail: string[] = [];
  if (a.volume) tail.push(`v. ${a.volume}`);
  if (a.issue) tail.push(`n. ${a.issue}`);
  if (a.pages) tail.push(a.pages.includes('-') ? `p. ${a.pages}` : a.pages);
  if (a.year) tail.push(a.year);
  const tailStr = tail.length ? ', ' + tail.join(', ') : '';
  if (a.journal) {
    parts.push(`${a.journal}${tailStr}.`);
    htmlParts.push(`<b>${esc(a.journal)}</b>${esc(tailStr)}.`);
  } else if (tailStr) {
    parts.push(tailStr.slice(2) + '.');
    htmlParts.push(esc(tailStr.slice(2)) + '.');
  }
  if (a.doi) {
    parts.push(` DOI: https://doi.org/${a.doi}.`);
    htmlParts.push(` DOI: https://doi.org/${esc(a.doi)}.`);
  }
  return { text: parts.join('').replace(/\s+/g, ' ').trim(), html: htmlParts.join('').replace(/\s+/g, ' ').trim() };
}

/* ---------------- APA 7ª edição ---------------- */

function apaAuthors(authors: Author[]) {
  const fmt = (a: Author) => `${a.family}${a.given ? ', ' + initials(a.given) : ''}`;
  const list = authors.map(fmt);
  if (!list.length) return '';
  if (list.length === 1) return list[0];
  if (list.length <= 20) return `${list.slice(0, -1).join(', ')}, & ${list[list.length - 1]}`;
  return `${list.slice(0, 19).join(', ')}, . . . ${list[list.length - 1]}`;
}

export function apa(a: Pick<Article, 'title' | 'authors' | 'year' | 'journal' | 'volume' | 'issue' | 'pages' | 'doi'>) {
  const au = apaAuthors(a.authors);
  const year = `(${a.year || 's.d.'}).`;
  const title = plain(a.title).replace(/\.$/, '') + '.';
  const auYear = `${au ? (au.endsWith('.') ? au : au + '.') + ' ' : ''}${year} `;
  let text = auYear + title;
  let html = esc(auYear) + inlineHtml(a.title).replace(/\.$/, '') + '.';
  if (a.journal) {
    let src = a.journal;
    let srcHtml = `<i>${esc(a.journal)}</i>`;
    if (a.volume) {
      src += `, ${a.volume}`;
      srcHtml += `, <i>${esc(a.volume)}</i>`;
    }
    if (a.issue) {
      src += `(${a.issue})`;
      srcHtml += `(${esc(a.issue)})`;
    }
    if (a.pages) {
      const p = a.pages.replace('-', '–');
      src += `, ${p}`;
      srcHtml += `, ${esc(p)}`;
    }
    text += ` ${src}.`;
    html += ` ${srcHtml}.`;
  }
  if (a.doi) {
    text += ` https://doi.org/${a.doi}`;
    html += ` https://doi.org/${esc(a.doi)}`;
  }
  return { text, html };
}

/** Copia com formatação (negrito/itálico) para colar no Word/Docs, com texto simples como alternativa. */
export async function copyRich(text: string, html: string) {
  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        'text/plain': new Blob([text], { type: 'text/plain' }),
        'text/html': new Blob([html], { type: 'text/html' }),
      }),
    ]);
  } catch {
    await navigator.clipboard.writeText(text);
  }
}

export function bibtex(a: Article) {
  const key = `${(a.authors[0]?.family || 'anon').replace(/[^A-Za-z]/g, '')}${a.year}${(plain(a.title).split(/\s+/)[0] || '').replace(/[^A-Za-z]/g, '')}`;
  const f: [string, string][] = [
    ['title', plain(a.title)],
    ['author', a.authors.map((x) => `${x.family}, ${x.given}`).join(' and ')],
    ['journal', a.journal],
    ['year', a.year],
    ['volume', a.volume],
    ['number', a.issue],
    ['pages', a.pages.replace('-', '--')],
    ['doi', a.doi],
  ];
  return `@article{${key},\n${f
    .filter(([, v]) => v)
    .map(([k, v]) => `  ${k} = {${v}}`)
    .join(',\n')}\n}`;
}
