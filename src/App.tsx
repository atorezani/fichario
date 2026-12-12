import { useEffect, useState } from 'react';
import { BookMarked, CalendarCheck, FolderKanban, FolderOpen, Highlighter, LayoutDashboard, Library as LibIcon, Plus, Search, Settings, Tags, CloudOff, Check, Loader2, ChevronsLeft, ChevronsRight } from 'lucide-react';
import { StoreProvider, navigate, useRoute, useStore } from './store';
import type { Library } from './lib/types';
import { fsSupported, loadLibrary, pickLibraryFolder, requestPermission, restoreLibrary, libraryName } from './lib/storage';
import Dashboard from './components/Dashboard';
import LibraryView from './components/LibraryView';
import ArticleView from './components/ArticleView';
import GroupsView from './components/GroupsView';
import ProjectsView, { SidebarProjects } from './components/ProjectsView';
import AnnotationsView from './components/AnnotationsView';
import ReviewView from './components/ReviewView';
import SearchView from './components/SearchView';
import SettingsView from './components/SettingsView';
import { getPref, setPref } from './lib/prefs';
import AddArticle from './components/AddArticle';
import { isDue } from './lib/srs';

type Phase = { k: 'loading' } | { k: 'unsupported' } | { k: 'setup' } | { k: 'permission'; name: string } | { k: 'ready'; lib: Library } | { k: 'error'; msg: string };

