import { get, set, del } from 'idb-keyval';
import { LEGACY_DATA_FIELDS, emptyLibrary, type Library } from './types';
import { today } from './util';
import { migrateProjectHierarchy } from './groups';
import { DriveLibrary, forgetDriveFolder, disconnectGoogle, AuthNeeded, DriveError, type DriveFile } from './drive';

const DATA_FILE = 'fichario.json';
const PDF_DIR = 'pdfs';
const BACKUP_DIR = 'backups';
const HANDLE_KEY = 'fichario-root';
const MODE_KEY = 'fichario-modo';

/**
 * Onde a biblioteca mora:
 *  - 'local': uma pasta do computador (File System Access API, só Chrome/Edge no computador)
 *  - 'drive': a pasta "Fichário" no Google Drive (qualquer navegador, inclusive tablet e celular)
 *  - 'opfs' : armazenamento de teste do navegador (`?opfs`)
 */
export type Mode = 'local' | 'drive' | 'opfs';

const useOpfs = () => new URLSearchParams(location.search).has('opfs');
export const fsSupported = () => typeof window !== 'undefined' && 'showDirectoryPicker' in window;

function savedMode(): 'local' | 'drive' | null {
  try {
    const m = localStorage.getItem(MODE_KEY);
    return m === 'drive' || m === 'local' ? m : null;
  } catch {
    return null;
  }
}
function setMode(m: 'local' | 'drive') {
  try {
    localStorage.setItem(MODE_KEY, m);
  } catch {
    /* ignora */
  }
}

let mode: Mode = 'local';
let root: FileSystemDirectoryHandle | null = null;
let drive: DriveLibrary | null = null;

export const storageMode = () => mode;
export const libraryName = () => (mode === 'drive' ? 'Google Drive' : root?.name ?? '');
export const driveFolderUrl = () => drive?.folderUrl ?? '';

/* ---------------- abertura ---------------- */

export async function pickLibraryFolder() {
  const handle = await window.showDirectoryPicker({ id: 'fichario', mode: 'readwrite' });
  root = handle;
  mode = 'local';
  await set(HANDLE_KEY, handle);
  setMode('local');
  return handle;
}

export type RestoreState = { status: 'none' } | { status: 'ready' } | { status: 'needs-permission'; name: string } | { status: 'drive' };

export async function restoreLibrary(): Promise<RestoreState> {
  if (useOpfs()) {
    mode = 'opfs';
    root = await navigator.storage.getDirectory();
    return { status: 'ready' };
  }
  if (savedMode() === 'drive' || new URLSearchParams(location.search).has('drivemock')) {
    mode = 'drive';
    return { status: 'drive' };
  }
  if (!fsSupported()) return { status: 'none' };
  const handle = (await get(HANDLE_KEY)) as FileSystemDirectoryHandle | undefined;
  if (!handle) return { status: 'none' };
  root = handle;
  mode = 'local';
  const perm = await handle.queryPermission({ mode: 'readwrite' });
  if (perm === 'granted') return { status: 'ready' };
  return { status: 'needs-permission', name: handle.name };
}

export async function requestPermission() {
  if (!root) return false;
  return (await root.requestPermission({ mode: 'readwrite' })) === 'granted';
}

export async function forgetLibrary() {
  root = null;
  await del(HANDLE_KEY);
}

/** Passa a usar o Google Drive (o login já deve ter sido feito). */
export async function openDrive() {
  drive = new DriveLibrary();
  await drive.open(true);
  mode = 'drive';
  setMode('drive');
}

/** Sai do Google Drive neste aparelho (os arquivos continuam no Drive). */
export function leaveDrive() {
  void del(LIB_CACHE);
  void del(BASE_KEY);
  disconnectGoogle();
  forgetDriveFolder();
  setMode('local');
  drive = null;
}

/* ---------------- leitura e escrita genéricas ---------------- */

async function localDir(dir: string | null, create: boolean) {
  if (!root) throw new Error('Nenhuma pasta selecionada');
  return dir ? root.getDirectoryHandle(dir, { create }) : root;
}

