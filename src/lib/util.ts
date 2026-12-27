import type { Article, Author, Library } from './types';

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export const nowIso = () => new Date().toISOString();

export const today = () => toDateKey(new Date());

export function toDateKey(d: Date) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDays(dateKey: string, days: number) {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  return toDateKey(dt);
}

export function formatDate(iso?: string) {
  if (!iso) return '';
  const d = iso.length === 10 ? new Date(iso + 'T12:00:00') : new Date(iso);
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function timeAgo(iso: string) {
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return 'agora';
  if (diff < 3600) return `há ${Math.floor(diff / 60)} min`;
  if (diff < 86400) return `há ${Math.floor(diff / 3600)} h`;
  const days = Math.floor(diff / 86400);
  if (days < 30) return `há ${days} dia${days > 1 ? 's' : ''}`;
  return formatDate(iso);
}

export const normalize = (s: string) =>
  plain(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

export function shortAuthors(authors: Author[]) {
  if (!authors.length) return 'Autor desconhecido';
  const names = authors.map((a) => `${a.family}${a.given ? ', ' + initials(a.given, false) : ''}`);
  if (names.length > 3) return `${names.slice(0, 3).join('; ')} et al.`;
  return names.join('; ');
}

export function initials(given: string, withSpace = true) {
  return given
    .split(/\s+/)
    .filter(Boolean)
    .map((part) =>
      part
        .split('-')
        .map((p) => (p ? p[0].toUpperCase() + '.' : ''))
        .join('-'),
    )
    .join(withSpace ? ' ' : '');
}

export function cleanDoi(input: string) {
  if (!input) return '';
  const m = input.match(/10\.\d{4,9}\/[^\s"<>]+/i);
  if (!m) return '';
  return m[0].replace(/[.,;)\]]+$/, '');
}

export function snippet(text: string, query: string, radius = 70) {
  const n = normalize(text);
  const q = normalize(query);
  const i = n.indexOf(q);
  if (i < 0) return text.slice(0, radius * 2);
  const start = Math.max(0, i - radius);
  const end = Math.min(text.length, i + q.length + radius);
  return { pre: (start > 0 ? '…' : '') + text.slice(start, i), hit: text.slice(i, i + q.length), post: text.slice(i + q.length, end) + (end < text.length ? '…' : '') };
}

const STOP = new Set(
  'the of and in a an to for on with by from as at is are its into via using under between within study analysis based data new de da do das dos e em para com por uma um na no nas nos o os as sobre'.split(' '),
);

function words(a: Article) {
  return new Set(
    normalize(a.title + ' ' + (a.fichamento.tema || ''))
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 3 && !STOP.has(w)),
  );
}

/** Sugere artigos relacionados por temas em comum e palavras do título/tema. */
export function suggestRelated(lib: Library, article: Article, limit = 6) {
  const connected = new Set(
    lib.connections.filter((c) => c.from === article.id || c.to === article.id).map((c) => (c.from === article.id ? c.to : c.from)),
  );
  const myWords = words(article);
  const myThemes = new Set(article.themeIds);
  const myProjects = new Set(article.projectIds);
  return lib.articles
    .filter((a) => a.id !== article.id && !connected.has(a.id))
    .map((a) => {
      const sharedThemes = a.themeIds.filter((t) => myThemes.has(t));
      const sharedProjects = a.projectIds.filter((p) => myProjects.has(p));
      const w = words(a);
      const sharedWords = [...w].filter((x) => myWords.has(x));
      const score = sharedThemes.length * 3 + sharedProjects.length * 1 + sharedWords.length * 1.2;
      return { article: a, score, sharedThemes, sharedWords };
    })
    .filter((x) => x.score >= 2)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/** Páginas do texto principal (sem as referências). */
export const textPages = (a: Article) => a.textEndPage || a.numPages || 0;

/** Páginas do texto principal efetivamente lidas. */
export const readTextPages = (a: Article) => {
  const n = textPages(a);
  return new Set((a.readPages || []).filter((p) => p >= 1 && p <= n)).size;
};

/** Fração do texto lida — só conta páginas que ficaram na tela tempo suficiente. Nunca vira 100% sozinha por causa do status. */
export function progressOf(a: Article) {
  const n = textPages(a);
  return n ? Math.min(1, readTextPages(a) / n) : 0;
}

export function formatDuration(sec?: number) {
  const s = Math.round(sec || 0);
  if (s < 60) return s ? `${s} s` : '0 min';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;
}

export function fichamentoCompletion(a: Article) {
  const keys = ['tema', 'objetivo', 'baseTeorica', 'contexto', 'achados', 'contribuicoes', 'futuras', 'continuidade'] as const;
  return keys.filter((k) => (a.fichamento[k] || '').trim()).length / keys.length;
}

const ACCESSION_PATTERNS: { re: RegExp; url: (id: string) => string; db: string }[] = [
  { re: /\b(PRJ(?:NA|EB|DB)\d+)\b/g, url: (id) => `https://www.ncbi.nlm.nih.gov/bioproject/${id}`, db: 'BioProject' },
  { re: /\b([SED]R[RXPS]\d{5,})\b/g, url: (id) => `https://www.ebi.ac.uk/ena/browser/view/${id}`, db: 'SRA/ENA' },
  { re: /\b(SAM(?:N|EA|D)\d+)\b/g, url: (id) => `https://www.ncbi.nlm.nih.gov/biosample/${id}`, db: 'BioSample' },
  { re: /\b(GSE\d+)\b/g, url: (id) => `https://www.ncbi.nlm.nih.gov/geo/query/acc.cgi?acc=${id}`, db: 'GEO' },
  { re: /\b(GC[AF]_\d{9}\.\d+)\b/g, url: (id) => `https://www.ncbi.nlm.nih.gov/datasets/genome/${id}/`, db: 'Assembly' },
];

export function findAccessions(text: string) {
  const out: { id: string; url: string; db: string }[] = [];
  const seen = new Set<string>();
  for (const p of ACCESSION_PATTERNS) {
    for (const m of (text || '').matchAll(p.re)) {
      if (!seen.has(m[1])) {
        seen.add(m[1]);
        out.push({ id: m[1], url: p.url(m[1]), db: p.db });
      }
    }
  }
  return out;
}

/* ---------- títulos com itálico (<i>Aedes aegypti</i>) ---------- */

const ENT: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ' };

/** Texto puro, sem marcação HTML (para busca, ordenação, listas e BibTeX). */
export const plain = (s: string) =>
  (s || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (m) => ENT[m])
    .replace(/\s+/g, ' ')
    .trim();

/** HTML seguro: escapa tudo e mantém apenas itálico, negrito, sobrescrito e subscrito. */
export function inlineHtml(s: string) {
  const esc = plainEntities(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return esc
    .replace(/&lt;(\/?)(?:i|em)(?:\s[^&]*)?&gt;/gi, '<$1i>')
    .replace(/&lt;(\/?)(?:b|strong)(?:\s[^&]*)?&gt;/gi, '<$1b>')
    .replace(/&lt;(\/?)(sup|sub)(?:\s[^&]*)?&gt;/gi, '<$1$2>')
    .replace(/&lt;\/?[a-z][^&]*&gt;/gi, '');
}

const plainEntities = (s: string) => s.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (m) => ENT[m]);

/** Todos os DOIs de um texto (lista, referências coladas, links doi.org…), sem repetir. */
export function findDois(text: string): string[] {
  const out = new Map<string, string>();
  for (const m of text.replace(/doi\.org\/\s+/gi, 'doi.org/').matchAll(/10\.\d{4,9}\/[^\s"<>,;]+/gi)) {
    const d = m[0].replace(/[.,;)\]]+$/, '');
    if (!out.has(d.toLowerCase())) out.set(d.toLowerCase(), d);
  }
  return [...out.values()];
}