export default function App() {
  const [phase, setPhase] = useState<Phase>({ k: 'loading' });
  const opfs = new URLSearchParams(location.search).has('opfs');

  const open = async () => {
    try {
      setPhase({ k: 'ready', lib: await loadLibrary() });
    } catch (e) {
      setPhase({ k: 'error', msg: (e as Error).message });
    }
  };

  useEffect(() => {
    if (!fsSupported() && !opfs) return setPhase({ k: 'unsupported' });
    restoreLibrary().then((s) => {
      if (s.status === 'ready') void open();
      else if (s.status === 'needs-permission') setPhase({ k: 'permission', name: s.name });
      else setPhase({ k: 'setup' });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (phase.k === 'ready')
    return (
      <StoreProvider initial={phase.lib}>
        <Shell />
      </StoreProvider>
    );

  return (
    <div className="welcome">
      <div className="welcome-card">
        <div className="brand big">
          <BookMarked size={30} /> Fichário
        </div>
        {phase.k === 'loading' && <p className="muted">Carregando…</p>}
        {phase.k === 'unsupported' && (
          <>
            <h2>Navegador não compatível</h2>
            <p>O Fichário guarda seus dados numa pasta do seu computador, e isso só funciona no Google Chrome ou no Microsoft Edge (versão para computador).</p>
          </>
        )}
        {phase.k === 'setup' && (
          <>
            <h2>Bem-vinda!</h2>
            <p>Para começar, escolha (ou crie) uma pasta no seu computador para ser a sua biblioteca. Ali ficarão os PDFs, os fichamentos e as anotações.</p>
            <p className="muted small">Dica: uma pasta dentro do Google Drive ou do Dropbox garante backup automático na nuvem. Nada é enviado para nenhum servidor do Fichário.</p>
            <button
              className="btn primary lg"
              onClick={async () => {
                try {
                  await pickLibraryFolder();
                  await open();
                } catch (e) {
                  if ((e as Error).name !== 'AbortError') setPhase({ k: 'error', msg: (e as Error).message });
                }
              }}
            >
              <FolderOpen size={18} /> Escolher pasta da biblioteca
            </button>
          </>
        )}
        {phase.k === 'permission' && (
          <>
            <h2>Bem-vinda de volta!</h2>
            <p>
              Por segurança, o Chrome pede a sua confirmação para acessar a pasta <b>{phase.name}</b> novamente.
            </p>
            <button
              className="btn primary lg"
              onClick={async () => {
                if (await requestPermission()) await open();
              }}
            >
              <FolderOpen size={18} /> Abrir biblioteca “{phase.name}”
            </button>
            <button
              className="link"
              onClick={async () => {
                try {
                  await pickLibraryFolder();
                  await open();
                } catch {
                  /* cancelado */
                }
              }}
            >
              Usar outra pasta
            </button>
          </>
        )}
        {phase.k === 'error' && (
          <>
            <h2>Algo deu errado</h2>
            <p className="error">{phase.msg}</p>
            <button className="btn primary" onClick={() => location.reload()}>
              Tentar novamente
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function Shell() {
  const route = useRoute();
  const { lib, saveState } = useStore();
  const [adding, setAdding] = useState<{ project?: string } | null>(null);
  const [q, setQ] = useState(route.view === 'busca' ? route.params.get('q') || '' : '');
  useEffect(() => {
    if (route.view !== 'busca') setQ('');
  }, [route.view]);
  const dueCount = lib.questions.filter((x) => isDue(x.due)).length + lib.articles.filter((a) => a.revisit && isDue(a.revisit.due)).length;

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        document.getElementById('global-search')?.focus();
      }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  // no leitor de PDF o menu fica recolhido (ícones), para sobrar espaço; a escolha é lembrada
  const [navMini, setNavMini] = useState(() => getPref('nav-leitura', 'recolhida') === 'recolhida');

  const nav = [
    { view: 'inicio', label: 'Visão geral', icon: LayoutDashboard },
    { view: 'biblioteca', label: 'Minha biblioteca', icon: LibIcon },
    { view: 'projetos', label: 'Projetos', icon: FolderKanban },
    { view: 'temas', label: 'Temas', icon: Tags },
    { view: 'anotacoes', label: 'Marcações e anotações', icon: Highlighter },
    { view: 'revisoes', label: 'Revisões', icon: CalendarCheck, badge: dueCount },
  ];

  let body;
  switch (route.view) {
    case 'biblioteca':
      body = <LibraryView route={route} onAdd={(project) => setAdding({ project })} />;
      break;
    case 'artigo':
      body = <ArticleView key={route.id} id={route.id!} tab={route.tab} />;
      break;
    case 'projetos':
      body = <ProjectsView />;
      break;
    case 'temas':
      body = <GroupsView />;
      break;
    case 'anotacoes':
      body = <AnnotationsView />;
      break;
    case 'revisoes':
      body = <ReviewView />;
      break;
    case 'busca':
      body = <SearchView q={route.params.get('q') || ''} />;
      break;
    case 'config':
      body = <SettingsView />;
      break;
    default:
      body = <Dashboard onAdd={() => setAdding({})} />;
  }

  const readingPdf = route.view === 'artigo' && route.tab === 'pdf';
  const mini = readingPdf && navMini;

  return (
    <div className={'shell' + (mini ? ' nav-mini' : '')}>
      <aside className="sidebar">
        <div className="brand-row">
          <button className="brand" onClick={() => navigate('inicio')} title="Fichário">
            <BookMarked size={22} /> <span>Fichário</span>
          </button>
          {readingPdf && (
            <button
              className="nav-collapse"
              onClick={() => {
                setNavMini(!navMini);
                setPref('nav-leitura', navMini ? 'aberta' : 'recolhida');
              }}
              aria-label={mini ? 'Mostrar o menu' : 'Recolher o menu para ler'}
              title={mini ? 'Mostrar o menu' : 'Recolher o menu para ler'}
            >
              {mini ? <ChevronsRight size={16} /> : <ChevronsLeft size={16} />}
            </button>
          )}
        </div>
        <nav>
          {nav.map((n) => (
            <div key={n.view} className="nav-group">
              <button className={route.view === n.view ? 'active' : ''} onClick={() => navigate(n.view)} title={n.label}>
                <n.icon size={18} />
                <span>{n.label}</span>
                {!!n.badge && <span className="badge">{n.badge}</span>}
              </button>
              {n.view === 'projetos' && <SidebarProjects activeProject={route.view === 'biblioteca' ? route.params.get('projeto') || '' : ''} activeTheme={route.view === 'biblioteca' ? route.params.get('tema') || '' : ''} />}
            </div>
          ))}
        </nav>
        <div className="sidebar-foot">
          <button className={route.view === 'config' ? 'active' : ''} onClick={() => navigate('config')} title="Configurações">
            <Settings size={18} />
            <span>Configurações</span>
          </button>
          <div className="lib-name" title="Pasta da biblioteca">
            <FolderOpen size={13} /> {libraryName() || 'teste'}
          </div>
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <div className="search-box">
            <Search size={16} />
            <input
              id="global-search"
              placeholder="Buscar artigos, autores, conceitos, marcações ou anotações  (Ctrl+K)"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                if (e.target.value.trim().length >= 2) navigate(`busca?q=${encodeURIComponent(e.target.value)}`);
              }}
              onKeyDown={(e) => e.key === 'Enter' && navigate(`busca?q=${encodeURIComponent(q)}`)}
            />
          </div>
          <span className={`save-state ${saveState}`}>
            {saveState === 'saved' && (
              <>
                <Check size={14} /> Salvo
              </>
            )}
            {saveState === 'saving' && (
              <>
                <Loader2 size={14} className="spin" /> Salvando…
              </>
            )}
            {saveState === 'error' && (
              <>
                <CloudOff size={14} /> Erro ao salvar
              </>
            )}
          </span>
          <button className="btn primary" onClick={() => setAdding({})}>
            <Plus size={16} /> Adicionar artigo
          </button>
        </header>
        <main className={'content' + (route.view === 'artigo' && route.tab === 'pdf' ? ' flush' : '')}>{body}</main>
      </div>
      {adding && <AddArticle onClose={() => setAdding(null)} defaultProject={adding.project} />}
    </div>
  );
}
