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
  /** identificadores das coleções (rdf:about), para montar a hierarquia */
  collectionKeys: string[];
  pdfPath?: string;
  /** números dos anexos ("#item_123" → "123"), para achar files/123/*.pdf */
  attachmentIds: string[];
}

const kids = (el: Element, ns: string, local: string) =>
  Array.from(el.children).filter((c) => c.namespaceURI === ns && c.localName === local);
const kid = (el: Element, ns: string, local: string) => kids(el, ns, local)[0];
const txt = (el: Element | undefined, ns: string, local: string) => (el ? kid(el, ns, local)?.textContent?.trim() ?? '' : '');
const about = (el: Element) => el.getAttributeNS(NS.rdf, 'about') || '';
const resource = (el: Element | undefined) => el?.getAttributeNS(NS.rdf, 'resource') || '';

const safeDecode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

export interface ZoteroCollection {
  key: string;
  name: string;
  parentKey?: string;
  items: string[];
}

function parseCollectionsFromDoc(doc: Document): ZoteroCollection[] {
  const els = Array.from(doc.getElementsByTagNameNS(NS.z, 'Collection'));
  const cols = els.map((el, i) => ({ el, key: about(el) || `#collection_anon_${i}`, name: txt(el, NS.dc, 'title') || 'Sem título' }));
  const isCol = new Set(cols.map((c) => c.key));
  const out: ZoteroCollection[] = cols.map((c) => ({ key: c.key, name: c.name, items: [] }));
  const byKey = new Map(out.map((c) => [c.key, c]));
  for (const c of cols) {
    for (const part of kids(c.el, NS.dcterms, 'hasPart')) {
      const inner = part.firstElementChild;
      const ref = inner ? about(inner) : resource(part);
      if (!ref) continue;
      if (isCol.has(ref)) byKey.get(ref)!.parentKey = c.key;
      else byKey.get(c.key)!.items.push(ref);
    }
  }
  return out;
}

/** Coleções do Zotero com a relação pai → filho. */
export function parseZoteroCollections(xml: string): ZoteroCollection[] {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror')) return [];
  return parseCollectionsFromDoc(doc);
}

