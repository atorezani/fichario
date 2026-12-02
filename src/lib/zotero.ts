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

/** De onde vêm o RDF e os PDFs: uma pasta aberta pelo seletor ou uma lista de arquivos. */
export interface ZoteroSource {
  xml: string;
  rdfName: string;
  getFile(path: string): Promise<File>;
}

async function findRdfIn(dir: FileSystemDirectoryHandle, depth: number): Promise<{ file: File; dir: FileSystemDirectoryHandle } | null> {
  const subdirs: FileSystemDirectoryHandle[] = [];
  for await (const [name, h] of dir.entries()) {
    if (h.kind === 'file' && name.toLowerCase().endsWith('.rdf')) return { file: await (h as FileSystemFileHandle).getFile(), dir };
    if (h.kind === 'directory' && name !== 'files' && !name.startsWith('.')) subdirs.push(h as FileSystemDirectoryHandle);
  }
  if (depth < 2) {
    for (const sub of subdirs) {
      const r = await findRdfIn(sub, depth + 1);
      if (r) return r;
    }
  }
  return null;
}

/** Procura o .rdf na pasta escolhida ou em até duas subpastas abaixo dela. */
export async function sourceFromDirectory(dir: FileSystemDirectoryHandle): Promise<ZoteroSource | null> {
  const found = await findRdfIn(dir, 0);
  if (!found) return null;
  return {
    xml: await found.file.text(),
    rdfName: found.file.name,
    getFile: async (path) => {
      const parts = path.split('/').filter(Boolean);
      let cur = found.dir;
      for (const p of parts.slice(0, -1)) cur = await cur.getDirectoryHandle(p);
      return await (await cur.getFileHandle(parts[parts.length - 1])).getFile();
    },
  };
}

/** Arquivos escolhidos por <input> (pasta inteira ou o .rdf + PDFs soltos). */
export async function sourceFromFiles(files: File[]): Promise<ZoteroSource | null> {
  const rel = (f: File) => f.webkitRelativePath || f.name;
  const rdf = files.find((f) => f.name.toLowerCase().endsWith('.rdf'));
  if (!rdf) return null;
  const base = rel(rdf).split('/').slice(0, -1).join('/');
  const byPath = new Map(files.map((f) => [rel(f), f]));
  const byName = new Map(files.map((f) => [f.name, f]));
  return {
    xml: await rdf.text(),
    rdfName: rdf.name,
    getFile: async (path) => {
      const f = byPath.get(base ? `${base}/${path}` : path) ?? byName.get(path.split('/').pop() || '');
      if (!f) throw new Error('PDF não encontrado: ' + path);
      return f;
    },
  };
}
