import type { Author } from './types';
import { cleanDoi } from './util';

const NS = {
  rdf: 'http://www.w3.org/1999/02/22-rdf-syntax-ns#',
  z: 'http://www.zotero.org/namespaces/export#',
  dc: 'http://purl.org/dc/elements/1.1/',
  dcterms: 'http://purl.org/dc/terms/',
  bib: 'http://purl.org/net/biblio#',
  foaf: 'http://xmlns.com/foaf/0.1/',
  link: 'http://purl.org/rss/1.0/modules/link/',
  prism: 'http://prismstandard.org/namespaces/1.2/basic/',
};

export interface ZoteroItem {
  ref: string;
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
  tags: string[];
  collections: string[];
  pdfPath?: string;
}

const kids = (el: Element, ns: string, local: string) =>
  Array.from(el.children).filter((c) => c.namespaceURI === ns && c.localName === local);
const kid = (el: Element, ns: string, local: string) => kids(el, ns, local)[0];
const txt = (el: Element | undefined, ns: string, local: string) => (el ? kid(el, ns, local)?.textContent?.trim() ?? '' : '');
const about = (el: Element) => el.getAttributeNS(NS.rdf, 'about') || '';
const resource = (el: Element | undefined) => el?.getAttributeNS(NS.rdf, 'resource') || '';

export function parseZoteroRdf(xml: string): ZoteroItem[] {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('Arquivo RDF inválido.');
  const rootEl = doc.documentElement;
  const byAbout = new Map<string, Element>();
  for (const el of Array.from(rootEl.children)) {
    const a = about(el);
    if (a) byAbout.set(a, el);
  }

  // coleções → itens
  const collectionsOf = new Map<string, string[]>();
  for (const col of Array.from(rootEl.children).filter((c) => c.namespaceURI === NS.z && c.localName === 'Collection')) {
    const name = txt(col, NS.dc, 'title');
    for (const part of kids(col, NS.dcterms, 'hasPart')) {
      const r = resource(part);
      collectionsOf.set(r, [...(collectionsOf.get(r) || []), name]);
    }
  }

  const items: ZoteroItem[] = [];
  for (const el of Array.from(rootEl.children)) {
    const itemType = txt(el, NS.z, 'itemType');
    if (!itemType || itemType === 'attachment' || itemType === 'note') continue;
    const ref = about(el);

    // periódico (inline ou por referência)
    let journalEl: Element | undefined;
    const partOf = kid(el, NS.dcterms, 'isPartOf');
    if (partOf) journalEl = partOf.firstElementChild ?? byAbout.get(resource(partOf));

    const authors: Author[] = [];
    const authorsEl = kid(el, NS.bib, 'authors');
    if (authorsEl) {
      for (const p of Array.from(authorsEl.getElementsByTagNameNS(NS.foaf, 'Person'))) {
        const family = txt(p, NS.foaf, 'surname');
        const given = txt(p, NS.foaf, 'givenName');
        if (family || given) authors.push({ family: family || given, given: family ? given : '' });
      }
    }

    let doi = '';
    let url = '';
    for (const idEl of kids(el, NS.dc, 'identifier')) {
      const t = idEl.textContent?.trim() || '';
      const uri = idEl.getElementsByTagNameNS(NS.rdf, 'value')[0]?.textContent?.trim();
      if (uri) url = uri;
      if (!doi) doi = cleanDoi(t);
    }
    if (!doi && journalEl) for (const idEl of kids(journalEl, NS.dc, 'identifier')) doi = doi || cleanDoi(idEl.textContent || '');
    if (!doi) doi = cleanDoi(ref);
    if (!doi) doi = cleanDoi(txt(el, NS.z, 'extra') || '');

    const tags: string[] = [];
    for (const s of kids(el, NS.dc, 'subject')) {
      const v = s.getElementsByTagNameNS(NS.rdf, 'value')[0]?.textContent ?? s.textContent;
      const isAuto = s.getElementsByTagNameNS(NS.z, 'AutomaticTag').length > 0;
      if (v?.trim() && !isAuto) tags.push(v.trim());
    }

    let pdfPath: string | undefined;
    for (const l of kids(el, NS.link, 'link')) {
      const att = byAbout.get(resource(l));
      if (!att) continue;
      const type = txt(att, NS.link, 'type');
      const res = resource(kid(att, NS.rdf, 'resource'));
      if (res && (type === 'application/pdf' || res.toLowerCase().endsWith('.pdf'))) {
        pdfPath = decodeURIComponent(res);
        break;
      }
    }

    const date = txt(el, NS.dc, 'date');
    items.push({
      ref,
      title: txt(el, NS.dc, 'title'),
      authors,
      year: date.match(/\d{4}/)?.[0] ?? '',
      journal: txt(journalEl, NS.dc, 'title'),
      volume: txt(journalEl, NS.prism, 'volume'),
      issue: txt(journalEl, NS.prism, 'number'),
      pages: txt(el, NS.bib, 'pages'),
      doi: doi.toLowerCase(),
      url,
      abstract: txt(el, NS.dcterms, 'abstract'),
      tags,
      collections: collectionsOf.get(ref) || [],
      pdfPath,
    });
  }
  return items;
}

export async function findRdf(dir: FileSystemDirectoryHandle) {
  for await (const [name, h] of dir.entries()) {
    if (h.kind === 'file' && name.toLowerCase().endsWith('.rdf')) {
      return await (await (h as FileSystemFileHandle).getFile()).text();
    }
  }
  return null;
}

export async function readRelativeFile(dir: FileSystemDirectoryHandle, path: string) {
  const parts = path.split('/').filter(Boolean);
  let cur: FileSystemDirectoryHandle = dir;
  for (const p of parts.slice(0, -1)) cur = await cur.getDirectoryHandle(p);
  const fh = await cur.getFileHandle(parts[parts.length - 1]);
  return await fh.getFile();
}
