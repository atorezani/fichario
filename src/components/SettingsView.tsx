import { useMemo, useState } from 'react';
import { History, WifiOff, MonitorDown, Trash2, Cloud, CloudUpload, Download, ExternalLink, FileText, FolderOpen, Import, Loader2, LogOut } from 'lucide-react';
import { Modal } from './ui';
import { GROUP_COLORS, type Article, type Library } from '../lib/types';
import { copyLocalToDrive, downloadText, driveFolderUrl, driveLibraryInfo, forgetLibrary, leaveDrive, libraryName, pickLibraryFolder, savePdf, storageMode } from '../lib/storage';
import { connectGoogle } from '../lib/drive';
import { canInstall, installApp, isInstalled } from '../lib/pwa';
import { clearPdfCache, downloadPdfsOffline, listBackups, offlineStats, parseLibrary, readBackup } from '../lib/storage';
import { mergeFromBackup } from '../lib/merge';
import { sortedProjects } from '../lib/groups';
import { useEffect } from 'react';
import { bibtex } from '../lib/citation';
import { parseZoteroCollections, parseZoteroRdf, resolvePdf, sourceFromDirectory, sourceFromFiles, type PdfEntry, type ZoteroItem, type ZoteroSource } from '../lib/zotero';
import { normalize, nowIso, today, uid } from '../lib/util';
import { newArticle, useStore } from '../store';

export default function SettingsView() {
  const { lib, setUserName } = useStore();
  const [importing, setImporting] = useState(false);
  return (
    <div className="page">
      <h1 className="page-title">Configurações</h1>
      <div className="settings-grid">
        <div className="card">
          <div className="card-head">
            <h2>Perfil</h2>
          </div>
          <label className="fich-field">
            <span>Como quer ser chamada no painel?</span>
            <input value={lib.settings.userName} onChange={(e) => setUserName(e.target.value)} placeholder="Seu nome" />
          </label>
        </div>

        <LibraryLocation />
        <OfflineCard />
        <BackupsCard />

        <div className="card">
          <div className="card-head">
            <h2>Importar do Zotero</h2>
          </div>
          <ol className="steps small">
            <li>No Zotero, clique com o botão direito na coleção → <b>Exportar coleção…</b></li>
            <li>
              Formato: <b>Zotero RDF</b>, marque <b>Exportar arquivos</b> e salve dentro de uma <b>pasta nova</b>.
            </li>
            <li>Clique abaixo e escolha essa pasta.</li>
          </ol>
          <button className="btn primary" onClick={() => setImporting(true)}>
            <Import size={15} /> Importar coleção do Zotero
          </button>
        </div>

        <div className="card">
          <div className="card-head">
            <h2>Exportar</h2>
          </div>
          <p className="muted small">Cópias extras dos seus dados. Os PDFs continuam na pasta da biblioteca.</p>
          <div className="row-gap">
            <button className="btn ghost" onClick={() => downloadText(`fichario-backup-${today()}.json`, JSON.stringify(lib, null, 1))}>
              <Download size={15} /> Backup completo (JSON)
            </button>
            <button className="btn ghost" onClick={() => downloadText(`fichario-${today()}.bib`, lib.articles.map(bibtex).join('\n\n'), 'application/x-bibtex')}>
              <Download size={15} /> Referências (BibTeX)
            </button>
          </div>
        </div>
      </div>
      {importing && <ZoteroImport onClose={() => setImporting(false)} />}
    </div>
  );
}

