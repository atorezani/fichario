import { useState } from 'react';
import { Download, FileText, FolderOpen, Import, Loader2 } from 'lucide-react';
import { Modal } from './ui';
import { GROUP_COLORS, type Article, type Library } from '../lib/types';
import { downloadText, libraryName, pickLibraryFolder, savePdf } from '../lib/storage';
import { bibtex } from '../lib/citation';
import { parseZoteroRdf, sourceFromDirectory, sourceFromFiles, type ZoteroItem, type ZoteroSource } from '../lib/zotero';
import { nowIso, today, uid } from '../lib/util';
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

        <div className="card">
          <div className="card-head">
            <h2>Pasta da biblioteca</h2>
          </div>
          <p>
            Pasta atual: <b>{libraryName() || '(armazenamento de teste)'}</b>
          </p>
          <p className="muted small">
            Os dados ficam em <code>fichario.json</code>, os PDFs em <code>pdfs/</code> e um backup diário em <code>backups/</code> (últimos 14 dias). Se a pasta estiver no Google Drive
            ou Dropbox, tudo fica salvo também na nuvem.
          </p>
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
  const [extraProject, setExtraProject] = useState('');
  const [items, setItems] = useState<ZoteroItem[] | null>(null);
  const [error, setError] = useState('');
  const [collectionsAsProjects, setCAP] = useState(true);
  const [tagsAsThemes, setTAT] = useState(true);
  const [progress, setProgress] = useState<string>('');
  const [done, setDone] = useState<string>('');

  const existingDois = new Set(lib.articles.map((a) => a.doi.toLowerCase()).filter(Boolean));
  const existingTitles = new Set(lib.articles.map((a) => a.title.toLowerCase().trim()));
  const isDup = (it: ZoteroItem) => (it.doi && existingDois.has(it.doi)) || existingTitles.has(it.title.toLowerCase().trim());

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
    const projects = [...lib.projects];
    const themes = [...lib.themes];
    const ensure = (list: typeof projects, name: string) => {
      let g = list.find((x) => x.name.toLowerCase() === name.toLowerCase());
      if (!g) {
        g = { id: uid(), name, description: '', color: GROUP_COLORS[list.length % GROUP_COLORS.length], createdAt: nowIso() };
        list.push(g);
      }
      return g.id;
    };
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
        projectIds: [
          ...new Set([...(collectionsAsProjects ? it.collections.map((c) => ensure(projects, c)) : []), ...(extraProject.trim() ? [ensure(projects, extraProject.trim())] : [])]),
        ],
        themeIds: tagsAsThemes ? it.tags.map((t) => ensure(themes, t)) : [],
      });
      if (it.pdfPath) {
        try {
          const f = await source.getFile(it.pdfPath);
          await savePdf(`${a.id}.pdf`, f);
          a.pdfFile = `${a.id}.pdf`;
          pdfs++;
        } catch {
          missing++;
        }
      }
      newArticles.push(a);
    }
    update((l: Library) => ({ ...l, projects, themes, articles: [...newArticles, ...l.articles] }));
    setProgress('');
    setDone(`${newArticles.length} artigos importados, ${pdfs} com PDF.${missing ? ` ${missing} PDFs não foram encontrados na pasta.` : ''}`);
  };

  const dups = items?.filter(isDup).length ?? 0;
  const withPdf = items?.filter((i) => i.pdfPath).length ?? 0;
  const cols = new Set(items?.flatMap((i) => i.collections));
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
              <b>{withPdf}</b> com PDF
            </li>
            {dups > 0 && (
              <li>
                <b>{dups}</b> já estão na biblioteca (serão ignorados)
              </li>
            )}
          </ul>
          <label className="check-line">
            <input type="checkbox" checked={collectionsAsProjects} onChange={(e) => setCAP(e.target.checked)} />
            Transformar coleções do Zotero em projetos ({cols.size})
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
          {withPdf === 0 && <p className="warn small">Nenhum PDF foi encontrado na exportação. Os artigos entram só com os dados; você pode anexar os PDFs depois, na aba “Ler PDF”.</p>}
          {progress && (
            <p className="info">
              <Loader2 size={15} className="spin" /> {progress}
            </p>
          )}
          <div className="modal-foot">
            <button className="btn ghost" onClick={onClose} disabled={!!progress}>
              Cancelar
            </button>
            <button className="btn primary" onClick={run} disabled={!!progress || items.length === dups}>
              Importar {items.length - dups} artigos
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