async function localWrite(d: FileSystemDirectoryHandle, name: string, data: Blob | string | ArrayBuffer) {
  const fh = await d.getFileHandle(name, { create: true });
  const w = await fh.createWritable();
  await w.write(data);
  await w.close();
}

const toBlob = (data: Blob | string | ArrayBuffer, type: string) => (data instanceof Blob ? data : new Blob([data], { type }));

/** Abre a pasta do Drive na primeira vez que for preciso (com a biblioteca aberta da cópia offline, só quando houver internet). */
async function dv(): Promise<DriveLibrary> {
  if (!drive) {
    const d = new DriveLibrary();
    await d.open(true);
    drive = d;
  }
  return drive;
}

async function writeAny(dir: string | null, name: string, data: Blob | string | ArrayBuffer, type: string) {
  if (mode === 'drive') return void (await (await dv()).write(dir, name, toBlob(data, type), type));
  await localWrite(await localDir(dir, true), name, data);
}

async function listAny(dir: string): Promise<string[]> {
  if (mode === 'drive') return [...(await (await dv()).entries(dir)).keys()];
  const names: string[] = [];
  try {
    const d = await localDir(dir, false);
    for await (const [name] of d.entries()) names.push(name);
  } catch {
    /* pasta ainda não existe */
  }
  return names;
}

async function removeAny(dir: string, name: string) {
  if (mode === 'drive') return (await dv()).trash(dir, name);
  try {
    await (await localDir(dir, false)).removeEntry(name);
  } catch {
    /* já não existe */
  }
}

/* ---------------- a biblioteca (fichario.json) ---------------- */

/** Outro aparelho gravou a biblioteca depois que ela foi aberta aqui. */
export class ConflictError extends Error {
  constructor() {
    super('A biblioteca foi alterada em outro aparelho.');
    this.name = 'ConflictError';
  }
}

/** Versão do fichario.json que este aparelho conhece (só no Drive). */
let knownVersion = '';

/* ---- cópia da biblioteca neste aparelho (modo Drive): abre e salva mesmo sem internet ---- */

const LIB_CACHE = 'biblioteca-offline';
interface LibCache {
  json: string;
  version: string;
  /** há mudanças feitas aqui que ainda não chegaram ao Drive */
  pending: boolean;
}

async function cacheLib(json: string, pending: boolean) {
  try {
    await set(LIB_CACHE, { json, version: knownVersion, pending } satisfies LibCache);
  } catch (e) {
    console.warn('Falha ao guardar a cópia offline', e);
  }
}

/**
 * Grava só a cópia deste aparelho, marcada como pendente (modo Drive). Funciona sempre:
 * sem internet, com a conexão do Google expirada ou durante um conflito.
 */
export async function saveLocalCopy(lib: Library) {
  if (mode !== 'drive') return;
  await cacheLib(JSON.stringify(lib, null, 1), true);
}

/** Biblioteca guardada neste aparelho (modo Drive). Restaura também a versão conhecida do Drive. */
export async function readCachedLibrary(): Promise<{ lib: Library; pending: boolean } | null> {
  try {
    const c = (await get(LIB_CACHE)) as LibCache | undefined;
    if (!c?.json) return null;
    knownVersion = c.version;
    return { lib: parseLibrary(c.json).lib, pending: c.pending };
  } catch {
    return null;
  }
}

/* ---- base comum: a última versão sincronizada, usada para juntar as mudanças de dois aparelhos ---- */
const BASE_KEY = 'biblioteca-base';
async function saveBase(json: string) {
  try {
    await set(BASE_KEY, json);
  } catch {
    /* sem base, a junção só não exclui nada */
  }
}
export async function readBase(): Promise<Library | null> {
  try {
    const j = (await get(BASE_KEY)) as string | undefined;
    return j ? parseLibrary(j).lib : null;
  } catch {
    return null;
  }
}

/** Lê a versão atual do Drive sem adotá-la (para juntar com a deste aparelho). */
export async function fetchRemote(): Promise<{ lib: Library; txt: string; version: string } | null> {
  const d = await dv();
  const f = (await d.entries(null, true)).get(DATA_FILE);
  if (!f) return null;
  const txt = await (await d.read(f)).text();
  return { lib: parseLibrary(txt).lib, txt, version: f.modifiedTime };
}

