/**
 * Acesso ao Google Drive direto do navegador (sem servidor intermediário).
 *
 * Usa o escopo `drive.file`: o app só enxerga os arquivos que ele mesmo criou,
 * nunca o resto do Drive. A pasta "Fichário" fica na raiz do Drive, com
 * fichario.json, pdfs/ e backups/ — a mesma estrutura da pasta local.
 */

export const CLIENT_ID = '221959706918-5t8ds3bd17q9rihmdt76ourkmvg0smku.apps.googleusercontent.com';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const API = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
export const ROOT_NAME = 'Fichário';

const TOKEN_KEY = 'fichario-drive-token';
const CONSENT_KEY = 'fichario-drive-consentiu';

/** Modo de teste: `?drivemock` dispensa o login (o Drive é simulado pelos testes). */
const mock = () => new URLSearchParams(location.search).has('drivemock');

export class AuthNeeded extends Error {
  constructor() {
    super('A conexão com o Google Drive expirou. Clique em “Reconectar”.');
    this.name = 'AuthNeeded';
  }
}

export class DriveError extends Error {
  status: number;
  constructor(msg: string, status = 0) {
    super(msg);
    this.status = status;
    this.name = 'DriveError';
  }
}

/* ---------------- login (Google Identity Services) ---------------- */

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}
interface TokenClient {
  requestAccessToken(o?: { prompt?: string }): void;
  callback: (r: TokenResponse) => void;
  error_callback?: (e: { type: string; message?: string }) => void;
}
declare global {
  interface Window {
    google?: { accounts: { oauth2: { initTokenClient(c: object): TokenClient; revoke(t: string, cb?: () => void): void } } };
  }
}

let gisPromise: Promise<void> | null = null;
let client: TokenClient | null = null;

/** Carrega o script de login do Google. Chame cedo, para que o clique em "Conectar" abra a janela na hora. */
export function preloadGoogle() {
  if (mock()) return Promise.resolve();
  gisPromise ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => {
      if (!window.google?.accounts?.oauth2) {
        gisPromise = null;
        return reject(new DriveError('O login do Google não carregou. Recarregue a página.'));
      }
      client = window.google.accounts.oauth2.initTokenClient({ client_id: CLIENT_ID, scope: SCOPE, callback: () => {} });
      resolve();
    };
    s.onerror = () => {
      gisPromise = null;
      reject(new DriveError('Não consegui carregar o login do Google. Verifique a internet.'));
    };
    document.head.appendChild(s);
  });
  return gisPromise;
}

export const googleReady = () => mock() || !!client;

function storedToken(): { token: string; exp: number } | null {
  if (mock()) return { token: 'mock', exp: Date.now() + 3600e3 };
  try {
    const t = JSON.parse(localStorage.getItem(TOKEN_KEY) || 'null');
    return t && t.exp > Date.now() + 60e3 ? t : null;
  } catch {
    return null;
  }
}

export const hasValidToken = () => !!storedToken();
/** Minutos até a conexão expirar (o Google só permite sessões de 1 hora em apps sem servidor). */
export const tokenMinutesLeft = () => {
  const t = storedToken();
  return t ? Math.floor((t.exp - Date.now()) / 60e3) : 0;
};

/**
 * Abre a janela do Google para entrar/renovar a conexão. Precisa ser chamada
 * diretamente de um clique (senão o navegador bloqueia a janela).
 */
export function connectGoogle(): Promise<void> {
  if (mock()) return Promise.resolve();
  if (!client) return preloadGoogle().then(() => connectGoogle());
  return new Promise((resolve, reject) => {
    client!.callback = (r) => {
      if (r.error || !r.access_token) return reject(new DriveError(r.error_description || r.error || 'Login cancelado'));
      try {
        localStorage.setItem(TOKEN_KEY, JSON.stringify({ token: r.access_token, exp: Date.now() + (r.expires_in ?? 3600) * 1000 }));
        localStorage.setItem(CONSENT_KEY, '1');
      } catch {
        /* sem armazenamento: o token vale só nesta aba */
        memToken = { token: r.access_token, exp: Date.now() + (r.expires_in ?? 3600) * 1000 };
      }
      resolve();
    };
    client!.error_callback = (e) => reject(new DriveError(e.type === 'popup_closed' ? 'A janela do Google foi fechada antes de concluir.' : e.message || e.type));
    client!.requestAccessToken({ prompt: localStorage.getItem(CONSENT_KEY) ? '' : 'consent' });
  });
}

