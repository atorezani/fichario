import { useMemo, useState } from 'react';
import { BookOpenCheck, Check, PartyPopper } from 'lucide-react';
import { Empty, ProgressBar } from './ui';
import { GRADES, isDue, nextRevisit, previewInterval, schedule, REVISIT_STEPS } from '../lib/srs';
import { addDays, formatDate, today } from '../lib/util';
import { navigate, useStore } from '../store';

export default function ReviewView() {
  const { lib, updateQuestion, updateArticle, logReview } = useStore();
  const [project, setProject] = useState('');
  const inProject = (articleId: string) => !project || lib.articles.find((a) => a.id === articleId)?.projectIds.includes(project);

  // a fila é fixada no início da sessão para não "pular" enquanto você responde
  const [queue, setQueue] = useState<string[] | null>(null);
  const [idx, setIdx] = useState(0);
  const [showAnswer, setShowAnswer] = useState(false);

  const due = lib.questions.filter((q) => isDue(q.due) && inProject(q.articleId));
  const dueArticles = lib.articles.filter((a) => a.revisit && isDue(a.revisit.due) && (!project || a.projectIds.includes(project)));
  const upcoming = useMemo(() => {
    const out: { date: string; n: number }[] = [];
    for (let i = 1; i <= 14; i++) {
      const d = addDays(today(), i);
      const n = lib.questions.filter((q) => q.due === d).length + lib.articles.filter((a) => a.revisit?.due === d).length;
      out.push({ date: d, n });
    }
    return out;
  }, [lib.questions, lib.articles]);
  const maxUp = Math.max(1, ...upcoming.map((u) => u.n));

  const streak = useMemo(() => {
    let s = 0;
    let d = today();
    if (!lib.reviewLog[d]) d = addDays(d, -1);
    while (lib.reviewLog[d]) {
      s++;
      d = addDays(d, -1);
    }
    return s;
  }, [lib.reviewLog]);

  const current = queue && idx < queue.length ? lib.questions.find((q) => q.id === queue[idx]) : undefined;
  const article = current && lib.articles.find((a) => a.id === current.articleId);

  if (queue) {
    if (!current) {
      return (
        <div className="page">
          <div className="card center-card">
            <Empty icon={<PartyPopper />} title="Sessão concluída!">
              <p className="muted">Você revisou {queue.length} pergunta{queue.length > 1 ? 's' : ''}.</p>
              <button className="btn primary" onClick={() => setQueue(null)}>
                Voltar
              </button>
            </Empty>
          </div>
        </div>
      );
    }
    return (
      <div className="page">
        <div className="review-session">
          <div className="review-top">
            <span className="muted small">
              {idx + 1} de {queue.length}
            </span>
            <ProgressBar value={idx / queue.length} />
            <button className="link" onClick={() => setQueue(null)}>
              Encerrar
            </button>
          </div>
          <div className="card flash-card">
            <button className="link small muted" onClick={() => navigate(`artigo/${article?.id}`)}>
              {article?.title}
            </button>
            <h2 className="pre">{current.prompt}</h2>
            {showAnswer ? (
              <>
                <hr />
                <p className="pre answer-text">{current.answer || <span className="muted">(sem resposta registrada)</span>}</p>
                <div className="grades">
                  {GRADES.map((g) => (
                    <button
                      key={g.key}
                      className={`grade ${g.key}`}
                      onClick={() => {
                        updateQuestion(current.id, schedule(current, g.key));
                        logReview();
                        setShowAnswer(false);
                        setIdx((i) => i + 1);
                      }}
                    >
                      {g.label}
                      <small>{previewInterval(current, g.key)}</small>
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <button className="btn primary" onClick={() => setShowAnswer(true)} autoFocus>
                Mostrar resposta
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1 className="page-title">Revisões</h1>
          <p className="muted">Repetição espaçada das suas perguntas e revisitas periódicas aos artigos lidos.</p>
        </div>
        <select value={project} onChange={(e) => setProject(e.target.value)} aria-label="Projeto">
          <option value="">Todos os projetos</option>
          {lib.projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>

      <div className="stats">
        <div className="stat">
          <span>Perguntas para hoje</span>
          <b>{due.length}</b>
        </div>
        <div className="stat">
          <span>Artigos para revisitar</span>
          <b>{dueArticles.length}</b>
        </div>
        <div className="stat">
          <span>Revisões hoje</span>
          <b>{lib.reviewLog[today()] || 0}</b>
        </div>
        <div className="stat accent">
          <span>Dias seguidos</span>
          <b>{streak}</b>
        </div>
      </div>

      <div className="two-col">
        <div className="card">
          <div className="card-head">
            <h2>Perguntas</h2>
          </div>
          {due.length ? (
            <>
              <p>
                Você tem <b>{due.length}</b> pergunta{due.length > 1 ? 's' : ''} para revisar hoje.
              </p>
              <button
                className="btn primary"
                onClick={() => {
                  setQueue([...due].sort(() => Math.random() - 0.5).map((q) => q.id));
                  setIdx(0);
                  setShowAnswer(false);
                }}
              >
                <BookOpenCheck size={16} /> Começar revisão
              </button>
            </>
          ) : (
            <p className="muted">
              {lib.questions.length ? 'Nenhuma pergunta pendente hoje.' : 'Crie perguntas na aba “Perguntas de revisão” de cada artigo.'}
            </p>
          )}

          <h3 className="mt">Próximos 14 dias</h3>
          <div className="upcoming">
            {upcoming.map((u) => (
              <div key={u.date} title={`${formatDate(u.date)}: ${u.n}`}>
                <div className="bar" style={{ height: `${(u.n / maxUp) * 100}%` }} />
                <span>{new Date(u.date + 'T12:00').getDate()}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="card">
          <div className="card-head">
            <h2>Revisitar artigos</h2>
          </div>
          <p className="muted small">
            Quando você marca um artigo como “Lido”, ele volta para revisita após {REVISIT_STEPS.map((d) => (d < 30 ? `${d} dias` : d < 365 ? `${d / 30} m` : '1 ano')).join(', ')}. Releia o fichamento e
            as marcações e confirme.
          </p>
          {!dueArticles.length && <p className="muted">Nenhum artigo para revisitar hoje.</p>}
          {dueArticles.map((a) => (
            <div key={a.id} className="revisit">
              <button className="link conn-title" onClick={() => navigate(`artigo/${a.id}`)}>
                {a.title}
              </button>
              <button
                className="btn ghost sm"
                onClick={() => {
                  updateArticle(a.id, (x) => ({ revisit: nextRevisit(x) }), false);
                  logReview();
                }}
              >
                <Check size={14} /> Revisitado
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