/** Passa a usar a versão do Drive como está (nada a enviar daqui). */
export async function adoptRemote(txt: string, version: string) {
  knownVersion = version;
  await cacheLib(txt, false);
  await saveBase(txt);
}

async function readData(): Promise<string | null> {
  if (mode === 'drive') {
    const d = await dv();
    const f = (await d.entries(null, true)).get(DATA_FILE);
    if (!f) return null;
    const txt = await (await d.read(f)).text();
    knownVersion = f.modifiedTime;
    await cacheLib(txt, false);
    await saveBase(txt);
    return txt;
  }
  try {
    const fh = await (await localDir(null, false)).getFileHandle(DATA_FILE);
    return await (await fh.getFile()).text();
  } catch {
    return null;
  }
}

export function parseLibrary(txt: string) {
  const parsed = JSON.parse(txt);
  const lib: Library = { ...emptyLibrary(), ...parsed, settings: { ...emptyLibrary().settings, ...(parsed.settings || {}) } };
  // versões antigas: "Lendo" era marcado só por abrir o PDF e "Lido" era manual
  lib.articles = lib.articles.map((a) => {
    const st = a.status as string;
    if (st === 'lendo') a = { ...a, status: 'para-ler' };
    if (st === 'lido') a = { ...a, status: 'concluido' };
    // plataforma e genoma de referência agora fazem parte de "Obtenção dos dados"
    if (LEGACY_DATA_FIELDS.some((f) => a.checklist[f.key] !== undefined)) {
      const ck = { ...a.checklist };
      const parts = [ck.dados?.trim()].filter(Boolean) as string[];
      for (const f of LEGACY_DATA_FIELDS) {
        const v = ck[f.key]?.trim();
        if (v) parts.push(`${f.label}: ${v}`);
        delete ck[f.key];
      }
      ck.dados = parts.join('\n');
      a = { ...a, checklist: ck };
    }
    return a;
  });
  // notas antigas tinham só "categoria": viram tipo de pensamento + parte do artigo
  let notesChanged = false;
  lib.articles = lib.articles.map((a) => {
    if (!a.notes.some((n) => !n.kind)) return a;
    notesChanged = true;
    return {
      ...a,
      notes: a.notes.map((n) => {
        if (n.kind) return n;
        const { category, ...rest } = n;
        const part = category === 'trecho' || category === 'conceito' || category === 'metodo' || category === 'resultado' ? category : undefined;
        return { ...rest, kind: category === 'ideia' ? 'ideia' : 'observacao', ...(part ? { part } : {}) };
      }),
    };
  });
  const hier = migrateProjectHierarchy(lib);
  const migrated = hier !== lib || notesChanged ? { ...hier } : lib;
  return { lib: migrated, changed: migrated !== lib };
}

export async function loadLibrary(): Promise<Library> {
  const txt = await readData();
  if (!txt) {
    const lib = emptyLibrary();
    await saveLibrary(lib);
    return lib;
  }
  const { lib, changed } = parseLibrary(txt);
  if (changed) {
    // guarda uma cópia do arquivo como estava antes da reorganização e grava no formato novo
    try {
      await writeAny(BACKUP_DIR, `fichario-antes-de-projetos-e-temas-${today()}.json`, txt, 'application/json');
    } catch (e) {
      console.warn('Falha ao gravar a cópia anterior', e);
    }
    await saveLibrary(lib);
  }
  return lib;
}

let lastBackupDay = '';

