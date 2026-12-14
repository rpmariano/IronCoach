import React, { useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { useAppStore } from '../../store';
import { Sheet } from '../shared/Sheet';
import { useToast } from '../shared/ToastProvider';
import { CupStatus } from './CupBits';
import CupRoundPlanControls from './CupRoundPlanControls';
import CupPromoteDialog from './CupPromoteDialog';
import CupMatchPrompt, { MATCH_ISSUE_TEXT } from './CupMatchPrompt';
import { CupLink, resultadoOficialPartes, temClube } from './CupClassificacao';
import { dataLonga, horaLabel, kmLabel } from '../../utils/cupCalendar';
import { racePriorityOf } from '@formulas/mainRace.ts';
import '../../styles/v2-trofeu.css';

/* A folha de UMA jornada no ecrã do Troféu (specs/trofeu.md §4.3–§4.5, Fase
   3). 2026-09-27.

   Antes da jornada: a decisão (Vou / Não vou / Ainda não sei — só "Guardar"
   grava), o papel e o prazo (CupRoundPlanControls, só com "Vou" e a data
   confirmada), a prova no calendário e promovê-la a principal (com o custo
   dito antes, CupPromoteDialog). Depois: o resultado oficial ou o lugar que
   ele próprio registou, os links oficiais, e — se ainda não registou —
   "Registar" e "Não fui". O dorsal nunca aparece.

   Fase 4 (2026-09-27): com uma linha por confirmar, o "És tu?"
   (CupMatchPrompt) logo a seguir ao estado; com uma falha da
   correspondência, a frase única. "Sim" deixa a folha aberta (o foco vai
   para a linha de dados); "Não sou eu" pede ao ecrã que a feche e leve o
   foco ao "Gerir inscrição" (`onMatchRejected`).

   Em v2 desde o lote 3 (2026-12-07): dentro da Sheet v2, os grupos separados
   por filetes (.v2-cup-grp, v2-trofeu.css), sem caixas, «Vais?» em frase,
   as escolhas e os botões do v2. */

const DECISOES = [
  { value: 'vou', label: 'Vou', icon: '✓', color: 'var(--ok)' },
  { value: 'nao_vou', label: 'Não vou', icon: '✕', color: 'var(--danger)' },
  { value: 'nao_sei', label: 'Ainda não sei', icon: '⋯', color: 'var(--text-3)' },
];

const BOTAO = { minHeight: 44 };

const capitalizar = (t) => (t ? t.charAt(0).toUpperCase() + t.slice(1) : t);

/** "Domingo, 24 de janeiro · 7,4 km às 9:30 · Cascais" (+ "(provável)",
 *  "Adiada", "Cancelada", "Data por anunciar"). */
export function linhaDeDados(round, today) {
  const day = typeof round?.date === 'string' ? round.date.slice(0, 10) : null;
  let quando;
  if (round?.date_status === 'cancelada') quando = 'Cancelada';
  else if (round?.date_status === 'adiada') quando = 'Adiada';
  else if (!day) quando = 'Data por anunciar';
  else quando = `${capitalizar(dataLonga(day))}${round.date_status === 'provavel' && (!today || day >= today) ? ' (provável)' : ''}`;
  const raceKm = Number(round?.race?.distance_km);
  const km = kmLabel(Number.isFinite(raceKm) && raceKm > 0 ? raceKm : Number(round?.course?.distance_m) / 1000);
  const hora = horaLabel(round?.course?.start_time);
  const onde = km && hora ? `${km} às ${hora}` : km || (hora ? `às ${hora}` : null);
  return [quando, onde, round?.location ? String(round.location) : null].filter(Boolean).join(' · ');
}

export default function CupJornadaSheet({ view, round, onClose, onRegistar, onNaoFui, onOpenRace, onMatchRejected, registando = false }) {
  const setCupParticipation = useAppStore((s) => s.setCupParticipation);
  const setCupRoundPriority = useAppStore((s) => s.setCupRoundPriority);
  const { showToast } = useToast();
  const gravada = round?.participation?.decision ?? null;
  const [escolha, setEscolha] = useState(gravada);
  const [aGravar, setAGravar] = useState(false);
  const [promover, setPromover] = useState(false);
  const [aDespromover, setADespromover] = useState(false);

  // A decisão gravada mudou (gravou-se aqui, ou a vista releu): o rascunho segue-a.
  useEffect(() => { setEscolha(gravada); }, [gravada]);

  if (!view || !round) return null;
  const roundLabel = view.roundLabel || 'Jornada';
  const which = `${roundLabel.toLowerCase()} ${round.round_no ?? ''}`.trim();
  const today = view.today || '';
  const day = typeof round.date === 'string' ? round.date.slice(0, 10) : null;
  const cancelada = round.date_status === 'cancelada';
  const passada = !!day && day < today;
  // Decide-se antes do dia (e no próprio dia, até a registar): com a corrida
  // feita, o que a folha mostra é o resultado.
  const aplicavel = !!day && !cancelada && !passada && !round.done;
  const status = round.status;
  const colisao = round.participation?.decision_source === 'colisao' || round.suggestion?.reason === 'principal';
  const principalNome = round.suggestion?.principal?.name || null;
  const race = round.race || null;
  const prioridade = race ? racePriorityOf(race) : null;
  const clube = temClube(view.enrollment, view.teams);

  const guardar = async () => {
    setAGravar(true);
    const res = await setCupParticipation(round.id, { decision: escolha, decision_source: 'atleta' });
    setAGravar(false);
    if (!res?.ok) { showToast(res?.error?.message || 'Não foi possível guardar.', 'error'); return; }
    if (res.collided) { showToast('Ficou por decidir: é o dia de uma prova principal.', 'info'); return; }
    showToast('Decisão guardada.', 'success', { haptic: 'success' });
  };

  const voltarASecundaria = async () => {
    setADespromover(true);
    const res = await setCupRoundPriority(round.id, 'b');
    setADespromover(false);
    if (!res?.ok) { showToast(res?.error?.message || 'Não foi possível mudar a prova.', 'error'); return; }
    showToast(`A ${which} voltou a ser secundária.`, 'success');
  };

  const oficiais = resultadoOficialPartes(round.result);
  const lugarProprio = Number(round.run?.details?.age_group_position) > 0 ? Number(round.run.details.age_group_position) : null;
  const acoes = status?.actions || [];

  return (
    <Sheet
      eyebrow={`${roundLabel} ${round.round_no ?? ''}`.trim()}
      eyebrowTone="race"
      title={round.name || roundLabel}
      onClose={onClose}
      testId="cup-jornada-sheet"
      maxHeight="88dvh"
    >
      <div className="v2-cup-stack" style={{ gap: 12, padding: '8px 0 4px' }}>
        <div className="v2-cup-grp v2-cup-stack is-tight">
          <p id={`cup-jornada-${round.id}-dados`} tabIndex={-1} className="v2-cup-p" data-testid="cup-jornada-dados">
            {linhaDeDados(round, today)}
          </p>
          {round.dateChange && (
            <p className="v2-cup-warn" data-testid="cup-jornada-mudou">
              {capitalizar(round.dateChange.label)}.
            </p>
          )}
          <p className="v2-cup-p is-ink"><CupStatus status={status} /></p>
          {colisao && !passada && !round.done && (
            <p className="v2-cup-warn">
              <span aria-hidden="true">⚠ </span>
              {principalNome ? `É o dia da tua ${principalNome} (principal)` : 'É o dia de uma prova principal tua'}. As principais mandam.
            </p>
          )}
          {!round.proposal && round.matchIssue && MATCH_ISSUE_TEXT[round.matchIssue] && (
            <p className="v2-cup-warn" data-testid="cup-jornada-correspondencia">
              {MATCH_ISSUE_TEXT[round.matchIssue]}
            </p>
          )}
        </div>

        {round.proposal && (
          <div className="v2-cup-grp">
            <CupMatchPrompt
              round={round}
              idPrefix={`cup-match-folha-${round.id}`}
              onConfirmed={() => setTimeout(() => document.getElementById(`cup-jornada-${round.id}-dados`)?.focus(), 0)}
              onRejected={() => onMatchRejected?.()}
            />
          </div>
        )}

        {aplicavel && (
          <>
            <div className="v2-cup-grp v2-cup-stack">
              <p className="v2-cup-label" style={{ margin: 0 }}>Vais?</p>
              <div role="radiogroup" aria-label={`Decisão para a ${which}`} className="v2-cup-seg">
                {DECISOES.map((d) => {
                  const id = `cup-folha-${round.id}-${d.value}`;
                  const checked = escolha === d.value;
                  return (
                    <label
                      key={d.value}
                      htmlFor={id}
                      data-testid={`cup-folha-${d.value}`}
                      className={`v2-cup-opt${checked ? ' is-on' : ''}`}
                      style={{ minHeight: 44 }}
                    >
                      <input
                        id={id}
                        type="radio"
                        name={`cup-folha-${round.id}`}
                        checked={checked}
                        onChange={() => setEscolha(d.value)}
                      />
                      <span aria-hidden="true" className="v2-cup-opt-i" style={{ color: d.color }}>{d.icon}</span>
                      <span>{d.label}</span>
                    </label>
                  );
                })}
              </div>
              {escolha != null && escolha !== gravada && (
                <button
                  type="button"
                  className="v2-cup-btn is-wide"
                  data-testid="cup-folha-guardar"
                  disabled={aGravar}
                  aria-busy={aGravar || undefined}
                  onClick={guardar}
                >
                  Guardar
                </button>
              )}
            </div>

            {gravada === 'vou' && round.date_status === 'confirmada' && (
              <div className="v2-cup-grp">
                <CupRoundPlanControls view={view} round={round} />
              </div>
            )}
            {gravada === 'vou' && round.date_status === 'provavel' && (
              <p className="v2-cup-grp v2-cup-p">Vou: fica à espera da data confirmada.</p>
            )}

            {race?.id && (
              <div className="v2-cup-grp v2-cup-row">
                <button type="button" className="v2-cup-btn is-quiet" style={BOTAO} data-testid="cup-abrir-prova" onClick={() => onOpenRace?.(race.id)}>
                  Abrir a prova <ChevronRight size={16} aria-hidden="true" />
                </button>
                {prioridade === 'a' ? (
                  <>
                    <span className="v2-cup-k" data-testid="cup-principal">Principal</span>
                    <button
                      type="button"
                      className="v2-cup-act"
                      style={BOTAO}
                      data-testid="cup-despromover"
                      disabled={aDespromover}
                      aria-busy={aDespromover || undefined}
                      onClick={voltarASecundaria}
                    >
                      Voltar a secundária
                    </button>
                  </>
                ) : (
                  <button type="button" className="v2-cup-act is-race" style={BOTAO} data-testid="cup-promover" onClick={() => setPromover(true)}>
                    Promover a principal
                  </button>
                )}
              </div>
            )}
          </>
        )}

        {round.done && (
          <div className="v2-cup-grp v2-cup-stack is-tight" data-testid="cup-jornada-resultado">
            {/* Com a linha por confirmar, a pergunta (acima) está no lugar dela. */}
            {round.proposal ? null : oficiais.length > 0 ? (
              <p className="v2-cup-strong">{oficiais.join(' · ')}</p>
            ) : (
              <>
                <p className="v2-cup-p">Ainda sem classificação oficial.</p>
                {lugarProprio && (
                  <p className="v2-cup-p is-ink">Lugar no escalão (registado por ti): <span className="v2-num">{lugarProprio}.º</span></p>
                )}
              </>
            )}
            <div className="v2-cup-links">
              <CupLink href={round.results_url} label={`Resultados da ${round.chip}`} testId="cup-jornada-link-resultados" />
              {clube && <CupLink href={round.team_results_url} label={`Coletiva da ${round.chip}`} testId="cup-jornada-link-coletiva" />}
            </div>
            {race?.id && (
              <div className="v2-cup-row">
                <button type="button" className="v2-cup-btn is-quiet" style={BOTAO} data-testid="cup-ver-prova" onClick={() => onOpenRace?.(race.id)}>
                  Ver a prova <ChevronRight size={16} aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        )}

        {acoes.length > 0 && (
          <div className="v2-cup-grp v2-cup-row" style={{ flexWrap: 'nowrap' }}>
            {acoes.includes('registar') && (
              <button
                type="button"
                className="v2-cup-btn is-grow"
                data-testid="cup-folha-registar"
                disabled={registando}
                aria-busy={registando || undefined}
                onClick={() => onRegistar?.(round)}
              >
                Registar
              </button>
            )}
            {acoes.includes('nao_fui') && (
              <button type="button" className="v2-cup-btn is-quiet is-grow" data-testid="cup-folha-nao-fui" onClick={() => onNaoFui?.(round)}>
                Não fui
              </button>
            )}
          </div>
        )}
      </div>

      {promover && <CupPromoteDialog view={view} round={round} onClose={() => setPromover(false)} />}
    </Sheet>
  );
}
