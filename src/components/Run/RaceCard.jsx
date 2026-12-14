import React, { useMemo, useState } from 'react';
import { raceRegisterable } from '../../utils/raceDayPhase';
import { useAppStore } from '../../store';
import {
  RotateCcw,
  CheckCircle,
  LayoutDashboard,
  Trash2,
  Trophy,
  Eye,
  Link as LinkIcon,
  ChevronDown,
  ChevronUp,
  MapPin,
  Target,
  Calendar,
  Activity,
  Sparkles,
} from 'lucide-react';
import { format, parseISO } from 'date-fns';
import Button from '../shared/Button';
import AddToCalendar from './AddToCalendar';
import { pt } from 'date-fns/locale';
import {
  raceDistanceLabel,
  racePriorityLabel,
  raceTerrainLabel,
  formatPace,
  formatTargetTimeLabel,
  findRaceRun,
} from '../../utils/run';
import { calculateRaceTrainingPlan } from '../../utils/racePlanEngine';
import { todayISO } from '../../lib/utils';
import { startTimeInputValue } from '../../utils/startTime';
import { raceResultLine } from '../../utils/raceDay';
import { safeHttpUrl } from '../../utils/safeUrl';
import { useDesignV2 } from '../../utils/designV2';
import RaceAgendaCardV2 from './RaceAgendaCardV2';

function formatDatePT(isoStr) {
  if (!isoStr) return '';
  return format(parseISO(isoStr), 'd MMM yyyy', { locale: pt });
}