export async function saveLibrary(lib: Library, opts: { force?: boolean; expectedVersion?: string } = {}) {
  if (mode !== 'drive' && !root) return;
  const json = JSON.stringify(lib, null, 1);
  if (mode === 'drive') {
    // primeiro neste aparelho (vale mesmo sem internet), depois no Drive
    await cacheLib(json, true);
    const d = await dv();
    const current = await d.find(null, DATA_FILE);
    const expected = opts.expectedVersion ?? knownVersion;
    if (current && expected && !opts.force) {
      const m = await d.meta(current.id);
      if (m.modifiedTime !== expected) throw new ConflictError();
    }
    const f = await d.write(null, DATA_FILE, new Blob([json], { type: 'application/json' }), 'application/json');
    knownVersion = f.modifiedTime;
    await cacheLib(json, false);
    await saveBase(json);
    void syncPendingPdfs();
  } else {
    await writeAny(null, DATA_FILE, json, 'application/json');
  }
  // um backup por dia, mantendo os 14 mais recentes
  const day = today();
  if (lastBackupDay !== day) {
    lastBackupDay = day;
    try {
      await writeAny(BACKUP_DIR, `fichario-${day}.json`, json, 'application/json');
      const names = (await listAny(BACKUP_DIR)).filter((n) => /^fichario-\d{4}-\d\d-\d\d\.json$/.test(n)).sort();
      for (const old of names.slice(0, Math.max(0, names.length - 14))) await removeAny(BACKUP_DIR, old);
    } catch (e) {
      console.warn('Falha ao gravar backup', e);
    }
  }
}

/** Backups disponíveis (mais recentes primeiro). */
export async function listBackups(): Promise<string[]> {
  if (mode === 'drive') return [...(await (await dv()).entries(BACKUP_DIR, true)).keys()].filter((n) => n.endsWith('.json')).sort().reverse();
  return (await listAny(BACKUP_DIR)).filter((n) => n.endsWith('.json')).sort().reverse();
}

export async function readBackup(name: string): Promise<Library> {
  let txt: string;
  if (mode === 'drive') {
    const d = await dv();
    const f = await d.find(BACKUP_DIR, name);
    if (!f) throw new Error('Backup não encontrado');
    txt = await (await d.read(f)).text();
  } else {
    const fh = await (await localDir(BACKUP_DIR, false)).getFileHandle(name);
    txt = await (await fh.getFile()).text();
  }
  return parseLibrary(txt).lib;
}

/** Guarda nos backups a versão desta tela antes de descartá-la (conflito entre aparelhos). */
export async function saveConflictCopy(lib: Library) {
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  await writeAny(BACKUP_DIR, `fichario-conflito-${stamp}.json`, JSON.stringify(lib, null, 1), 'application/json');
}

/** No Drive: a biblioteca foi gravada por outro aparelho desde a última leitura/gravação daqui? */
export async function remoteChanged(): Promise<boolean> {
  if (mode !== 'drive' || !knownVersion) return false;
  const d = await dv();
  const f = await d.find(null, DATA_FILE);
  if (!f) return false;
  return (await d.meta(f.id)).modifiedTime !== knownVersion;
}

/* ---------------- PDFs ---------------- */

const CACHE_INDEX = 'pdf-cache-index';
const PINNED = 'pdf-fixos'; // baixados de propósito para ler offline: nunca saem do cache sozinhos
const PENDING = 'pdf-pendentes'; // anexados sem internet: ainda não estão no Drive
const CACHE_MAX = 40;

interface PdfCache {
  version: string;
  data: ArrayBuffer;
}

const getList = async (k: string) => ((await get(k)) as string[] | undefined) ?? [];

/** No Drive, os PDFs abertos ficam guardados neste aparelho: abrem rápido e funcionam sem internet. */
async function cachePut(name: string, version: string, data: ArrayBuffer) {
  try {
    await set(`pdf:${name}`, { version, data } satisfies PdfCache);
    const keep = new Set([...(await getList(PINNED)), ...(await getList(PENDING))]);
    const idx = (await getList(CACHE_INDEX)).filter((n) => n !== name);
    idx.unshift(name);
    const free = idx.filter((n) => !keep.has(n));
    for (const old of free.slice(CACHE_MAX)) {
      await del(`pdf:${old}`);
      idx.splice(idx.indexOf(old), 1);
    }
    await set(CACHE_INDEX, idx);
  } catch {
    /* sem espaço: segue sem cache */
  }
}

async function cacheGet(name: string): Promise<PdfCache | undefined> {
  try {
    return (await get(`pdf:${name}`)) as PdfCache | undefined;
  } catch {
    return undefined;
  }
}

