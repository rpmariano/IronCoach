import React, { useState } from 'react';
import { readinessTextV2, useRaceReadinessV2 } from '../../utils/raceReadinessV2';
import '../../styles/v2-card-race.css';
import CarolLineV2 from '../shared/CarolLineV2';
import AddToCalendar from './AddToCalendar';
import { formatPace, formatTargetTimeLabel, racePriorityTag, raceTerrainLabel } from '../../utils/run';
import { raceResultLine } from '../../utils/raceDay';
import { safeHttpUrl } from '../../utils/safeUrl';
import { useRaceDayVoice } from '../../utils/raceDayVoice';
import { phaseLabelV2, phaseTextV2, sentenceCase } from '../../utils/phaseLabelsV2';

/* A prova na agenda (o Calendário, as Provas) no Design v2 (pedido do Rui, 25/11; utils/designV2.js).
   Só a forma: o RaceCard de sempre calcula tudo (o plano, a corrida ligada, o que se pode fazer) e
   passa-o feito. Um bloco plano: o ponto âmbar, o nome, a data e a hora; os números (a distância e
   o objetivo, ou o resultado); a Carol numa linha com «Ler mais»; «Ver tudo» abre o resto (a
   contagem, a fase, o site, as notas). As ações da prova ficam (registar, calendário, concluir); o
   hub e o «Eliminar prova» são discretos, e o «Eliminar prova» abre o diálogo de sempre. */

const nf1 = new Intl.NumberFormat('pt-PT', { maximumFractionDigits: 1 });

