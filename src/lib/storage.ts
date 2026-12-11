import { get, set, del } from 'idb-keyval';
import { LEGACY_DATA_FIELDS, emptyLibrary, type Library } from './types';
import { today } from './util';
import { migrateProjectHierarchy } from './groups';

const DATA_FILE = 'fichario.json';
const PDF_DIR = 'pdfs';
const BACKUP_DIR = 'backups';
const HANDLE_KEY = 'fichario-root';

let root: FileSystemDirectoryHandle | null = null;

export const fsSupported = () => typeof window !== 'undefined' && 'showDirectoryPicker' in window;

export const libraryName = () => root?.name ?? '';

/** Modo de teste: usa o armazenamento privado do navegador (OPFS) em vez de uma pasta real. */
const useOpfs = () => new URLSearchParams(location.search).has('opfs');

export async function pickLibraryFolder() {
  const handle = await window.showDirectoryPicker({ id: 'fichario', mode: 'readwrite' });
  root = handle;
  await set(HANDLE_KEY, handle);
  return handle;
}

export type RestoreState = { status: 'none' } | { status: 'ready' } | { status: 'needs-permission'; name: string };

export async function restoreLibrary(): Promise<RestoreState> {
  if (useOpfs()) {
    root = await navigator.storage.getDirectory();
    return { status: 'ready' };
  }
  const handle = (await get(HANDLE_KEY)) as FileSystemDirectoryHandle | undefined;
  if (!handle) return { status: 'none' };
  root = handle;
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

async function readText(dir: FileSystemDirectoryHandle, name: string) {
  try {
    const fh = await dir.getFileHandle(name);
    return await (await fh.getFile()).text();
  } catch {
    return null;
  }
}

async function writeFile(dir: FileSystemDirectoryHandle, name: string, data: Blob | string | ArrayBuffer) {
  const fh = await dir.getFileHandle(name, { create: true });
  const w = await fh.createWritable();
  await w.write(data);
  await w.close();
}

export async function loadLibrary(): Promise<Library> {
  if (!root) throw new Error('Nenhuma pasta selecionada');
  const txt = await readText(root, DATA_FILE);
  if (!txt) {
    const lib = emptyLibrary();
    await saveLibrary(lib);
    return lib;
  }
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
  if (migrated !== lib) {
    // guarda uma cópia do arquivo como estava antes da reorganização e grava no formato novo
    try {
      const bdir = await root.getDirectoryHandle(BACKUP_DIR, { create: true });
      await writeFile(bdir, `fichario-antes-de-projetos-e-temas-${today()}.json`, txt);
    } catch (e) {
      console.warn('Falha ao gravar a cópia anterior', e);
    }
    await saveLibrary(migrated);
  }
  return migrated;
}

let lastBackupDay = '';

export async function saveLibrary(lib: Library) {
  if (!root) return;
  const json = JSON.stringify(lib, null, 1);
  await writeFile(root, DATA_FILE, json);
  // um backup por dia, mantendo os 14 mais recentes
  const day = today();
  if (lastBackupDay !== day) {
    lastBackupDay = day;
    try {
      const bdir = await root.getDirectoryHandle(BACKUP_DIR, { create: true });
      await writeFile(bdir, `fichario-${day}.json`, json);
      const names: string[] = [];
      for await (const [name] of bdir.entries()) if (name.endsWith('.json')) names.push(name);
      names.sort();
      for (const old of names.slice(0, Math.max(0, names.length - 14))) await bdir.removeEntry(old);
    } catch (e) {
      console.warn('Falha ao gravar backup', e);
    }
  }
}

export async function savePdf(fileName: string, data: Blob | ArrayBuffer) {
  if (!root) throw new Error('Nenhuma pasta selecionada');
  const dir = await root.getDirectoryHandle(PDF_DIR, { create: true });
  await writeFile(dir, fileName, data);
}

export async function readPdf(fileName: string): Promise<ArrayBuffer> {
  if (!root) throw new Error('Nenhuma pasta selecionada');
  const dir = await root.getDirectoryHandle(PDF_DIR);
  const fh = await dir.getFileHandle(fileName);
  return await (await fh.getFile()).arrayBuffer();
}

export async function deletePdf(fileName: string) {
  if (!root) return;
  try {
    const dir = await root.getDirectoryHandle(PDF_DIR);
    await dir.removeEntry(fileName);
  } catch {
    /* já não existe */
  }
}

export function downloadText(name: string, content: string, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