const isNetworkish = (e: unknown) => e instanceof DriveError || e instanceof AuthNeeded || e instanceof TypeError;

export async function savePdf(fileName: string, data: Blob | ArrayBuffer) {
  if (mode === 'drive') {
    const blob = toBlob(data, 'application/pdf');
    const buf = await blob.arrayBuffer();
    // guarda aqui primeiro: o PDF fica disponível mesmo se o envio falhar (sem internet)
    await set(PENDING, [...new Set([...(await getList(PENDING)), fileName])]);
    await cachePut(fileName, 'pendente', buf.slice(0));
    try {
      const f = await (await dv()).write(PDF_DIR, fileName, blob, 'application/pdf');
      await cachePut(fileName, f.modifiedTime, buf);
      await set(PENDING, (await getList(PENDING)).filter((n) => n !== fileName));
    } catch (e) {
      if (!isNetworkish(e)) throw e; // fica na fila e vai para o Drive quando houver conexão
    }
    return;
  }
  await writeAny(PDF_DIR, fileName, data, 'application/pdf');
}

let syncingPdfs = false;
/** Envia ao Drive os PDFs anexados sem internet. */
export async function syncPendingPdfs() {
  if (mode !== 'drive' || syncingPdfs) return;
  syncingPdfs = true;
  try {
    for (const name of await getList(PENDING)) {
      const c = await cacheGet(name);
      if (!c) {
        await set(PENDING, (await getList(PENDING)).filter((n) => n !== name));
        continue;
      }
      const f = await (await dv()).write(PDF_DIR, name, new Blob([c.data], { type: 'application/pdf' }), 'application/pdf');
      await set(`pdf:${name}`, { version: f.modifiedTime, data: c.data } satisfies PdfCache);
      await set(PENDING, (await getList(PENDING)).filter((n) => n !== name));
    }
  } catch {
    /* tenta de novo na próxima sincronização */
  } finally {
    syncingPdfs = false;
  }
}

export const pendingPdfCount = async () => (mode === 'drive' ? (await getList(PENDING)).length : 0);

export async function readPdf(fileName: string): Promise<ArrayBuffer> {
  if (mode === 'drive') {
    const c = await cacheGet(fileName);
    if (c && (c.version === 'pendente' || !navigator.onLine)) return c.data;
    let f: DriveFile | null;
    try {
      f = await (await dv()).find(PDF_DIR, fileName);
    } catch (e) {
      if (c && isNetworkish(e)) return c.data; // sem internet: usa a cópia deste aparelho
      if (!c && isNetworkish(e) && !(e instanceof AuthNeeded))
        throw new DriveError('Sem internet, e este PDF ainda não foi guardado neste aparelho. Para ler offline, abra-o uma vez com internet ou use “Baixar PDFs para ler offline” em Configurações.');
      throw e;
    }
    if (!f) {
      if (c) return c.data;
      throw new DriveError('Este PDF ainda não chegou ao Google Drive (talvez tenha sido anexado em outro aparelho sem internet).');
    }
    if (c && c.version === f.modifiedTime) return c.data;
    const data = await (await (await dv()).read(f)).arrayBuffer();
    await cachePut(fileName, f.modifiedTime, data.slice(0));
    return data;
  }
  const d = await localDir(PDF_DIR, false);
  const fh = await d.getFileHandle(fileName);
  return await (await fh.getFile()).arrayBuffer();
}

export async function deletePdf(fileName: string) {
  if (mode !== 'drive' && !root) return;
  try {
    if (mode === 'drive') {
      await del(`pdf:${fileName}`);
      for (const k of [PINNED, PENDING, CACHE_INDEX]) await set(k, (await getList(k)).filter((n) => n !== fileName));
    }
    await removeAny(PDF_DIR, fileName);
  } catch {
    /* já não existe ou sem internet */
  }
}