let memToken: { token: string; exp: number } | null = null;

export function disconnectGoogle() {
  const t = storedToken();
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(CONSENT_KEY);
  } catch {
    /* ignora */
  }
  if (t && !mock()) window.google?.accounts.oauth2.revoke(t.token);
}

function token() {
  const t = storedToken() ?? (memToken && memToken.exp > Date.now() + 60e3 ? memToken : null);
  if (!t) throw new AuthNeeded();
  return t.token;
}

/* ---------------- chamadas à API ---------------- */

async function call(url: string, init: RequestInit = {}): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, { ...init, headers: { ...(init.headers || {}), Authorization: `Bearer ${token()}` } });
  } catch (e) {
    if (e instanceof AuthNeeded) throw e;
    throw new DriveError('Sem conexão com o Google Drive. Verifique a internet.');
  }
  if (res.status === 401) {
    try {
      localStorage.removeItem(TOKEN_KEY);
    } catch {
      /* ignora */
    }
    memToken = null;
    throw new AuthNeeded();
  }
  if (!res.ok) {
    let msg = `Erro ${res.status} no Google Drive`;
    try {
      const j = await res.json();
      if (j?.error?.message) msg += `: ${j.error.message}`;
    } catch {
      /* corpo não é JSON */
    }
    throw new DriveError(msg, res.status);
  }
  return res;
}

export interface DriveFile {
  id: string;
  name: string;
  modifiedTime: string;
  size?: string;
}
const FIELDS = 'id,name,modifiedTime,size';

const q = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

async function list(query: string): Promise<DriveFile[]> {
  const out: DriveFile[] = [];
  let page = '';
  do {
    const p = new URLSearchParams({ q: query, fields: `nextPageToken,files(${FIELDS})`, pageSize: '1000', orderBy: 'createdTime', spaces: 'drive' });
    if (page) p.set('pageToken', page);
    const j = await (await call(`${API}?${p}`)).json();
    out.push(...(j.files || []));
    page = j.nextPageToken || '';
  } while (page);
  return out;
}

async function createFolder(name: string, parent: string): Promise<string> {
  const r = await call(`${API}?fields=id`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType: FOLDER_MIME, parents: [parent] }),
  });
  return (await r.json()).id;
}

/** Envio "retomável": funciona para arquivos de qualquer tamanho (PDFs grandes). */
async function upload(data: Blob, meta: { name?: string; parents?: string[]; mimeType: string }, id?: string): Promise<DriveFile> {
  const init = await call(`${UPLOAD}${id ? '/' + id : ''}?uploadType=resumable&fields=${FIELDS}`, {
    method: id ? 'PATCH' : 'POST',
    headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': meta.mimeType },
    body: JSON.stringify(id ? {} : meta),
  });
  const loc = init.headers.get('Location');
  if (!loc) throw new DriveError('O Google Drive não aceitou o envio do arquivo.');
  const res = await fetch(loc, { method: 'PUT', headers: { 'Content-Type': meta.mimeType }, body: data }).catch(() => {
    throw new DriveError('A conexão caiu durante o envio. Tente de novo.');
  });
  if (!res.ok) throw new DriveError(`Erro ${res.status} ao enviar ${meta.name ?? 'arquivo'} para o Google Drive`, res.status);
  return res.json();
}

/* ---------------- a pasta do Fichário ---------------- */

const FOLDER_KEY = 'fichario-drive-pasta';

