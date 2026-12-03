import { BookOpen, CalendarCheck, Highlighter, NotebookPen, Plus, Check } from 'lucide-react';
import { ArticleRow, Cover, Empty, GroupChip, ProgressBar, ProgressRing, RichTitle } from './ui';
import { STATUS_LABEL, categoryInfo } from '../lib/types';
import { isActiveStage } from '../lib/stages';
import { isDue, nextRevisit } from '../lib/srs';
import { progressOf, readTextPages, shortAuthors, textPages, timeAgo, today } from '../lib/util';
import { navigate, useStore } from '../store';
import { inProject } from '../lib/groups';

export default function Dashboard({ onAdd }: { onAdd: () => void }) {
  const { lib, updateArticle, logReview } = useStore();
  const { articles } = lib;
  const highlights = articles.flatMap((a) => a.highlights.map((h) => ({ ...h, article: a })));
  const notesCount = articles.reduce((n, a) => n + a.notes.length, 0);
  const dueQuestions = lib.questions.filter((q) => isDue(q.due));
  const dueArticles = articles.filter((a) => a.revisit && isDue(a.revisit.due));
  const reviewedToday = lib.reviewLog[today()] || 0;
  const totalToday = reviewedToday + dueQuestions.length + dueArticles.length;

  const reading = articles
    .filter((a) => a.status !== 'concluido' && a.status !== 'descartado' && (isActiveStage(a.status) || (a.readPages?.length || 0) > 0))
    .sort((a, b) => (b.openedAt || b.updatedAt).localeCompare(a.openedAt || a.updatedAt))[0];
  const recent = [...articles].sort((a, b) => (b.openedAt || b.createdAt).localeCompare(a.openedAt || a.createdAt)).slice(0, 4);
  const recentAnn = [
    ...highlights.map((h) => ({ kind: 'h' as const, id: h.id, text: h.comment || h.text, cat: h.category, at: h.createdAt, article: h.article })),
    ...articles.flatMap((a) => a.notes.map((n) => ({ kind: 'n' as const, id: n.id, text: n.text, cat: n.category, at: n.updatedAt, article: a }))),
  ]
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 4);

  const hour = new Date().getHours();
  const greet = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite';

  if (!articles.length)
    return (
      <div className="page">
        <h1 className="page-title">{greet}{lib.settings.userName ? `, ${lib.settings.userName}` : ''}!</h1>
        <div className="card center-card">
          <Empty icon={<BookOpen />} title="Sua biblioteca está vazia">
            <p className="muted">Adicione um artigo pelo DOI ou PDF, ou importe uma coleção do Zotero em Configurações.</p>
            <div className="row-gap">
              <button className="btn primary" onClick={onAdd}>
                <Plus size={15} /> Adicionar artigo
              </button>
              <button className="btn ghost" onClick={() => navigate('config')}>
                Importar do Zotero
              </button>
            </div>
          </Empty>
        </div>
      </div>
    );

  return (
    <div className="page dash">
      <div className="dash-main">
        <div>
          <h1 className="page-title">
            {greet}
            {lib.settings.userName ? `, ${lib.settings.userName}` : ''}
          </h1>
          <p className="muted">Continue conectando as ideias da sua pesquisa.</p>
        </div>

        <div className="stats">
          <button className="stat" onClick={() => navigate('biblioteca')}>
            <BookOpen size={22} />
            <span>Artigos salvos</span>
            <b>{articles.length}</b>
          </button>
          <button className="stat" onClick={() => navigate('anotacoes')}>
            <Highlighter size={22} />
            <span>Marcações</span>
            <b>{highlights.length}</b>
          </button>
          <button className="stat" onClick={() => navigate('anotacoes')}>
            <NotebookPen size={22} />
            <span>Anotações</span>
            <b>{notesCount}</b>
          </button>
          <button className="stat accent" onClick={() => navigate('revisoes')}>
            <CalendarCheck size={22} />
            <span>Revisões pendentes</span>
            <b>{dueQuestions.length + dueArticles.length}</b>
          </button>
        </div>

        {reading && (
          <section>
            <div className="section-head">
              <h2>Continue lendo</h2>
              <button className="link" onClick={() => navigate('biblioteca?status=leitura')}>
                Ver todos em leitura completa →
              </button>
            </div>
            <div className="card continue" onClick={() => navigate(`artigo/${reading.id}/pdf`)} role="button">
              <Cover article={reading} size="lg" />
              <div className="continue-main">
                <h3>
                  <RichTitle text={reading.title} />
                </h3>
                <div className="meta">
                  {shortAuthors(reading.authors)} · {reading.year}
                  {reading.journal && <> · <i>{reading.journal}</i></>}
                </div>
                {reading.fichamento.tema && <p className="small clamp-2">{reading.fichamento.tema}</p>}
                <div className="row-progress wide">
                  <ProgressBar value={progressOf(reading)} />
                  <span className="muted small">
                    {reading.numPages ? `${STATUS_LABEL[reading.status]} · texto lido: ${readTextPages(reading)} de ${textPages(reading)} páginas` : `${STATUS_LABEL[reading.status]} · sem PDF`}
                  </span>
                </div>
              </div>
              <ProgressRing value={progressOf(reading)} size={64} />
            </div>
          </section>
        )}

        <section>
          <div className="section-head">
            <h2>Minha biblioteca</h2>
            <button className="btn primary sm" onClick={onAdd}>
              <Plus size={14} /> Adicionar artigo
            </button>
          </div>
          <div className="card list-card">
            {recent.map((a) => (
              <ArticleRow key={a.id} article={a} />
            ))}
          </div>
        </section>

        {recentAnn.length > 0 && (
          <section>
            <div className="section-head">
              <h2>Anotações recentes</h2>
              <button className="link" onClick={() => navigate('anotacoes')}>
                Ver todas →
              </button>
            </div>
            <div className="card list-card">
              {recentAnn.map((n) => (
                <div key={n.id} className="ann-row" onClick={() => navigate(`artigo/${n.article.id}/${n.kind === 'h' ? 'marcacoes' : 'anotacoes'}`)} role="button">
                  <i style={{ background: n.cat === 'geral' ? 'var(--border-strong)' : categoryInfo(n.cat).solid }} />
                  <div>
                    <p className="clamp-2">{n.text}</p>
                    <span className="muted small">
                      {timeAgo(n.at)} · em <b><RichTitle text={n.article.title} max={70} /></b>
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      <aside className="dash-side">
        <div className="card">
          <div className="card-head">
            <h2>Revisar hoje</h2>
          </div>
          <span className="muted small">
            {reviewedToday} de {totalToday} concluídas
          </span>
          <ProgressBar value={totalToday ? reviewedToday / totalToday : 1} />
          <ul className="today">
            {dueArticles.slice(0, 6).map((a) => (
              <li key={a.id}>
                <button
                  className="check"
                  aria-label="Marcar revisita como feita"
                  onClick={() => {
                    updateArticle(a.id, (x) => ({ revisit: nextRevisit(x) }), false);
                    logReview();
                  }}
                >
                  <Check size={12} />
                </button>
                <button className="link" onClick={() => navigate(`artigo/${a.id}`)}>
                  Revisitar: <RichTitle text={a.title} max={60} />
                </button>
              </li>
            ))}
            {!dueArticles.length && !dueQuestions.length && <li className="muted small">Nada pendente. Ótimo trabalho!</li>}
          </ul>
          {dueQuestions.length > 0 && (
            <button className="btn primary block" onClick={() => navigate('revisoes')}>
              Revisar {dueQuestions.length} pergunta{dueQuestions.length > 1 ? 's' : ''}
            </button>
          )}
        </div>

        <div className="card">
          <div className="card-head">
            <h2>Projetos</h2>
            <button className="link" onClick={() => navigate('projetos')}>
              Gerenciar →
            </button>
          </div>
          <div className="group-list">
            {lib.projects
              .filter((p) => !p.parentId || !lib.projects.some((x) => x.id === p.parentId))
              .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
              .map((p) => (
                <button key={p.id} className="group-line" onClick={() => navigate(`biblioteca?projeto=${p.id}`)}>
                  <span className="dot" style={{ background: p.color }} />
                  {p.name}
                  <span className="muted">{articles.filter((a) => inProject(a, lib.projects, p.id)).length}</span>
                </button>
              ))}
            {!lib.projects.length && <span className="muted small">Nenhum projeto criado.</span>}
          </div>
        </div>

        <div className="card">
          <div className="card-head">
            <h2>Temas da pesquisa</h2>
            <button className="link" onClick={() => navigate('temas')}>
              Gerenciar →
            </button>
          </div>
          <div className="chips wrap">
            {lib.themes.map((t) => (
              <button key={t.id} className="plain" onClick={() => navigate(`biblioteca?tema=${t.id}`)}>
                <GroupChip group={t} />
              </button>
            ))}
            {!lib.themes.length && <span className="muted small">Nenhum tema criado.</span>}
          </div>
        </div>
      </aside>
    </div>
  );

}