/** Baixa PDFs para este aparelho e os mantém para leitura offline. */
export async function downloadPdfsOffline(names: string[], onProgress: (done: number, total: number) => void) {
  try {
    await navigator.storage?.persist?.(); // pede ao navegador para não apagar sozinho
  } catch {
    /* ignora */
  }
  await set(PINNED, [...new Set([...(await getList(PINNED)), ...names])]);
  const d = await dv();
  const remote = await d.entries(PDF_DIR, true);
  let done = 0;
  const missing: string[] = [];
  for (const name of names) {
    onProgress(done, names.length);
    const f = remote.get(name);
    const c = await cacheGet(name);
    if (!f) {
      if (!c) missing.push(name);
    } else if (!c || c.version !== f.modifiedTime) {
      const data = await (await d.read(f)).arrayBuffer();
      await set(`pdf:${name}`, { version: f.modifiedTime, data } satisfies PdfCache);
      const idx = (await getList(CACHE_INDEX)).filter((n) => n !== name);
      await set(CACHE_INDEX, [name, ...idx]);
    }
    done++;
  }
  onProgress(done, names.length);
  return { missing };
}

export async function offlineStats() {
  const idx = await getList(CACHE_INDEX);
  const pinned = new Set(await getList(PINNED));
  let usage = 0;
  let quota = 0;
  try {
    const est = await navigator.storage.estimate();
    usage = est.usage ?? 0;
    quota = est.quota ?? 0;
  } catch {
    /* ignora */
  }
  return { cached: new Set(idx), pinned, usage, quota, pending: (await getList(PENDING)).length };
}

/** Apaga deste aparelho os PDFs guardados (os que esperam envio ao Drive ficam). */
export async function clearPdfCache() {
  const pending = new Set(await getList(PENDING));
  const idx = await getList(CACHE_INDEX);
  for (const n of idx) if (!pending.has(n)) await del(`pdf:${n}`);
  await set(CACHE_INDEX, idx.filter((n) => pending.has(n)));
  await set(PINNED, []);
}

/* ---------------- levar a biblioteca da pasta local para o Drive ---------------- */

/** Já existe uma biblioteca na pasta "Fichário" do Drive? (login já feito) */
export async function driveLibraryInfo(): Promise<{ exists: boolean; modified?: string; articles?: number }> {
  const d = new DriveLibrary();
  await d.open(true);
  const f = (await d.entries(null, true)).get(DATA_FILE);
  if (!f) return { exists: false };
  let articles: number | undefined;
  try {
    articles = JSON.parse(await (await d.read(f)).text()).articles?.length;
  } catch {
    /* ignora */
  }
  return { exists: true, modified: f.modifiedTime, articles };
}

/**
 * Copia fichario.json e os PDFs da pasta local atual para a pasta "Fichário" do Drive.
 * PDFs que já estão lá com o mesmo tamanho são pulados (dá para retomar se a conexão cair).
 */
export async function copyLocalToDrive(onProgress: (done: number, total: number, label: string) => void) {
  if (!root) throw new Error('Nenhuma pasta local aberta');
  const d = new DriveLibrary();
  await d.open(true);
  const pdfs: { name: string; file: File }[] = [];
  try {
    const pd = await root.getDirectoryHandle(PDF_DIR);
    for await (const [name, h] of pd.entries()) if (h.kind === 'file' && name.toLowerCase().endsWith('.pdf')) pdfs.push({ name, file: await (h as FileSystemFileHandle).getFile() });
  } catch {
    /* sem PDFs */
  }
  const remote: Map<string, DriveFile> = await d.entries(PDF_DIR, true);
  const total = pdfs.length + 1;
  let done = 0;
  for (const p of pdfs) {
    onProgress(done, total, p.name);
    const r = remote.get(p.name);
    if (!r || Number(r.size) !== p.file.size) await d.write(PDF_DIR, p.name, p.file, 'application/pdf');
    done++;
  }
  onProgress(done, total, DATA_FILE);
  const txt = await (await (await root.getFileHandle(DATA_FILE)).getFile()).text();
  await d.write(null, DATA_FILE, new Blob([txt], { type: 'application/json' }), 'application/json');
  onProgress(total, total, '');
  setMode('drive');
}

export function downloadText(name: string, content: string, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