export default function RaceAgendaCardV2({
  ev, plan, raceRun, done, isPast, canRegister, canAddToCalendar, raceDayReached,
  dateLabel, startTime, onEdit, onToggleStatus, onDelete, onRegisterRace, onViewRun,
}) {
  const [carolAberta, setCarolAberta] = useState(false);
  const [tudo, setTudo] = useState(false);
  const km = Number(ev.distance_km) > 0 ? `${nf1.format(Math.round(Number(ev.distance_km) * 10) / 10)} km` : null;
  const objetivo = ev.target_time
    ? formatTargetTimeLabel(ev.target_time)
    : ev.target_pace_seconds_per_km ? `${formatPace(ev.target_pace_seconds_per_km)} /km` : null;
  const resultado = raceRun ? raceResultLine(raceRun) : null;
  /* Na véspera e no dia da prova, a fala única da Carol (utils/raceDayVoice.js), a mesma do Início e
     do hub: às 22:35 aqui lia-se «É dia de prova. Se passares dos 75…». */
  const raceVoice = useRaceDayVoice(ev);
  /* Na véspera e no dia, a fala única vive no Início e no hub (4.ª crítica, P2): aqui não se repete,
     e a análise de sempre (de outra semana) também não, para não a contradizer. */
  const carol = done || raceVoice ? null : phaseTextV2(
    plan.trainingStatus === 'not_started'
      ? plan.carolAnalysis.overviewText
      : (plan.currentPhase?.evaluation?.summary || plan.carolAnalysis.overviewText)
  );
  /* Um estado de cada vez (P2 da 2.ª crítica): passada a data, sem corrida e sem a marcar, a prova
     está «Por registar» (com «Registar a prova»; «Marcar como concluída» fica dentro de «Ver tudo»,
     como saída secundária). Com corrida, «Concluída» e o tempo; marcada à mão, «Concluída». */
  const porRegistar = !done && !raceRun && isPast;
  const readiness = useRaceReadinessV2(done || porRegistar ? null : ev);
  const contagem = done ? 'Concluída' : porRegistar ? 'Por registar'
    : plan.daysToRace === 0 ? 'É hoje' : plan.daysToRace === 1 ? 'Amanhã'
      : plan.daysToRace > 0 ? `Faltam ${plan.daysToRace} dias`
        : plan.daysToRace === -1 ? 'Ontem' : `Há ${Math.abs(plan.daysToRace)} dias`;
  const fase = plan.trainingStatus === 'not_started'
    ? (plan.daysToStart === 1 ? 'A preparação começa amanhã' : `A preparação começa daqui a ${plan.daysToStart} dias`)
    : `${phaseLabelV2(plan.currentPhase?.name || 'Base Aeróbica')}${plan.trainingStatus === 'in_progress' ? `, semana ${plan.currentWeek} de ${plan.totalWeeks}` : ''}`;
  const detalhesId = `v2-race-more-${ev.id}`;

  return (
    <article className={`v2-card-race v2-rec${done ? ' is-done' : ''}`} data-testid="race-agenda-v2">
      <header className="v2-card-race-head">
        <i className="v2-dot" style={{ background: 'var(--race)' }} aria-hidden="true" />
        <span className="v2-card-race-type">Prova</span>
        <span className="v2-card-race-when">
          {dateLabel}{startTime ? `, ${startTime}` : ''}{porRegistar ? ', por registar' : ''}
        </span>
      </header>
      <h3 className="v2-card-race-title">{ev.name}</h3>
      <p className="v2-card-race-meta">
        {[ev.location, ev.race_type ? raceTerrainLabel(ev.race_type) : null, ev.race_priority ? racePriorityTag(ev.race_priority) : null, done ? 'concluída' : null].filter(Boolean).join(' · ')}
      </p>

      <div className="v2-card-race-nums">
        {km && <div><b className="v2-num">{km}</b><span>distância</span></div>}
        {resultado
          ? <div data-testid="race-card-result"><b className="v2-num">{resultado}</b><span>resultado</span></div>
          : <div><b className="v2-num">{objetivo || 'sem objetivo'}</b><span>objetivo</span></div>}
      </div>

      {carol && (
        <CarolLineV2
          text={carol}
          id={`v2-race-carol-${ev.id}`}
          open={carolAberta}
          onToggle={() => setCarolAberta((a) => !a)}
          testId="race-agenda-v2-carol"
        />
      )}

      {canRegister && onRegisterRace && !done && (
        <button type="button" className="v2-btn is-race" onClick={() => onRegisterRace(ev)}>Registar a prova</button>
      )}
      {/* Marcada à mão, sem corrida: «Concluída», e o registo fica à mão, discreto (como no hub). */}
      {done && !raceRun && onRegisterRace && (
        <button type="button" className="v2-btn is-quiet" data-testid="race-agenda-v2-register-quiet" onClick={() => onRegisterRace(ev)}>Registar a prova</button>
      )}

      <div className="v2-card-race-actions v2-rec-actions">
        <button type="button" className="v2-act is-acc" aria-expanded={tudo} aria-controls={tudo ? detalhesId : undefined} onClick={() => setTudo((t) => !t)} data-testid="race-agenda-v2-more">
          {tudo ? 'Ver menos' : 'Ver tudo'}
        </button>
        {/* 4.ª crítica: «Abrir a prova» por extenso (era «Prova»), âmbar, com 44 px de largura no mínimo. */}
        {onEdit && <button type="button" className="v2-act is-race" data-testid="race-agenda-v2-open" style={{ minWidth: 44 }} onClick={() => onEdit(ev.id)}>Abrir a prova</button>}
      </div>
      <div id={detalhesId} hidden={!tudo} className="v2-card-race-more">
        <dl>
          <div><dt>Contagem</dt><dd>{contagem}</dd></div>
          {!done && <div><dt>Preparação</dt><dd>{fase}</dd></div>}
          {/* O que o cartão de sempre também dizia (revisão de 2026-11-25). */}
          {!done && plan.trainingStatus === 'not_started' && plan.totalWeeks > 0 && (
            <div data-testid="race-agenda-v2-weeks"><dt>Ciclo</dt><dd>{`${plan.totalWeeks} semanas no total`}</dd></div>
          )}
          {!done && plan.trainingStatus !== 'not_started' && plan.currentPhase?.weeksLabel && (
            <div data-testid="race-agenda-v2-phase-weeks"><dt>Semanas da fase</dt><dd>{plan.currentPhase.weeksLabel}</dd></div>
          )}
          {!done && !porRegistar && plan.trainingStatus !== 'not_started' && readiness && (
            // A frase única da prontidão (raceReadinessV2.js), a mesma do hub e do Geral.
            <div data-testid="race-agenda-v2-readiness"><dt>Prontidão</dt><dd>{readinessTextV2(readiness).replace(/^Prontidão /, '')}</dd></div>
          )}
          {ev.target_time && ev.target_pace_seconds_per_km && (
            <div data-testid="race-agenda-v2-target-pace"><dt>Ritmo-alvo</dt><dd>{`${formatPace(ev.target_pace_seconds_per_km)} /km`}</dd></div>
          )}
          {ev.elevation_gain_m != null && <div><dt>Desnível</dt><dd>{`+${ev.elevation_gain_m} m D+`}</dd></div>}
          {!done && plan.trainingStatus !== 'not_started' && plan.currentPhase?.evaluation?.gradeLabel && (
            <div><dt>A fase</dt><dd>{plan.currentPhase.evaluation.score != null ? `${sentenceCase(plan.currentPhase.evaluation.gradeLabel)}, ${plan.currentPhase.evaluation.score}%` : sentenceCase(plan.currentPhase.evaluation.gradeLabel)}</dd></div>
          )}
        </dl>
        {ev.website && (
          <p className="v2-card-race-site">
            {safeHttpUrl(ev.website)
              ? <a href={safeHttpUrl(ev.website)} target="_blank" rel="noopener noreferrer">{ev.website}</a>
              : <span data-testid="race-website-text">{ev.website}</span>}
          </p>
        )}
        {ev.notes && <p className="v2-card-race-notes">{ev.notes}</p>}
        {canAddToCalendar && plan.daysToRace !== 0 && <AddToCalendar race={ev} raceEventId={ev.id} variant="card" />}
        {/* Sempre «Eliminar prova»: o botão diz o que apaga (regra do Rui, 2026-11-15). Dentro de «Ver
            tudo» (4.ª crítica): fora da linha das ações de todos os dias. */}
        <button type="button" className="v2-act is-danger" data-testid="race-agenda-v2-delete" onClick={() => onDelete && onDelete(ev.id)}>Eliminar prova</button>
        {raceRun && onViewRun ? (
          <button type="button" className="v2-btn is-quiet" onClick={() => onViewRun(raceRun.id)}>Ver registo</button>
        ) : (
          <>
          <button type="button" className="v2-btn is-quiet" disabled={!done && !raceDayReached} aria-describedby={!done && !raceDayReached ? `marcar-porque-${ev.id}` : undefined} onClick={() => { onToggleStatus && onToggleStatus(ev); setTudo(false); }}>
            {done ? 'Repor' : 'Marcar como concluída'}
          </button>
          {!done && !raceDayReached && <p id={`marcar-porque-${ev.id}`} className="v2-sub text-center">Disponível a partir do dia da prova.</p>}
          </>
        )}
      </div>

    </article>
  );
}