export default function RaceCard({ ev, onEdit, onToggleStatus, onDelete, onRegisterRace, onViewRun }) {
  const { profile, runs, coachPlans, coachPlanItems } = useAppStore();
  const [expanded, setExpanded] = useState(false);
  const todayIso = todayISO();

  const toggleExpand = () => setExpanded(!expanded);

  const distanceLabel = raceDistanceLabel(ev.distance_km);
  const isPast = ev.date < todayIso;
  const done = ev.status === 'concluida';

  /* A partir do DIA da prova, a ação que interessa é registá-la — não marcar
     um estado (specs/prova-concluida.md §3). Sem limite de dias aqui, ao
     contrário do cartão do Início: a agenda é o histórico, e registar uma
     prova três semanas depois continua a ser legítimo.
     "Marcar como concluída" fica como saída secundária para quem não quer
     registar nada, e desaparece assim que há corrida ligada — aí seria uma
     contradição a oferecer-se ao lado do registo. Também só a partir do dia
     da prova (pedido 2026-09-12): antes disso não há nada para concluir, e
     o botão aceso convidava a fechar uma prova por correr. "Repor" (a
     desfazer) não tem esse limite. */
  const raceRun = findRaceRun(runs, ev);
  const raceDayReached = ev.date <= todayIso;
  // Marcada à mão como concluída, continua a poder receber a corrida.
  const canRegister = !raceRun && (ev.status === 'concluida' ? raceDayReached : raceRegisterable(ev, { runs, today: todayIso }));
  // "Adicionar ao calendário" também aqui (pedido 2026-09-27), com a mesma
  // regra do hub: só para uma prova por fazer, de hoje em diante.
  const canAddToCalendar = !done && ev.date >= todayIso;

  // Macrociclo e evolução da preparação através do motor unificado
  const plan = useMemo(() => {
    return calculateRaceTrainingPlan({
      race: ev,
      profile,
      runs,
      todayISO: todayIso,
      coachPlans,
      coachPlanItems,
    });
  }, [ev, profile, runs, todayIso, coachPlans, coachPlanItems]);

  // O Design v2 (utils/designV2.js): o mesmo cartão, plano; a lógica é esta.
  const v2 = useDesignV2();
  if (v2) {
    return (
      <RaceAgendaCardV2
        ev={ev}
        plan={plan}
        raceRun={raceRun}
        done={done}
        isPast={isPast}
        canRegister={canRegister}
        canAddToCalendar={canAddToCalendar}
        raceDayReached={raceDayReached}
        dateLabel={formatDatePT(ev.date)}
        startTime={ev.start_time && startTimeInputValue(ev.start_time) ? startTimeInputValue(ev.start_time) : null}
        onEdit={onEdit}
        onToggleStatus={onToggleStatus}
        onDelete={onDelete}
        onRegisterRace={onRegisterRace}
        onViewRun={onViewRun}
      />
    );
  }

  return (
    <div 
      onClick={toggleExpand}
      className={`card rounded-2xl p-4 shadow-sm cursor-pointer hover:shadow-md transition ${done ? 'opacity-60' : ''}`}
      style={{ backgroundColor: 'rgba(251, 191, 36, 0.04)' }}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold text-[var(--text-1)] flex items-center gap-1.5 flex-wrap">
            {ev.name}
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[var(--surface-faint)] border" style={{ color: 'var(--mod-prova)', borderColor: 'var(--mod-prova)' }}>
              {distanceLabel}
            </span>
            {ev.race_type && (
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[var(--surface-faint)] border border-[var(--border-glass)] text-[var(--text-3)]">
                {raceTerrainLabel(ev.race_type)}
              </span>
            )}
            {done && <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[var(--tint-ok-bg)] text-[var(--ok)] border border-[var(--tint-ok-bd)]">Concluída</span>}
            {ev.race_priority && (
              <span className={[
                'text-[11px] font-bold px-2 py-0.5 rounded-full border',
                ev.race_priority === 'a'
                  ? 'bg-[var(--tint-race-bg)] border-[var(--tint-race-bd)] text-[var(--race)]'
                  : ev.race_priority === 'b'
                  ? 'bg-[var(--tint-run-bg)] border-[var(--tint-run-bd)] text-[var(--run)]'
                  : 'bg-[var(--surface-soft)] border-[var(--border-glass-strong)] text-[var(--text-3)]',
              ].join(' ')}>
                {racePriorityLabel(ev.race_priority)}
              </span>
            )}
          </p>
          <p className="text-[11px] text-[var(--text-3)] mt-1">
            {formatDatePT(ev.date)}
            {ev.start_time && startTimeInputValue(ev.start_time) ? ` · ${startTimeInputValue(ev.start_time)}` : ''}
            {isPast && !done ? ' · já passou' : ''}
            {ev.location ? ` · ${ev.location}` : ''}
          </p>
          {/* Bug #117: o resultado da corrida ligada fica aqui — no Calendário ela já não tem
              cartão à parte (a mesma prova aparecia duas vezes). */}
          {raceRun && raceResultLine(raceRun) && (
            <p data-testid="race-card-result" className="text-[12px] font-bold mt-1" style={{ color: 'var(--text-1)' }}>
              {raceResultLine(raceRun)}
            </p>
          )}
        </div>
        <div className="flex items-start justify-end shrink-0">
          <button
            onClick={(e) => { e.stopPropagation(); toggleExpand(); }}
            type="button"
            aria-label={expanded ? 'Fechar detalhes da prova' : 'Ver detalhes da prova'}
            aria-expanded={expanded}
            className="v2-act is-icon"
          >
            {expanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
          </button>
        </div>
      </div>

      {/* Expanded Content */}
      {expanded && (
        <div className="space-y-3 pt-2.5 mt-2.5 border-t border-[var(--border-glass)] fade-in">
          {/* Grelha de Dados Essenciais */}
          <div className="grid grid-cols-2 gap-2">
            {/* 1. Localização & Distância */}
            <div className="p-2.5 rounded-xl bg-[var(--surface-soft)] border border-[var(--border-glass)] flex flex-col gap-0.5">
              <span className="text-[11px] font-bold text-[var(--text-3)] uppercase tracking-wider flex items-center gap-1">
                <MapPin size={11} className="text-[var(--race)]" /> Local & Distância
              </span>
              <span className="text-xs font-bold text-[var(--text-1)] truncate">
                {ev.location || 'Local a definir'}
              </span>
              <span className="text-[11px] font-medium text-[var(--text-3)] truncate">
                {distanceLabel} {ev.elevation_gain_m != null ? `· ${ev.elevation_gain_m}m D+` : ''} {ev.race_type === 'trail' ? '· Trail' : ''}
              </span>
            </div>

            {/* 2. Objetivo */}
            <div className="p-2.5 rounded-xl bg-[var(--surface-soft)] border border-[var(--border-glass)] flex flex-col gap-0.5">
              <span className="text-[11px] font-bold text-[var(--text-3)] uppercase tracking-wider flex items-center gap-1">
                <Target size={11} className="text-[var(--race)]" /> Objetivo
              </span>
              <span className="text-xs font-bold text-[var(--text-1)] truncate">
                {ev.target_time ? `Tempo: ${formatTargetTimeLabel(ev.target_time)}` : (ev.target_pace_seconds_per_km ? `Ritmo: ${formatPace(ev.target_pace_seconds_per_km)} /km` : 'Sem meta')}
              </span>
              <span className="text-[11px] font-medium text-[var(--text-3)] truncate">
                {ev.target_time && ev.target_pace_seconds_per_km ? `Ritmo: ${formatPace(ev.target_pace_seconds_per_km)} /km` : (ev.race_priority ? `Prioridade ${racePriorityLabel(ev.race_priority)}` : 'Treino contínuo')}
              </span>
            </div>

            {/* 3. Tempo que Falta — sem "Faltam 1 dias" nem o "É HOJE!" aos
                gritos (revisão de 2026-09-26), como no RaceReadinessCard. */}
            <div className="p-2.5 rounded-xl bg-[var(--surface-soft)] border border-[var(--border-glass)] flex flex-col gap-0.5">
              <span className="text-[11px] font-bold text-[var(--text-3)] uppercase tracking-wider flex items-center gap-1">
                <Calendar size={11} className="text-[var(--race)]" /> Contagem
              </span>
              <span className="text-xs font-bold text-[var(--text-1)]">
                {done ? 'Concluída' : plan.daysToRace === 0 ? 'É hoje' : plan.daysToRace === 1 ? 'Amanhã' : plan.daysToRace > 0 ? `Faltam ${plan.daysToRace} dias` : plan.daysToRace === -1 ? 'Ontem' : `${Math.abs(plan.daysToRace)} dias atrás`}
              </span>
              <span className="text-[11px] font-medium text-[var(--text-3)] truncate">
                {plan.trainingStatus === 'in_progress' ? `Semana ${plan.currentWeek} de ${plan.totalWeeks}` : `${plan.totalWeeks} semanas total`}
              </span>
            </div>

            {/* 4. Fase Atual ou Contagem para Início */}
            <div className="p-2.5 rounded-xl bg-[var(--surface-soft)] border border-[var(--border-glass)] flex flex-col gap-0.5">
              <span className="text-[11px] font-bold text-[var(--text-3)] uppercase tracking-wider flex items-center gap-1">
                <Activity size={11} className="text-[var(--race)]" />
                {plan.trainingStatus === 'not_started' ? 'Início do Treino' : 'Fase do Treino'}
              </span>
              <span className="text-xs font-bold text-[var(--race)] truncate">
                {plan.trainingStatus === 'not_started'
                  ? (plan.daysToStart === 1 ? 'Amanhã' : `Faltam ${plan.daysToStart} dias`)
                  : (plan.currentPhase?.name || 'Base Aeróbica')}
              </span>
              <span className="text-[11px] font-medium text-[var(--text-3)] truncate">
                {plan.trainingStatus === 'not_started'
                  ? 'Início da 1ª Fase (Base)'
                  : (plan.currentPhase?.weeksLabel || `Sem. 1-${plan.totalWeeks}`)}
              </span>
            </div>
          </div>

          {/* Como Corre a Preparação (Parecer da Carol) */}
          {!done && (
            <div className="p-3 rounded-xl bg-[var(--surface-soft)] border border-[var(--border-glass)] flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-[var(--text-3)] uppercase tracking-wider flex items-center gap-1.5">
                  <Sparkles size={12} className="text-[var(--race)]" />
                  {plan.trainingStatus === 'not_started' ? 'Recomendações Prévias da Carol' : 'Evolução da Preparação'}
                </span>
                {plan.trainingStatus !== 'not_started' && (
                  <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full border whitespace-nowrap ${
                    plan.readinessLevel === 'green'
                      ? 'bg-[var(--tint-ok-bg)] border-[var(--tint-ok-bd)] text-[var(--ok)]'
                      : plan.readinessLevel === 'yellow'
                      ? 'bg-[var(--tint-race-bg)] border-[var(--tint-race-bd)] text-[var(--race)]'
                      : 'bg-[var(--tint-danger-bg)] border-[var(--tint-danger-bd)] text-[var(--danger)]'
                  }`}>
                    {plan.carolAnalysis.readinessLabel}
                  </span>
                )}
              </div>

              <p className="text-[11px] text-[var(--text-3)] leading-relaxed">
                {plan.trainingStatus === 'not_started'
                  ? plan.carolAnalysis.overviewText
                  : (plan.currentPhase?.evaluation?.summary || plan.carolAnalysis.overviewText)}
              </p>

              {/* Sem nota, só "Por registar" (a prova passou sem corrida
                  registada) tem lugar aqui (revisão de 2026-09-26). */}
              {plan.trainingStatus !== 'not_started' && (plan.currentPhase?.evaluation?.score != null || plan.currentPhase?.evaluation?.awaitingRecord) && (
                <div className="flex items-center justify-between pt-1 border-t border-[var(--border-glass)] text-[11px] text-[var(--text-3)]">
                  <span>Classificação da Fase:</span>
                  <span className="font-bold text-[var(--text-2)]">
                    {plan.currentPhase.evaluation.score != null
                      ? `${plan.currentPhase.evaluation.gradeLabel} · ${plan.currentPhase.evaluation.score}%`
                      : plan.currentPhase.evaluation.gradeLabel}
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Link para o site da prova se existir */}
          {ev.website && (
            <div className="text-[11px] text-[var(--text-3)] flex items-center gap-1 px-0.5 truncate">
              <LinkIcon size={11} className="shrink-0 text-[var(--text-3)]" />
              {/* Só é link o que é http(s) — um «javascript:…» fica texto (utils/safeUrl.js). */}
              {safeHttpUrl(ev.website) ? (
                <a href={safeHttpUrl(ev.website)} target="_blank" rel="noopener noreferrer" className="underline hover:text-[var(--mod-prova)] transition truncate">
                  {ev.website}
                </a>
              ) : (
                <span className="truncate" data-testid="race-website-text">{ev.website}</span>
              )}
            </div>
          )}

          {/* Notas adicionais */}
          {ev.notes && <p className="text-[11px] text-[var(--text-3)] italic px-0.5">"{ev.notes}"</p>}

          {/* Botões de Ação */}
          {canRegister && onRegisterRace && (
            <Button
              variant="module"
              moduleColor="var(--mod-prova)"
              onClick={(e) => { e.stopPropagation(); onRegisterRace(ev); }}
              className="w-full text-xs"
              icon={<Trophy size={14} />}
            >
              Registar a prova
            </Button>
          )}
          {/* A persiana abre num portal, mas os cliques continuam a subir pela
              árvore do React até ao onClick do cartão — sem este travão, cada
              toque lá dentro fechava o cartão e a persiana com ele. */}
          {canAddToCalendar && (
            <div onClick={(e) => e.stopPropagation()}>
              <AddToCalendar race={ev} raceEventId={ev.id} variant="card" />
            </div>
          )}
          {/* A ação de estado ocupa a largura toda: "Marcar como concluída"
              partido em duas linhas dentro de um terço do cartão lia-se pior
              do que a linha extra que ocupa aqui. */}
          {raceRun && onViewRun ? (
            <Button
              variant="light"
              onClick={(e) => { e.stopPropagation(); onViewRun(raceRun.id); }}
              className="w-full text-xs text-[var(--race)] mt-2"
              icon={<Eye size={14} />}
            >
              Ver registo
            </Button>
          ) : (
            <>
            <Button
              variant="light"
              onClick={(e) => { e.stopPropagation(); onToggleStatus && onToggleStatus(ev); setExpanded(false); }}
              disabled={!done && !raceDayReached}
              aria-describedby={!done && !raceDayReached ? `marcar-porque-${ev.id}` : undefined}
              className={`w-full text-xs mt-2 ${done ? 'text-[var(--race)]' : raceDayReached ? 'text-[var(--ok)]' : ''}`}
              icon={done ? <RotateCcw size={14} /> : <CheckCircle size={14} />}
            >
              {done ? 'Repor' : 'Marcar como concluída'}
            </Button>
            {!done && !raceDayReached && <p id={`marcar-porque-${ev.id}`} className="text-[12px] text-center text-[var(--text-4)]">Disponível a partir do dia da prova.</p>}
            </>
          )}

          <div className="flex items-center gap-2 pt-1">
            {/* "Hub" e não "Editar" (pedido 2026-09-27): o que abre é o hub
                da prova — a preparação, o plano, o site —, e os detalhes
                editam-se lá dentro, no separador "Detalhes da prova". */}
            {onEdit && (
              <Button
                variant="light"
                onClick={(e) => { e.stopPropagation(); onEdit(ev.id); }}
                aria-label="Abrir o hub da prova"
                className="flex-1 text-xs"
                icon={<LayoutDashboard size={14} />}
              >
                Hub
              </Button>
            )}
            <Button
              variant="light-danger"
              onClick={(e) => { e.stopPropagation(); onDelete && onDelete(ev.id); }}
              className="flex-1 text-xs"
              icon={<Trash2 size={14} />}
            >
              {/* Sempre «Eliminar prova»: o botão diz o que apaga (regra do Rui, 2026-11-15). */}
              Eliminar prova
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