function ZoteroImport({ onClose }: { onClose: () => void }) {
  const { lib, update } = useStore();
  const [source, setSource] = useState<ZoteroSource | null>(null);
  const [pdfCount, setPdfCount] = useState(0);
  const [matches, setMatches] = useState<Map<string, PdfEntry>>(new Map());
  const colsTree = useMemo(() => (source ? parseZoteroCollections(source.xml) : []), [source]);
  const [extraProject, setExtraProject] = useState('');
  const [items, setItems] = useState<ZoteroItem[] | null>(null);
  const [error, setError] = useState('');
  const [collectionsAsProjects, setCAP] = useState(true);
  const [tagsAsThemes, setTAT] = useState(true);
  const [progress, setProgress] = useState<string>('');
  const [done, setDone] = useState<string>('');

  const existingDois = new Set(lib.articles.map((a) => a.doi.toLowerCase()).filter(Boolean));
  const tkey = (t: string) => normalize(t);
  const existingTitles = new Set(lib.articles.map((a) => tkey(a.title)));
  const isDup = (it: ZoteroItem) => (it.doi && existingDois.has(it.doi)) || existingTitles.has(tkey(it.title));
  const existingOf = (it: ZoteroItem) =>
    lib.articles.find((a) => (it.doi && a.doi.toLowerCase() === it.doi) || tkey(a.title) === tkey(it.title));

  const load = async (src: ZoteroSource | null, from: string) => {
    if (!src) {
      setError(
        from === 'files'
          ? 'Nenhum arquivo .rdf entre os arquivos escolhidos. No Zotero, exporte no formato “Zotero RDF”.'
          : 'Não encontrei um arquivo .rdf nessa pasta (nem nas subpastas). Confira se a exportação foi no formato “Zotero RDF” e se você escolheu a pasta certa.',
      );
      return;
    }
    try {
      const parsed = parseZoteroRdf(src.xml).filter((i) => i.title.trim());
      if (!parsed.length) return setError(`O arquivo “${src.rdfName}” foi lido, mas não tem itens. A coleção exportada estava vazia?`);
      const pdfs = await src.pdfs();
      const m = new Map<string, PdfEntry>();
      for (const it of parsed) {
        const hit = resolvePdf(it, pdfs);
        if (hit) m.set(it.ref, hit);
      }
      setPdfCount(pdfs.length);
      setMatches(m);
      setSource(src);
      setItems(parsed);
    } catch (e) {
      setError(`Não consegui ler “${src.rdfName}”: ${(e as Error).message}`);
    }
  };

  const chooseFolder = async () => {
    setError('');
    try {
      const d = await window.showDirectoryPicker({ id: 'zotero-export', mode: 'read' });
      setBusyMsg('Lendo a exportação…');
      await load(await sourceFromDirectory(d), 'folder');
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError((e as Error).message);
    } finally {
      setBusyMsg('');
    }
  };

  const chooseFiles = async (list: FileList | null) => {
    setError('');
    if (!list?.length) return;
    setBusyMsg('Lendo a exportação…');
    await load(await sourceFromFiles(Array.from(list)), 'files');
    setBusyMsg('');
  };
  const [busyMsg, setBusyMsg] = useState('');

  const run = async () => {
    if (!items || !source) return;
    const toImport = items.filter((i) => !isDup(i));
    const projects = lib.projects.map((g) => ({ ...g }));
    const themes = [...lib.themes];

    // coleções do Zotero: a pasta de cima vira projeto e as subpastas viram temas dentro dele.
    // Reaproveita projetos e temas existentes com o mesmo nome.
    const colByKey = new Map(colsTree.map((c) => [c.key, c]));
    const colTarget = new Map<string, { project: string; theme?: string }>();
    let createdProjects = 0;
    let createdThemes = 0;
    const same = (a: string, b: string) => normalize(a) === normalize(b);
    const pathOfCol = (key: string) => {
      const out: string[] = [];
      const seen = new Set<string>();
      let c = colByKey.get(key);
      while (c && !seen.has(c.key)) {
        seen.add(c.key);
        out.unshift(c.name);
        c = c.parentKey ? colByKey.get(c.parentKey) : undefined;
      }
      return out;
    };
    const ensureProject = (name: string) => {
      let g = projects.find((x) => same(x.name, name));
      if (!g) {
        g = { id: uid(), name, description: '', color: GROUP_COLORS[projects.length % GROUP_COLORS.length], createdAt: nowIso() };
        projects.push(g);
        createdProjects++;
      }
      return g;
    };
    // importações antigas criavam cada subpasta como projeto solto: esses viram temas do projeto certo
    const rootNames = colsTree.filter((c) => !c.parentKey).map((c) => c.name);
    const converted = new Map<string, { project: string }>();
    const ensureTheme = (name: string, projectId: string | undefined, color?: string) => {
      let g = themes.find((x) => same(x.name, name) && (x.projectId || undefined) === projectId);
      if (!g && projectId) {
        const last = name.split(' › ').pop()!;
        const i = projects.findIndex((x) => x.id !== projectId && !converted.has(x.id) && (same(x.name, name) || same(x.name, last)) && !rootNames.some((r) => same(r, x.name)));
        if (i >= 0) {
          const old = projects.splice(i, 1)[0];
          g = { id: old.id, name, description: old.description, color: old.color, createdAt: old.createdAt, projectId };
          themes.push(g);
          converted.set(old.id, { project: projectId });
        }
      }
      if (!g) {
        g = { id: uid(), name, description: '', color: color || GROUP_COLORS[themes.length % GROUP_COLORS.length], createdAt: nowIso(), ...(projectId ? { projectId } : {}) };
        themes.push(g);
        createdThemes++;
      }
      return g.id;
    };
    if (collectionsAsProjects)
      for (const c of colsTree) {
        const path = pathOfCol(c.key);
        if (!path.length) continue;
        const proj = ensureProject(path[0]);
        colTarget.set(c.key, path.length > 1 ? { project: proj.id, theme: ensureTheme(path.slice(1).join(' › '), proj.id, proj.color) } : { project: proj.id });
      }
    const targetsOf = (it: ZoteroItem) => (collectionsAsProjects ? (it.collectionKeys.map((k) => colTarget.get(k)).filter(Boolean) as { project: string; theme?: string }[]) : []);
    const extra = extraProject.trim() ? ensureProject(extraProject.trim()).id : '';
    const projectsOf = (it: ZoteroItem) => [...new Set([...targetsOf(it).map((t) => t.project), ...(extra ? [extra] : [])])];
    const themesOfItem = (it: ZoteroItem) => [
      ...new Set([...(targetsOf(it).map((t) => t.theme).filter(Boolean) as string[]), ...(tagsAsThemes ? it.tags.map((t) => ensureTheme(t, undefined)) : [])]),
    ];
    const newArticles: Article[] = [];
    let pdfs = 0;
    let missing = 0;
    for (let i = 0; i < toImport.length; i++) {
      const it = toImport[i];
      setProgress(`Importando ${i + 1} de ${toImport.length}…`);
      const a = newArticle({
        title: it.title,
        authors: it.authors,
        year: it.year,
        journal: it.journal,
        volume: it.volume,
        issue: it.issue,
        pages: it.pages,
        doi: it.doi,
        url: it.url,
        abstract: it.abstract,
        projectIds: projectsOf(it),
        themeIds: themesOfItem(it),
      });
      const hit = matches.get(it.ref);
      if (hit) {
        try {
          await savePdf(`${a.id}.pdf`, await hit.get());
          a.pdfFile = `${a.id}.pdf`;
          pdfs++;
        } catch {
          missing++;
        }
      } else if (it.pdfPath) missing++;
      newArticles.push(a);
    }
    // artigos que já estavam na biblioteca sem PDF recebem o PDF agora
    const attached = new Map<string, string>();
    const toAttach = items.filter((it) => isDup(it) && matches.has(it.ref));
    for (let i = 0; i < toAttach.length; i++) {
      const it = toAttach[i];
      const ex = existingOf(it);
      if (!ex || ex.pdfFile || attached.has(ex.id)) continue;
      setProgress(`Anexando PDFs aos artigos já existentes (${i + 1} de ${toAttach.length})…`);
      try {
        await savePdf(`${ex.id}.pdf`, await matches.get(it.ref)!.get());
        attached.set(ex.id, `${ex.id}.pdf`);
      } catch (e) {
        console.error('anexar', it.title, e);
        missing++;
      }
    }
    // artigos já existentes: garante que estejam nos projetos e temas das suas coleções
    const extraMembership = new Map<string, { p: string[]; t: string[] }>();
    for (const it of items.filter(isDup)) {
      const ex = existingOf(it);
      const p = projectsOf(it);
      const t = targetsOf(it).map((x) => x.theme).filter(Boolean) as string[];
      if (ex && (p.length || t.length)) {
        const cur = extraMembership.get(ex.id) || { p: [], t: [] };
        extraMembership.set(ex.id, { p: [...cur.p, ...p], t: [...cur.t, ...t] });
      }
    }
    update((l: Library) => ({
      ...l,
      projects,
      themes,
      articles: [
        ...newArticles,
        ...l.articles.map((a) => {
          let next = a;
          if (a.projectIds.some((id) => converted.has(id))) {
            const proj = new Set<string>();
            const th = new Set(a.themeIds);
            for (const id of a.projectIds) {
              const c = converted.get(id);
              if (c) {
                proj.add(c.project);
                th.add(id);
              } else proj.add(id);
            }
            next = { ...next, projectIds: [...proj], themeIds: [...th] };
          }
          if (attached.has(a.id)) next = { ...next, pdfFile: attached.get(a.id), numPages: undefined, lastPage: 1, maxPage: 0, readPages: [], textEndPage: undefined, textEndSource: undefined, readingSeconds: 0 };
          const add = extraMembership.get(a.id);
          if (add) next = { ...next, projectIds: [...new Set([...next.projectIds, ...add.p])], themeIds: [...new Set([...next.themeIds, ...add.t])] };
          return next;
        }),
      ],
    }));
    setProgress('');
    const parts = [`${newArticles.length} artigos novos importados (${pdfs} com PDF).`];
    if (attached.size) parts.push(`${attached.size} artigos que já estavam na biblioteca receberam o PDF.`);
    if (createdProjects) parts.push(`${createdProjects} projetos criados.`);
    if (createdThemes) parts.push(`${createdThemes} temas criados.`);
    if (converted.size) parts.push(`${converted.size} projetos soltos foram transformados em temas dentro do projeto certo.`);
    if (missing) parts.push(`${missing} PDFs citados no .rdf não foram encontrados na pasta.`);
    setDone(parts.join(' '));
  };

  const dups = items?.filter(isDup).length ?? 0;
  const withPdf = items?.filter((i) => i.pdfPath).length ?? 0;
  const matched = matches.size;
  const toFill = items?.filter((it) => isDup(it) && matches.has(it.ref) && !existingOf(it)?.pdfFile).length ?? 0;
  const subCount = colsTree.filter((c) => c.parentKey).length;
  const tags = new Set(items?.flatMap((i) => i.tags));

  return (
    <Modal title="Importar do Zotero" onClose={onClose}>
      {!items && (
        <>
          <div className="zotero-help">
            <b>1. No Zotero</b>
            <ol className="steps small">
              <li>
                Clique com o botão direito na coleção → <b>Exportar coleção…</b> (ou menu <b>Arquivo → Exportar biblioteca…</b>)
              </li>
              <li>
                Formato <b>Zotero RDF</b> e marque <b>Exportar arquivos</b> → OK
              </li>
              <li>
                Na janela de salvar, <b>crie uma pasta nova</b> (ex.: <code>zotero-export</code>) e salve dentro dela. O Zotero grava ali um arquivo <code>.rdf</code> e uma pasta{' '}
                <code>files</code> com os PDFs.
              </li>
            </ol>
            <p className="warn small">
              Não salve a exportação solta em <b>Downloads</b>, <b>Documentos</b> ou <b>Área de Trabalho</b>: o Chrome não deixa abrir essas pastas diretamente (“contém arquivos do
              sistema”). Use sempre uma subpasta.
            </p>
            <b>2. Aqui no Fichário</b>, escolha uma das opções:
          </div>
          <div className="import-options">
            <button className="btn primary" onClick={chooseFolder} disabled={!!busyMsg}>
              <FolderOpen size={15} /> Escolher a pasta da exportação
            </button>
            <label className="btn ghost">
              <input type="file" hidden {...({ webkitdirectory: '', directory: '' } as object)} onChange={(e) => chooseFiles(e.target.files)} />
              <FolderOpen size={15} /> Se a opção acima não funcionar: enviar a pasta
            </label>
            <label className="btn ghost">
              <input type="file" hidden multiple accept=".rdf,.pdf,application/pdf" onChange={(e) => chooseFiles(e.target.files)} />
              <FileText size={15} /> Selecionar o arquivo .rdf (e, se quiser, os PDFs)
            </label>
          </div>
          {busyMsg && (
            <p className="info">
              <Loader2 size={15} className="spin" /> {busyMsg}
            </p>
          )}
        </>
      )}
      {error && <p className="error">{error}</p>}
      {items && !done && (
        <>
          <ul className="import-summary">
            <li>
              <b>{items.length}</b> itens encontrados
            </li>
            <li>
              <b>{matched}</b> com PDF encontrado na pasta
              <span className="muted small">
                {' '}
                ({withPdf} PDFs citados no .rdf · {pdfCount} PDFs na pasta)
              </span>
            </li>
            {toFill > 0 && (
              <li>
                <b>{toFill}</b> artigos que já estão na biblioteca sem PDF vão receber o PDF
              </li>
            )}
            {dups > 0 && (
              <li>
                <b>{dups}</b> já estão na biblioteca (serão ignorados)
              </li>
            )}
          </ul>
          <label className="check-line">
            <input type="checkbox" checked={collectionsAsProjects} onChange={(e) => setCAP(e.target.checked)} />
            Usar as coleções do Zotero: pastas principais viram projetos ({colsTree.length - subCount}) e subpastas viram temas dentro deles ({subCount})
          </label>
          <label className="check-line">
            <input type="checkbox" checked={tagsAsThemes} onChange={(e) => setTAT(e.target.checked)} />
            Transformar tags manuais em temas ({tags.size})
          </label>
          <label className="fich-field mt">
            <span>Colocar todos estes artigos também no projeto (opcional)</span>
            <input list="proj-names" placeholder="Nome de um projeto existente ou novo" value={extraProject} onChange={(e) => setExtraProject(e.target.value)} />
            <datalist id="proj-names">
              {lib.projects.map((p) => (
                <option key={p.id} value={p.name} />
              ))}
            </datalist>
          </label>
          {matched === 0 && pdfCount === 0 && (
            <p className="warn small">
              Não há nenhum PDF nesta seleção. Se você escolheu só o arquivo .rdf, use “Escolher a pasta da exportação” para trazer também a pasta <code>files</code>.
            </p>
          )}
          {matched === 0 && pdfCount > 0 && (
            <p className="warn small">
              Há {pdfCount} PDFs na pasta, mas não consegui ligá-los aos artigos. Me envie as primeiras linhas de um bloco <code>&lt;z:Attachment&gt;</code> do arquivo .rdf para eu ajustar.
            </p>
          )}
          {progress && (
            <p className="info">
              <Loader2 size={15} className="spin" /> {progress}
            </p>
          )}
          <div className="modal-foot">
            <button className="btn ghost" onClick={onClose} disabled={!!progress}>
              Cancelar
            </button>
            <button className="btn primary" onClick={run} disabled={!!progress}>
              {items.length - dups > 0 ? `Importar ${items.length - dups} artigos` : toFill > 0 ? `Anexar ${toFill} PDFs e atualizar projetos e temas` : 'Atualizar projetos e temas'}
            </button>
          </div>
        </>
      )}
      {done && (
        <>
          <p className="info">{done}</p>
          <div className="modal-foot">
            <button className="btn primary" onClick={onClose}>
              Concluir
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}

function LibraryLocation() {
  const mode = storageMode();
  const [progress, setProgress] = useState<{ done: number; total: number; label: string } | null>(null);
  const [err, setErr] = useState('');

  const sendToDrive = async () => {
    setErr('');
    try {
      await connectGoogle(); // precisa ser o primeiro passo do clique (abre a janela do Google)
      setProgress({ done: 0, total: 1, label: 'Verificando o Google Drive…' });
      const info = await driveLibraryInfo();
      if (
        info.exists &&
        !confirm(
          `Já existe uma biblioteca na pasta “Fichário” do seu Drive` +
            (info.articles !== undefined ? ` (${info.articles} artigos` : ' (') +
            (info.modified ? `, alterada em ${new Date(info.modified).toLocaleString('pt-BR')})` : ')') +
            `.\n\nSubstituir pela biblioteca desta pasta? (O Drive guarda a versão anterior no histórico do arquivo por 30 dias.)`,
        )
      ) {
        setProgress(null);
        return;
      }
      await copyLocalToDrive((done, total, label) => setProgress({ done, total, label }));
      await forgetLibrary(); // daqui em diante este computador usa o Drive
      location.reload();
    } catch (e) {
      setProgress(null);
      setErr((e as Error).message);
    }
  };

  if (mode === 'drive')
    return (
      <div className="card">
        <div className="card-head">
          <h2>Onde fica a biblioteca</h2>
        </div>
        <p>
          <Cloud size={15} style={{ verticalAlign: -2 }} /> No seu <b>Google Drive</b>, na pasta <b>Fichário</b>.
        </p>
        <p className="muted small">
          Abra o Fichário em qualquer aparelho (computador, tablet, celular), entre com a mesma conta Google e a biblioteca é a mesma. Ao voltar para o app, ele busca o que foi feito
          nos outros aparelhos. Os PDFs já abertos ficam guardados neste navegador para abrir mais rápido.
        </p>
        <p className="muted small">
          Por limitação do Google para apps sem servidor, a conexão dura cerca de 1 hora; depois disso aparece o botão <b>Reconectar</b> no topo — nada se perde enquanto isso.
        </p>
        <div className="row-actions">
          {driveFolderUrl() && (
            <a className="btn ghost" href={driveFolderUrl()} target="_blank" rel="noreferrer">
              <ExternalLink size={15} /> Abrir a pasta no Drive
            </a>
          )}
          <button
            className="btn ghost"
            onClick={async () => {
              if (!confirm('Desconectar o Google Drive neste aparelho? Seus arquivos continuam no Drive; para voltar, basta conectar de novo.')) return;
              leaveDrive();
              await forgetLibrary();
              location.reload();
            }}
          >
            <LogOut size={15} /> Desconectar neste aparelho
          </button>
        </div>
      </div>
    );

  return (
    <div className="card">
      <div className="card-head">
        <h2>Onde fica a biblioteca</h2>
      </div>
      <p>
        Pasta deste computador: <b>{libraryName() || '(armazenamento de teste)'}</b>
      </p>
      <p className="muted small">
        Os dados ficam em <code>fichario.json</code>, os PDFs em <code>pdfs/</code> e um backup diário em <code>backups/</code> (últimos 14 dias).
      </p>
      <div className="row-actions">
        <button
          className="btn ghost"
          onClick={async () => {
            if (!confirm('Trocar de pasta vai abrir outra biblioteca (a atual continua intacta na pasta dela). Continuar?')) return;
            try {
              await pickLibraryFolder();
              location.reload();
            } catch {
              /* cancelado */
            }
          }}
        >
          <FolderOpen size={15} /> Abrir outra pasta
        </button>
      </div>
      <div className="drive-move">
        <h3>
          <CloudUpload size={16} /> Levar para o Google Drive
        </h3>
        <p className="muted small">
          Copia a biblioteca e os PDFs para uma pasta “Fichário” no seu Drive. Depois disso ela abre no tablet, no celular e em outros computadores. O app só tem acesso aos arquivos que ele
          mesmo cria no seu Drive. A pasta deste computador continua intacta, como cópia de segurança.
        </p>
        {progress ? (
          <div className="move-progress">
            <Loader2 size={15} className="spin" /> Enviando {Math.min(progress.done + 1, progress.total)} de {progress.total}
            {progress.label && <span className="muted small"> — {progress.label}</span>}
            <div className="bar">
              <i style={{ width: `${(progress.done / progress.total) * 100}%` }} />
            </div>
            <p className="muted small">Não feche esta aba até terminar. Se a conexão cair, é só clicar de novo: o que já foi enviado é pulado.</p>
          </div>
        ) : (
          <button className="btn primary" onClick={sendToDrive} disabled={mode === 'opfs' && !new URLSearchParams(location.search).has('drivemock')}>
            <CloudUpload size={15} /> Enviar biblioteca para o Google Drive
          </button>
        )}
        {err && <p className="error small">{err}</p>}
      </div>
    </div>
  );
}

const mb = (n: number) => (n / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: n > 100 * 1024 * 1024 ? 0 : 1 }) + ' MB';

function OfflineCard() {
  const { lib } = useStore();
  const drive = storageMode() === 'drive';
  const [installable, setInstallable] = useState(canInstall());
  const [stats, setStats] = useState<Awaited<ReturnType<typeof offlineStats>> | null>(null);
  const [scope, setScope] = useState('todos');
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [msg, setMsg] = useState('');

  const refresh = () => void offlineStats().then(setStats);
  useEffect(() => {
    const on = () => setInstallable(canInstall());
    window.addEventListener('fichario-instalavel', on);
    if (drive) refresh();
    return () => window.removeEventListener('fichario-instalavel', on);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const withPdf = lib.articles.filter((a) => a.pdfFile && (scope === 'todos' || a.projectIds.includes(scope)));
  const names = withPdf.map((a) => a.pdfFile!);
  const have = stats ? names.filter((n) => stats.cached.has(n)).length : 0;
  const allCached = stats ? lib.articles.filter((a) => a.pdfFile && stats.cached.has(a.pdfFile)).length : 0;

  return (
    <div className="card">
      <div className="card-head">
        <h2>Usar sem internet</h2>
      </div>
      <p className="muted small">
        O Fichário fica guardado neste aparelho e abre mesmo sem internet.
        {drive
          ? ' A biblioteca também fica guardada aqui: sem conexão você lê, marca e anota normalmente, e tudo vai para o Google Drive quando a internet voltar.'
          : ' Como a biblioteca está numa pasta deste computador, tudo funciona offline.'}
      </p>
      {isInstalled() ? (
        <p className="small">
          <MonitorDown size={14} style={{ verticalAlign: -2 }} /> Instalado como app neste aparelho.
        </p>
      ) : installable ? (
        <button className="btn ghost" onClick={() => void installApp()}>
          <MonitorDown size={15} /> Instalar o Fichário como app
        </button>
      ) : (
        <p className="muted small">
          Dica: no menu do Chrome (⋮), use <b>Instalar app</b> ou <b>Adicionar à tela inicial</b> para abrir o Fichário com um ícone, como um aplicativo.
        </p>
      )}
      {drive && (
        <div className="drive-move">
          <h3>
            <WifiOff size={16} /> PDFs para ler offline
          </h3>
          <p className="muted small">
            Os PDFs que você abre ficam guardados aqui automaticamente (os mais recentes). Antes de ficar sem internet — numa viagem, por exemplo — baixe os que vai precisar.
          </p>
          <div className="row-actions" style={{ alignItems: 'center' }}>
            <select value={scope} onChange={(e) => setScope(e.target.value)} disabled={!!progress}>
              <option value="todos">Todos os artigos</option>
              {sortedProjects(lib).map((p) => (
                <option key={p.id} value={p.id}>
                  Projeto: {p.name}
                </option>
              ))}
            </select>
            <button
              className="btn primary"
              disabled={!!progress || !names.length}
              onClick={async () => {
                setMsg('');
                setProgress({ done: 0, total: names.length });
                try {
                  const r = await downloadPdfsOffline(names, (done, total) => setProgress({ done, total }));
                  setMsg(r.missing.length ? `${r.missing.length} PDF(s) não estão no Drive ainda.` : 'Pronto: esses PDFs abrem sem internet neste aparelho.');
                } catch (e) {
                  setMsg((e as Error).message);
                } finally {
                  setProgress(null);
                  refresh();
                }
              }}
            >
              <Download size={15} /> Baixar PDFs para ler offline
            </button>
          </div>
          {progress ? (
            <div className="move-progress">
              <Loader2 size={15} className="spin" /> Baixando {Math.min(progress.done + 1, progress.total)} de {progress.total}
              <div className="bar">
                <i style={{ width: `${(progress.done / progress.total) * 100}%` }} />
              </div>
            </div>
          ) : (
            <p className="small">
              {names.length ? `${have} de ${names.length} PDFs desta seleção já estão neste aparelho.` : 'Nenhum artigo com PDF nesta seleção.'}
            </p>
          )}
          {msg && <p className="small">{msg}</p>}
          {stats && (
            <p className="muted small">
              Neste aparelho: {allCached} PDF(s){stats.usage ? `, ${mb(stats.usage)} usados pelo Fichário` : ''}
              {stats.pending ? ` · ${stats.pending} PDF(s) esperando internet para ir ao Drive` : ''}.
            </p>
          )}
          {!!allCached && (
            <button
              className="btn ghost sm"
              onClick={async () => {
                if (!confirm('Apagar deste aparelho os PDFs guardados? Eles continuam no Google Drive e voltam a ser baixados quando você os abrir.')) return;
                await clearPdfCache();
                refresh();
              }}
            >
              <Trash2 size={14} /> Liberar espaço
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** "fichario-2026-12-20.json" → "20/12/2026"; "fichario-conflito-2026-12-20-14-05.json" → "20/12/2026 14:05 (versão guardada num conflito)" */
function backupLabel(name: string) {
  const m = /(\d{4})-(\d\d)-(\d\d)(?:-(\d\d)-(\d\d))?/.exec(name);
  const date = m ? `${m[3]}/${m[2]}/${m[1]}${m[4] ? ` ${m[4]}:${m[5]}` : ''}` : name;
  if (name.includes('conflito')) return `${date} — versão guardada num conflito entre aparelhos`;
  if (name.includes('antes-de')) return `${date} — antes de uma reorganização automática`;
  return `${date} — cópia diária`;
}

function BackupsCard() {
  const { lib, update } = useStore();
  const [names, setNames] = useState<string[] | null>(null);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');

  const load = async () => {
    setBusy('lista');
    setMsg('');
    try {
      setNames(await listBackups());
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  const recover = async (name: string, fromFile?: File) => {
    setBusy(name);
    setMsg('');
    try {
      let backup;
      if (fromFile) {
        try {
          backup = parseLibrary(await fromFile.text()).lib;
        } catch {
          throw new Error('Este arquivo não parece ser uma biblioteca do Fichário (fichario.json).');
        }
      } else backup = await readBackup(name);
      const { lib: merged, summary: s, total } = mergeFromBackup(lib, backup);
      if (!total) {
        setMsg('Este backup não tem nada que esteja faltando na biblioteca atual.');
        return;
      }
      const parts = [
        s.articles && `${s.articles} artigo(s) que não estão na biblioteca`,
        s.newer && `${s.newer} artigo(s) com edições mais recentes que as atuais`,
        s.projects && `${s.projects} projeto(s)`,
        s.themes && `${s.themes} tema(s)`,
        s.connections && `${s.connections} conexão(ões)`,
        s.questions && `${s.questions} pergunta(s) de revisão`,
      ].filter(Boolean);
      if (
        !confirm(
          `Este backup tem:\n• ${parts.join('\n• ')}\n\nRecuperar? Nada da biblioteca atual é apagado. (Se algo da lista foi excluído de propósito depois do backup, ele volta e você pode excluí-lo de novo.)`,
        )
      )
        return;
      update(() => merged);
      setMsg('Recuperado. Confira a biblioteca.');
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="card">
      <div className="card-head">
        <h2>Recuperar de um backup</h2>
      </div>
      <p className="muted small">
        O Fichário guarda uma cópia por dia (últimos 14 dias) e a versão descartada em cada conflito entre aparelhos. Recuperar traz de volta só o que falta na biblioteca atual
        (artigos, projetos, temas, conexões, perguntas) — nada é apagado.
      </p>
      {!names ? (
        <button className="btn ghost" onClick={load} disabled={!!busy}>
          {busy ? <Loader2 size={15} className="spin" /> : <History size={15} />} Ver backups
        </button>
      ) : !names.length ? (
        <p className="small">Nenhum backup encontrado.</p>
      ) : (
        <ul className="backup-list">
          {names.map((n) => (
            <li key={n}>
              <span>{backupLabel(n)}</span>
              <button className="btn sm ghost" disabled={!!busy} onClick={() => recover(n)}>
                {busy === n ? <Loader2 size={13} className="spin" /> : null} Recuperar daqui
              </button>
            </li>
          ))}
        </ul>
      )}
      <label className="btn ghost sm" style={{ marginTop: 10 }}>
        <input
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void recover('arquivo', f);
          }}
        />
        <FileText size={14} /> Recuperar de um arquivo .json
      </label>
      <p className="muted small">
        Para usar uma versão antiga do Google Drive: abra a pasta Fichário no Drive, clique com o botão direito em <code>fichario.json</code> → <b>Informações do arquivo → Gerenciar versões</b>, baixe a
        versão desejada e escolha o arquivo aqui.
      </p>
      {msg && <p className="small">{msg}</p>}
    </div>
  );
}
