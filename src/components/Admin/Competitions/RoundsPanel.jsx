import React, { useEffect, useState, useCallback } from 'react';
import { Plus, MapPin, Mountain, Clock, ChevronRight } from 'lucide-react';
import { listRounds, listCourses, listRaceSeries } from '../../../utils/cupAdmin';
import RoundForm from './RoundForm';
import '../../../styles/v2-admin.css';
import { reportServerError } from '../../../utils/serverError';

const DATE_STATUS_LABEL = { provavel: 'Provável', confirmada: 'Confirmada', adiada: 'Adiada', cancelada: 'Cancelada' };
const DATE_STATUS_TONE = { provavel: '', confirmada: 'is-ok', adiada: 'is-warn', cancelada: 'is-danger' };

/* As jornadas de uma edição (specs/trofeu.md §6.2), 2026-09-26. Lista +
   modal de criar/editar (RoundForm, que trata do "Confirmar jornada" e dos
   percursos). Fase 4: `adapter` (o results_adapter da edição) valida o link
   dos resultados no RoundForm; `onRoundsChanged` recebe as jornadas a cada
   leitura (a guarda do "Fechar edição", no detalhe da edição). */
export default function RoundsPanel({ edition, competition, readOnly, adapter = null, onRoundsChanged }) {
  const [rounds, setRounds] = useState(null);
  const [coursesByRound, setCoursesByRound] = useState({});
  const [series, setSeries] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [editingRound, setEditingRound] = useState(null); // round | 'new' | null

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [roundsRes, seriesRes] = await Promise.all([
      listRounds(edition.id),
      listRaceSeries(competition?.id),
    ]);
    if (!roundsRes.ok) { setError(reportServerError(roundsRes.error, 'admin_cup_roundspanel', 'Falha ao carregar jornadas.')); setLoading(false); return; }
    setSeries(seriesRes.ok ? seriesRes.data : []);
    setRounds(roundsRes.data);
    // O detalhe da edição usa-as na guarda do "Fechar edição" (Fase 4).
    onRoundsChanged?.(roundsRes.data);
    const coursesRes = await listCourses(roundsRes.data.map((r) => r.id));
    const grouped = {};
    for (const c of (coursesRes.ok ? coursesRes.data : [])) {
      (grouped[c.round_id] ||= []).push(c);
    }
    setCoursesByRound(grouped);
    setLoading(false);
    // onRoundsChanged fica fora das dependências: mudar a função não pede
    // outra leitura.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edition.id, competition?.id]);

  useEffect(() => { load(); }, [load]);

  // Apagar ou fechar (Cancelar/X) tira o modal e relê a lista. Guardar (o
  // "Guardar" normal ou "Confirmar jornada") NÃO fecha o modal — só relê os
  // dados, para o admin continuar a mexer nos percursos sem reabrir tudo.
  // O modal passa a editar a linha gravada (uma jornada acabada de criar
  // deixa de ser 'new').
  const handleClosed = () => { setEditingRound(null); load(); };
  const handleSaved = (row) => { if (row) setEditingRound(row); load(); };

  // O ecrã de carregamento (e o de erro) só na 1.ª leitura: nas releituras
  // depois de gravar, trocar o painel desmontava o RoundForm, que voltava a
  // montar com a jornada de antes — um 2.º "Criar jornada" duplicava-a e um
  // 2.º "Guardar" regravava os valores antigos (revisão pré-deploy da Fase 1,
  // 2026-09-26).
  if (rounds === null) {
    if (error) return <p className="v2-adm-err v2-adm-center" role="alert">{error}</p>;
    return <p className="v2-adm-loading" role="status"><span className="v2-adm-spin" aria-hidden="true" /> A carregar as jornadas…</p>;
  }

  const nextRoundNo = rounds.length ? Math.max(...rounds.map((r) => r.round_no || 0)) + 1 : 1;

  return (
    <div className="v2-adm-stack" aria-busy={loading || undefined}>
      {error && <p role="alert" className="v2-adm-err v2-adm-center">{error}</p>}
      {!readOnly && (
        <button type="button" onClick={() => setEditingRound('new')} className="v2-adm-btn is-add">
          <Plus size={16} aria-hidden="true" /> Nova jornada
        </button>
      )}

      {rounds.length === 0 ? (
        <p className="v2-adm-empty">Sem jornadas ainda. O calendário nunca vai por migração (§9.1 da spec).</p>
      ) : (
        <ul className="v2-adm-list" aria-label="Jornadas">
          {rounds.map((r) => {
            const courses = coursesByRound[r.id] || [];
            return (
              <li key={r.id}>
                <button type="button" onClick={() => setEditingRound(r)} className="v2-row v2-adm-rowbtn">
                  <span className="v2-adm-grow">
                    <span className="v2-adm-t">J{r.round_no} · {r.name}</span>
                    <span className="v2-adm-m">
                      {r.date ? new Date(r.date).toLocaleDateString('pt-PT') : 'Sem data'}
                    </span>
                    {(r.location || r.terrain || r.entry_deadline_at) && (
                      <span className="v2-adm-meta">
                        {r.location && <span><MapPin size={12} aria-hidden="true" /> {r.location}</span>}
                        {r.terrain && <span><Mountain size={12} aria-hidden="true" /> {r.terrain}</span>}
                        {r.entry_deadline_at && (
                          <span><Clock size={12} aria-hidden="true" /> Prazo {new Date(r.entry_deadline_at).toLocaleString('pt-PT')}</span>
                        )}
                      </span>
                    )}
                    {courses.length > 0 && (
                      <span className="v2-adm-m">
                        {courses.map((c) => `${c.code} ${c.distance_m ? `${(c.distance_m / 1000).toFixed(1).replace(/\.0$/, '')} km` : '?'}`).join(' · ')}
                      </span>
                    )}
                  </span>
                  <span className={`v2-adm-tag ${DATE_STATUS_TONE[r.date_status] ?? ''}`}>
                    {DATE_STATUS_LABEL[r.date_status] || r.date_status}
                  </span>
                  <ChevronRight size={18} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {editingRound && (
        <RoundForm
          round={editingRound === 'new' ? null : editingRound}
          editionId={edition.id}
          competitionId={competition?.id}
          nextRoundNo={nextRoundNo}
          seriesOptions={series}
          courses={editingRound === 'new' ? [] : (coursesByRound[editingRound.id] || [])}
          onClose={handleClosed}
          onSaved={handleSaved}
          onDeleted={handleClosed}
          onCoursesChanged={load}
          readOnly={readOnly}
          adapter={adapter}
        />
      )}
    </div>
  );
}
