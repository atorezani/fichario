import { get, set, del } from 'idb-keyval';
import { LEGACY_DATA_FIELDS, emptyLibrary, type Library } from './types';
import { today } from './util';
import { migrateProjectHierarchy } from './groups';
import { DriveLibrary, forgetDriveFolder, disconnectGoogle, type DriveFile } from './drive';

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

async function writeAny(dir: string | null, name: string, data: Blob | string | ArrayBuffer, type: string) {
  if (mode === 'drive') return void (await drive!.write(dir, name, toBlob(data, type), type));
  await localWrite(await localDir(dir, true), name, data);
}

async function listAny(dir: string): Promise<string[]> {
  if (mode === 'drive') return [...(await drive!.entries(dir)).keys()];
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
  if (mode === 'drive') return drive!.trash(dir, name);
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

async function readData(): Promise<string | null> {
  if (mode === 'drive') {
    if (!drive) {
      drive = new DriveLibrary();
      await drive.open(true);
    }
    const f = (await drive.entries(null, true)).get(DATA_FILE);
    if (!f) return null;
    const txt = await (await drive.read(f)).text();
    knownVersion = f.modifiedTime;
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

export async function saveLibrary(lib: Library, opts: { force?: boolean } = {}) {
  if (mode !== 'drive' && !root) return;
  const json = JSON.stringify(lib, null, 1);
  if (mode === 'drive') {
    const current = await drive!.find(null, DATA_FILE);
    if (current && knownVersion && !opts.force) {
      const m = await drive!.meta(current.id);
      if (m.modifiedTime !== knownVersion) throw new ConflictError();
    }
    const f = await drive!.write(null, DATA_FILE, new Blob([json], { type: 'application/json' }), 'application/json');
    knownVersion = f.modifiedTime;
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

/** Guarda nos backups a versão desta tela antes de descartá-la (conflito entre aparelhos). */
export async function saveConflictCopy(lib: Library) {
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  await writeAny(BACKUP_DIR, `fichario-conflito-${stamp}.json`, JSON.stringify(lib, null, 1), 'application/json');
}

/** No Drive: a biblioteca foi gravada por outro aparelho desde a última leitura/gravação daqui? */
export async function remoteChanged(): Promise<boolean> {
  if (mode !== 'drive' || !drive || !knownVersion) return false;
  const f = await drive.find(null, DATA_FILE);
  if (!f) return false;
  return (await drive.meta(f.id)).modifiedTime !== knownVersion;
}

/* ---------------- PDFs ---------------- */

const CACHE_INDEX = 'pdf-cache-index';
const CACHE_MAX = 25;

/** No Drive, os PDFs abertos ficam guardados no navegador para abrir rápido da próxima vez. */
async function cachePut(name: string, version: string, data: ArrayBuffer) {
  try {
    await set(`pdf:${name}`, { version, data });
    const idx = ((await get(CACHE_INDEX)) as string[] | undefined)?.filter((n) => n !== name) ?? [];
    idx.unshift(name);
    for (const old of idx.splice(CACHE_MAX)) await del(`pdf:${old}`);
    await set(CACHE_INDEX, idx);
  } catch {
    /* sem espaço: segue sem cache */
  }
}

export async function savePdf(fileName: string, data: Blob | ArrayBuffer) {
  if (mode === 'drive') {
    const blob = toBlob(data, 'application/pdf');
    const f = await drive!.write(PDF_DIR, fileName, blob, 'application/pdf');
    await cachePut(fileName, f.modifiedTime, await blob.arrayBuffer());
    return;
  }
  await writeAny(PDF_DIR, fileName, data, 'application/pdf');
}

export async function readPdf(fileName: string): Promise<ArrayBuffer> {
  if (mode === 'drive') {
    const f = await drive!.find(PDF_DIR, fileName);
    if (!f) throw new Error('PDF não encontrado no Google Drive');
    try {
      const c = (await get(`pdf:${fileName}`)) as { version: string; data: ArrayBuffer } | undefined;
      if (c && c.version === f.modifiedTime) return c.data;
    } catch {
      /* cache indisponível */
    }
    const data = await (await drive!.read(f)).arrayBuffer();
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
    await removeAny(PDF_DIR, fileName);
    if (mode === 'drive') await del(`pdf:${fileName}`);
  } catch {
    /* já não existe */
  }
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