export class DriveLibrary {
  rootId = '';
  private dirs = new Map<string, string>(); // nome da subpasta → id
  private files = new Map<string, Map<string, DriveFile>>(); // id da pasta → (nome → arquivo)

  /** Encontra (ou cria) a pasta "Fichário" na raiz do Drive. */
  async open(create = true) {
    let id = '';
    try {
      id = localStorage.getItem(FOLDER_KEY) || '';
    } catch {
      /* ignora */
    }
    if (id) {
      // confere se ainda existe e não foi para a lixeira
      const r = await call(`${API}/${id}?fields=id,trashed`).catch((e) => {
        if (e instanceof AuthNeeded) throw e;
        return null;
      });
      if (!r || (await r.json()).trashed) id = '';
    }
    if (!id) {
      const found = await list(`name=${q(ROOT_NAME)} and mimeType=${q(FOLDER_MIME)} and 'root' in parents and trashed=false`);
      id = found[0]?.id || '';
      if (!id && !create) return false;
      if (!id) id = await createFolder(ROOT_NAME, 'root');
    }
    this.rootId = id;
    try {
      localStorage.setItem(FOLDER_KEY, id);
    } catch {
      /* ignora */
    }
    return true;
  }

  get folderUrl() {
    return `https://drive.google.com/drive/folders/${this.rootId}`;
  }

  private async dir(name: string | null, create: boolean): Promise<string | null> {
    if (!name) return this.rootId;
    const cached = this.dirs.get(name);
    if (cached) return cached;
    const found = await list(`name=${q(name)} and mimeType=${q(FOLDER_MIME)} and ${q(this.rootId)} in parents and trashed=false`);
    let id = found[0]?.id;
    if (!id && !create) return null;
    if (!id) id = await createFolder(name, this.rootId);
    this.dirs.set(name, id);
    return id;
  }

  /** Lista os arquivos de uma subpasta (null = a pasta raiz), com cache. */
  async entries(dirName: string | null, refresh = false): Promise<Map<string, DriveFile>> {
    const dirId = await this.dir(dirName, false);
    if (!dirId) return new Map();
    if (!refresh && this.files.has(dirId)) return this.files.get(dirId)!;
    const all = await list(`${q(dirId)} in parents and trashed=false and mimeType != ${q(FOLDER_MIME)}`);
    const m = new Map<string, DriveFile>();
    for (const f of all) if (!m.has(f.name)) m.set(f.name, f); // em caso de nomes repetidos, fica o mais antigo
    this.files.set(dirId, m);
    return m;
  }

  async find(dirName: string | null, name: string): Promise<DriveFile | null> {
    return (await this.entries(dirName)).get(name) ?? null;
  }

  async meta(id: string): Promise<DriveFile> {
    return (await call(`${API}/${id}?fields=${FIELDS}`)).json();
  }

  async read(f: DriveFile): Promise<Response> {
    return call(`${API}/${f.id}?alt=media`);
  }

  async write(dirName: string | null, name: string, data: Blob, mimeType: string): Promise<DriveFile> {
    const dirId = (await this.dir(dirName, true))!;
    const map = await this.entries(dirName);
    const existing = map.get(name);
    let f = await upload(data, { name, parents: [dirId], mimeType }, existing?.id);
    // a versão (modifiedTime) é o que detecta mudanças de outro aparelho: nunca pode ficar a antiga
    if (!f.modifiedTime) f = await this.meta(f.id);
    const full: DriveFile = { ...existing, ...f, name };
    map.set(name, full);
    return full;
  }

  /** Manda para a lixeira do Drive (pode ser recuperado por 30 dias). */
  async trash(dirName: string | null, name: string) {
    const map = await this.entries(dirName);
    const f = map.get(name);
    if (!f) return;
    await call(`${API}/${f.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) });
    map.delete(name);
  }
}

export function forgetDriveFolder() {
  try {
    localStorage.removeItem(FOLDER_KEY);
  } catch {
    /* ignora */
  }
}
