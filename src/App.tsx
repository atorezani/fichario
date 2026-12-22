import { useEffect, useState } from 'react';
import { BookMarked, CalendarCheck, FolderKanban, FolderOpen, Highlighter, LayoutDashboard, Library as LibIcon, Plus, Search, Settings, Tags, CloudOff, Check, Loader2, ChevronsLeft, ChevronsRight, Cloud, RefreshCw, AlertTriangle, Trash2 } from 'lucide-react';
import { StoreProvider, navigate, useRoute, useStore } from './store';
import type { Library } from './lib/types';
import { fsSupported, loadLibrary, pickLibraryFolder, requestPermission, restoreLibrary, libraryName, openDrive, storageMode, readCachedLibrary } from './lib/storage';
import { connectGoogle, hasValidToken, preloadGoogle, AuthNeeded } from './lib/drive';
import Dashboard from './components/Dashboard';
import LibraryView from './components/LibraryView';
import ArticleView from './components/ArticleView';
import GroupsView from './components/GroupsView';
import ProjectsView, { SidebarProjects } from './components/ProjectsView';
import AnnotationsView from './components/AnnotationsView';
import ReviewView from './components/ReviewView';
import SearchView from './components/SearchView';
import SettingsView from './components/SettingsView';
import TrashView from './components/TrashView';
import { getPref, setPref } from './lib/prefs';
import { updateNow } from './lib/pwa';
import AddArticle from './components/AddArticle';
import { isDue } from './lib/srs';

type Phase = { k: 'loading' } | { k: 'setup' } | { k: 'drive'; busy?: boolean; msg?: string } | { k: 'permission'; name: string } | { k: 'ready'; lib: Library; pending?: boolean } | { k: 'error'; msg: string };