export function parseZoteroRdf(xml: string): ZoteroItem[] {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('Arquivo RDF inválido.');
  const rootEl = doc.documentElement;
  const byAbout = new Map<string, Element>();
  for (const el of Array.from(rootEl.getElementsByTagName('*'))) {
    const a = about(el);
    if (a && !byAbout.has(a)) byAbout.set(a, el);
  }

  // coleções → itens
  const collectionsOf = new Map<string, string[]>();
  const collectionKeysOf = new Map<string, string[]>();
  for (const col of parseCollectionsFromDoc(doc)) {
    for (const r of col.items) {
      collectionsOf.set(r, [...(collectionsOf.get(r) || []), col.name]);
      collectionKeysOf.set(r, [...(collectionKeysOf.get(r) || []), col.key]);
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
    const attachmentIds: string[] = [];
    for (const l of kids(el, NS.link, 'link')) {
      // o anexo pode vir por referência (<link:link rdf:resource="#item_1"/>) ou embutido (<link:link><z:Attachment …>)
      const inner = l.firstElementChild ?? undefined;
      const ref = inner ? about(inner) : resource(l);
      const num = ref.match(/item_(\d+)/)?.[1];
      if (num) attachmentIds.push(num);
      const att = inner ?? byAbout.get(ref);
      if (!att || pdfPath) continue;
      const type = txt(att, NS.link, 'type');
      const res = resource(kid(att, NS.rdf, 'resource'));
      if (res && (type === 'application/pdf' || res.toLowerCase().endsWith('.pdf'))) {
        pdfPath = safeDecode(res.replace(/^file:\/\//, ''));
      }
    }

    // último recurso: qualquer anexo PDF descrito dentro do próprio item
    if (!pdfPath) {
      for (const att of Array.from(el.getElementsByTagNameNS(NS.z, 'Attachment'))) {
        const res = resource(kid(att, NS.rdf, 'resource'));
        const num = about(att).match(/item_(\d+)/)?.[1];
        if (num && !attachmentIds.includes(num)) attachmentIds.push(num);
        if (res && (txt(att, NS.link, 'type') === 'application/pdf' || res.toLowerCase().endsWith('.pdf'))) {
          pdfPath = safeDecode(res.replace(/^file:\/\//, ''));
          break;
        }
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
      collectionKeys: collectionKeysOf.get(ref) || [],
      pdfPath,
      attachmentIds,
    });
  }
  return items;
}

/** De onde vêm o RDF e os PDFs: uma pasta aberta pelo seletor ou uma lista de arquivos. */
export interface PdfEntry {
  /** caminho relativo à pasta do .rdf, ex.: files/123/Artigo.pdf */
  path: string;
  get(): Promise<File>;
}

export interface ZoteroSource {
  xml: string;
  rdfName: string;
  /** todos os PDFs disponíveis (pasta do .rdf e subpastas, ou arquivos escolhidos) */
  pdfs(): Promise<PdfEntry[]>;
}

const nfc = (s: string) => s.normalize('NFC');
const baseName = (p: string) => p.split('/').pop() || '';

/** Liga o item ao PDF: caminho exato → nome do arquivo → pasta files/<n° do anexo>/. */
export function resolvePdf(item: ZoteroItem, pdfs: PdfEntry[]): PdfEntry | undefined {
  if (item.pdfPath) {
    const want = nfc(item.pdfPath.replace(/^\.?\//, ''));
    const exact = pdfs.find((p) => nfc(p.path) === want || nfc(p.path).endsWith('/' + want));
    if (exact) return exact;
    const name = nfc(baseName(want));
    const sameName = pdfs.filter((p) => nfc(baseName(p.path)) === name);
    if (sameName.length === 1) return sameName[0];
    const dirNum = want.match(/files\/(\d+)\//)?.[1];
    const inDir = sameName.find((p) => dirNum && p.path.includes(`files/${dirNum}/`));
    if (inDir) return inDir;
  }
  for (const id of item.attachmentIds) {
    const inDir = pdfs.find((p) => p.path.includes(`files/${id}/`));
    if (inDir) return inDir;
  }
  return undefined;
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
  let cache: PdfEntry[] | null = null;
  const walk = async (dir: FileSystemDirectoryHandle, prefix: string, out: PdfEntry[], depth: number) => {
    for await (const [name, h] of dir.entries()) {
      if (h.kind === 'file' && name.toLowerCase().endsWith('.pdf')) {
        const fh = h as FileSystemFileHandle;
        out.push({ path: prefix + name, get: () => fh.getFile() });
      } else if (h.kind === 'directory' && depth < 4 && !name.startsWith('.')) {
        await walk(h as FileSystemDirectoryHandle, `${prefix}${name}/`, out, depth + 1);
      }
    }
  };
  return {
    xml: await found.file.text(),
    rdfName: found.file.name,
    pdfs: async () => {
      if (!cache) {
        cache = [];
        await walk(found.dir, '', cache, 0);
      }
      return cache;
    },
  };
}

/** Arquivos escolhidos por <input> (pasta inteira ou o .rdf + PDFs soltos). */
export async function sourceFromFiles(files: File[]): Promise<ZoteroSource | null> {
  const rel = (f: File) => f.webkitRelativePath || f.name;
  const rdf = files.find((f) => f.name.toLowerCase().endsWith('.rdf'));
  if (!rdf) return null;
  const base = rel(rdf).split('/').slice(0, -1).join('/');
  const entries: PdfEntry[] = files
    .filter((f) => f.name.toLowerCase().endsWith('.pdf'))
    .map((f) => {
      const r = rel(f);
      return { path: base && r.startsWith(base + '/') ? r.slice(base.length + 1) : r, get: async () => f };
    });
  return { xml: await rdf.text(), rdfName: rdf.name, pdfs: async () => entries };
}