export default function App() {
  const [phase, setPhase] = useState<Phase>({ k: 'loading' });
  const opfs = new URLSearchParams(location.search).has('opfs');

  const open = async () => {
    try {
      setPhase({ k: 'ready', lib: await loadLibrary() });
    } catch (e) {
      if (e instanceof AuthNeeded) setPhase({ k: 'drive' });
      else setPhase({ k: 'error', msg: (e as Error).message });
    }
  };

  /** Login no Google (precisa vir direto do clique) e abre a biblioteca do Drive. */
  const startDrive = async () => {
    setPhase({ k: 'drive', busy: true });
    try {
      await connectGoogle();
      await openDrive();
      await open();
    } catch (e) {
      setPhase({ k: 'drive', msg: (e as Error).message });
    }
  };

  useEffect(() => {
    restoreLibrary().then(async (s) => {
      if (s.status === 'drive') {
        void preloadGoogle().catch(() => {});
        // abre na hora com a cópia guardada neste aparelho (funciona sem internet); o Drive sincroniza em seguida
        const cached = await readCachedLibrary();
        if (cached) return setPhase({ k: 'ready', lib: cached.lib, pending: cached.pending });
        if (hasValidToken()) {
          openDrive()
            .then(open)
            .catch((e) => setPhase(e instanceof AuthNeeded ? { k: 'drive' } : { k: 'error', msg: (e as Error).message }));
        } else setPhase({ k: 'drive' });
      } else if (s.status === 'ready') void open();
      else if (s.status === 'needs-permission') setPhase({ k: 'permission', name: s.name });
      else setPhase({ k: 'setup' });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (phase.k === 'setup') void preloadGoogle().catch(() => {});
  }, [phase.k]);
  void opfs;

  if (phase.k === 'ready')
    return (
      <StoreProvider initial={phase.lib} pendingAtStart={!!phase.pending}>
        <Shell />
        <UpdateBanner />
      </StoreProvider>
    );

  return (
    <div className="welcome">
      <UpdateBanner />
      <div className="welcome-card">
        <div className="brand big">
          <BookMarked size={30} /> Fichário
        </div>
        {phase.k === 'loading' && <p className="muted">Carregando…</p>}
        {phase.k === 'setup' && (
          <>
            <h2>Bem-vinda!</h2>
            <p>Escolha onde a sua biblioteca vai morar. Ali ficarão os PDFs, os fichamentos e as anotações.</p>
            <div className="setup-choices">
              <button className="setup-choice" onClick={startDrive}>
                <Cloud size={22} />
                <b>No meu Google Drive</b>
                <span>Abre no computador, no tablet e no celular. Os dados ficam numa pasta “Fichário” do seu Drive.</span>
              </button>
              {fsSupported() && (
                <button
                  className="setup-choice"
                  onClick={async () => {
                    try {
                      await pickLibraryFolder();
                      await open();
                    } catch (e) {
                      if ((e as Error).name !== 'AbortError') setPhase({ k: 'error', msg: (e as Error).message });
                    }
                  }}
                >
                  <FolderOpen size={22} />
                  <b>Numa pasta deste computador</b>
                  <span>Só neste computador (Chrome ou Edge). Dá para levar para o Drive depois, em Configurações.</span>
                </button>
              )}
            </div>
            <p className="muted small">Nada é enviado para nenhum servidor do Fichário: o app fala direto com o seu Drive ou com a sua pasta.</p>
          </>
        )}
        {phase.k === 'drive' && (
          <>
            <h2>Bem-vinda de volta!</h2>
            <p>Sua biblioteca está no Google Drive. Por segurança, o Google pede para você confirmar a conexão.</p>
            {phase.msg && <p className="error small">{phase.msg}</p>}
            <button className="btn primary lg" onClick={startDrive} disabled={phase.busy}>
              {phase.busy ? <Loader2 size={18} className="spin" /> : <Cloud size={18} />} {phase.busy ? 'Conectando…' : 'Conectar ao Google Drive'}
            </button>
            {fsSupported() && (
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
                Usar uma pasta deste computador
              </button>
            )}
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
  const { lib } = useStore();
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
    case 'lixeira':
      body = <TrashView />;
      break;
    default:
      body = <Dashboard onAdd={() => setAdding({})} />;
  }

  const readingPdf = route.view === 'artigo' && route.tab === 'pdf';
  // tablet em pé / telas estreitas: o menu fica sempre só com ícones e abre por cima do conteúdo
  const narrow = useNarrow();
  const [overlayOpen, setOverlayOpen] = useState(false);
  useEffect(() => setOverlayOpen(false), [route.view, route.id, route.tab, route.params.toString()]);
  const mini = narrow || (readingPdf && navMini);
  const overlay = narrow && overlayOpen;

  return (
    <div className={'shell' + (mini && !overlay ? ' nav-mini' : '') + (narrow ? ' narrow' : '') + (overlay ? ' nav-overlay' : '')}>
      {overlay && <div className="nav-scrim" onClick={() => setOverlayOpen(false)} />}
      <aside className="sidebar">
        <div className="brand-row">
          <button className="brand" onClick={() => navigate('inicio')} title="Fichário">
            <BookMarked size={22} /> <span>Fichário</span>
          </button>
          {(readingPdf || narrow) && (
            <button
              className="nav-collapse"
              onClick={() => {
                if (narrow) return setOverlayOpen(!overlayOpen);
                setNavMini(!navMini);
                setPref('nav-leitura', navMini ? 'aberta' : 'recolhida');
              }}
              aria-label={mini && !overlay ? 'Mostrar o menu' : 'Recolher o menu'}
              title={mini && !overlay ? 'Mostrar o menu' : 'Recolher o menu'}
            >
              {mini && !overlay ? <ChevronsRight size={16} /> : <ChevronsLeft size={16} />}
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
          <button className={route.view === 'lixeira' ? 'active' : ''} onClick={() => navigate('lixeira')} title="Lixeira">
            <Trash2 size={18} />
            <span>Lixeira</span>
            {!!lib.trash?.length && <span className="badge muted-badge">{lib.trash.length}</span>}
          </button>
          <button className={route.view === 'config' ? 'active' : ''} onClick={() => navigate('config')} title="Configurações">
            <Settings size={18} />
            <span>Configurações</span>
          </button>
          <div className="lib-name" title="Pasta da biblioteca">
            {storageMode() === 'drive' ? <Cloud size={13} /> : <FolderOpen size={13} />} {libraryName() || 'teste'}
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
          <SaveIndicator />
          <button className="btn primary" onClick={() => setAdding({})}>
            <Plus size={16} /> <span>Adicionar artigo</span>
          </button>
        </header>
        <main className={'content' + (route.view === 'artigo' && route.tab === 'pdf' ? ' flush' : '')}>{body}</main>
      </div>
      {adding && <AddArticle onClose={() => setAdding(null)} defaultProject={adding.project} />}
    </div>
  );
}

function SaveIndicator() {
  const { saveState, syncNote, reconnect, keepMine, useTheirs } = useStore();
  const online = useOnline();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const run = (fn: () => Promise<void>) => async () => {
    setBusy(true);
    setErr('');
    try {
      await fn();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const drive = storageMode() === 'drive';
  if (drive && !online && saveState !== 'conflict')
    return (
      <span className="save-state offline" title="Tudo o que você fizer fica guardado neste aparelho e vai para o Google Drive quando a internet voltar.">
        <CloudOff size={14} /> Sem internet — {saveState === 'saving' ? 'salvando neste aparelho…' : 'salvo neste aparelho'}
      </span>
    );
  if (saveState === 'auth')
    return (
      <span className="save-state alert">
        <AlertTriangle size={14} /> A conexão com o Drive expirou. Suas mudanças estão guardadas neste aparelho.
        <button className="btn sm primary" disabled={busy} onClick={run(reconnect)}>
          <RefreshCw size={13} /> Reconectar
        </button>
        {err && <span className="error small">{err}</span>}
      </span>
    );
  if (saveState === 'conflict')
    return (
      <span className="save-state alert">
        <AlertTriangle size={14} /> A biblioteca foi alterada em outro aparelho.
        <button className="btn sm" disabled={busy} onClick={run(useTheirs)} title="Carrega o que foi feito no outro aparelho. A versão desta tela fica guardada em backups/.">
          Usar a do outro aparelho
        </button>
        <button
          className="btn sm ghost"
          disabled={busy}
          onClick={() => confirm('Gravar a versão desta tela por cima? O que foi feito no outro aparelho desde a última sincronização será perdido (fica só no histórico do Drive).') && run(keepMine)()}
        >
          Manter a desta tela
        </button>
        {err && <span className="error small">{err}</span>}
      </span>
    );
  return (
    <span className={`save-state ${saveState}`}>
      {syncNote ? (
        <>
          <RefreshCw size={14} /> {syncNote}
        </>
      ) : saveState === 'saved' ? (
        <>
          <Check size={14} /> Salvo{storageMode() === 'drive' ? ' no Drive' : ''}
        </>
      ) : saveState === 'saving' ? (
        <>
          <Loader2 size={14} className="spin" /> Salvando…
        </>
      ) : (
        <>
          <CloudOff size={14} /> {drive ? 'Sem conexão com o Drive — salvo neste aparelho, tentando de novo' : 'Erro ao salvar'}
        </>
      )}
    </span>
  );
}

function useNarrow(query = '(max-width: 900px)') {
  const [m, setM] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setM(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [query]);
  return m;
}

function useOnline() {
  const [on, setOn] = useState(() => navigator.onLine);
  useEffect(() => {
    const up = () => setOn(true);
    const down = () => setOn(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => {
      window.removeEventListener('online', up);
      window.removeEventListener('offline', down);
    };
  }, []);
  return on;
}

function UpdateBanner() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const on = () => setShow(true);
    window.addEventListener('fichario-nova-versao', on);
    return () => window.removeEventListener('fichario-nova-versao', on);
  }, []);
  if (!show) return null;
  return (
    <div className="update-banner" role="status">
      <RefreshCw size={15} /> Há uma versão nova do Fichário.
      <button className="btn sm primary" onClick={() => void updateNow()}>
        Atualizar agora
      </button>
      <button className="btn sm ghost" onClick={() => setShow(false)}>
        Depois
      </button>
    </div>
  );
}
