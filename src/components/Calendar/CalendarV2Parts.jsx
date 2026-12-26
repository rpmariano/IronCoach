import React from 'react';
import { format, isSameDay } from 'date-fns';
import { pt } from 'date-fns/locale';
import { Check, ChevronLeft, ChevronRight } from 'lucide-react';
import { isWalk } from '@formulas/runKinds.ts';
import '../../styles/v2-calendar.css';
import DayStateLegend from '../shared/DayStateLegend';
import { CALENDAR_ALL, CALENDAR_RECORD_TYPES, RACE_STATUS_FILTERS } from '../../utils/calendarFilter';
import { runsWithoutRaceRuns } from '../../utils/raceDay';
import { dayStatus, openPlanItems } from '../../utils/raceDayPhase';

/* O Calendário no Design v2 (direção C · Painel, pedido do Rui, 25/11; utils/designV2.js). Só a
   forma: o Calendar.jsx continua a decidir tudo (o mês, o dia escolhido, os registos de cada dia, o
   filtro) e passa-o a estas peças. A grelha do mês plana no painel; hoje a ciano, o dia de uma prova
   a âmbar; os registos de cada dia como pontos na cor do módulo; o mês em Barlow Condensed. */

const DIAS = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'];
/* A corrida, o ginásio e a prova com os tokens da faixa da semana do Início (7.ª crítica, P2: duas
   cores por módulo, uma na faixa e outra aqui). Uma cor por módulo nos dois (v2.css, --v2-week-*). */
const TYPE_COLOR = { corrida: 'var(--v2-week-run)', ginasio: 'var(--v2-week-gym)', nutricao: 'var(--fill-nutrition)', corpo: 'var(--fill-body)', prova: 'var(--v2-week-race)' };
// As marcas ocas (por registar): a cor de traço, que se lê também no Claro.
const TYPE_LINE = { corrida: 'var(--run)', ginasio: 'var(--gym)', prova: 'var(--v2-week-race)' };

/* Os sinais são os da faixa do Início (13.ª crítica, P2; DayStateLegend): o visto é feito, o anel é por
   registar, o ponto cheio é no plano. */
const DoneMark = ({ type, color, ...rest }) => (
  <i className={`v2-cal-mark is-done is-${type}`} data-mark={type} data-state="feito" {...rest} style={{ background: color, ...rest.style }}><Check size={7} strokeWidth={5} /></i>
);

const NOME = { corrida: 'corrida', ginasio: 'ginásio', prova: 'prova' };

export function CalendarMonthV2({
  currentDate, onPrev, onNext, daysInMonth, firstWeekday, selectedDate, onSelect,
  racesByDay, runsByDay, gymByDay, mealsByDay, bodyByDay,
  filter, onChooseType, onChooseRaceStatus, allRuns = null, allGym = null, planByDay = null, canceladas = [], onToday = null, treinosIncertos = false,
}) {
  const today = new Date();
  const todayStr = format(today, 'yyyy-MM-dd');
  return (
    <section className="v2-cal" data-testid="calendar-v2">
      <div className="v2-cal-head">
        <button type="button" aria-label="Mês anterior" onClick={onPrev} className="v2-cal-nav"><ChevronLeft size={18} /></button>
        {/* O mês ouve-se ao mudar (19.ª crítica): as setas mudavam-no em silêncio. */}
        <h2 className="v2-cal-month" data-testid="calendar-v2-month" aria-live="polite">{format(currentDate, 'MMMM yyyy', { locale: pt })}</h2>
        <button type="button" aria-label="Mês seguinte" onClick={onNext} className="v2-cal-nav"><ChevronRight size={18} /></button>
      </div>
      {/* Noutro mês, o caminho de volta (19.ª crítica). */}
      {onToday && format(currentDate, 'yyyy-MM') !== todayStr.slice(0, 7) && (
        <button type="button" className="v2-link v2-cal-today" data-testid="calendar-back-today" onClick={onToday}>Voltar a hoje</button>
      )}

      <div className="v2-cal-grid" role="group" aria-label={format(currentDate, 'MMMM yyyy', { locale: pt })}>
        {DIAS.map((d) => <span key={d} className="v2-cal-wd" aria-hidden="true">{d}</span>)}
        {Array.from({ length: firstWeekday }).map((_, i) => <span key={`e-${i}`} aria-hidden="true" />)}
        {daysInMonth.map((date) => {
          const dayStr = format(date, 'yyyy-MM-dd');
          const races = racesByDay.get(dayStr) || [];
          // Bug #117: a prova é uma marca só — a corrida que a registou não acende outra.
          const runs = runsWithoutRaceRuns(runsByDay.get(dayStr) || [], races);
          /* Um treino do plano que passou sem registo (8.ª crítica, P2): o círculo oco na cor do tipo,
             o mesmo estado da faixa do Início (dayStatus). Segue o filtro, como as outras marcas. */
          const doPlano = planByDay?.get(dayStr);
          /* O dia de uma prova cancelada: ela já não se desenha (20.ª crítica, bloco C), e o item do plano
             desse dia também não fica por registar nem planeado, como quando ela ainda tapava o dia. */
          const diaCancelado = canceladas.some((r) => typeof r?.date === 'string' && r.date.slice(0, 10) === dayStr);
          const estadoPlano = doPlano && !races.length && !diaCancelado
            ? dayStatus(dayStr, { today: todayStr, items: doPlano, raceEvents: canceladas, runs: allRuns || runsByDay.get(dayStr) || [], gym: allGym || gymByDay.get(dayStr) || [] }) : null;
          const passa = (k) => TYPE_COLOR[k] && (filter.type === CALENDAR_ALL || filter.type === k);
          // Num dia parcial, o que falta leva a marca dele ao lado do que se fez (9.ª crítica, P2).
          // A prova só do plano, por registar ou ainda por vir (15.ª crítica, P2: a de hoje ou futura não
          // tinha marca, porque o openPlanItems só conta treinos).
          const faltam = !estadoPlano ? [] : estadoPlano.kind === 'prova' && (estadoPlano.state === 'porRegistar' || estadoPlano.state === 'planeado') ? ['prova']
            : [...new Set(openPlanItems(dayStr, { items: doPlano, runs: allRuns || runsByDay.get(dayStr) || [], gym: allGym || gymByDay.get(dayStr) || [] }).map((i) => i.kind))];
          /* Com os treinos por ler, falhados ou presos (revisão de aa1aa603), hoje e os dias passados ficam sem as marcas do
             que falta; o que aí vem continua no plano. */
          const porRegistar = dayStr < todayStr && !treinosIncertos ? faltam.filter(passa) : [];
          const noPlano = (treinosIncertos ? dayStr > todayStr : dayStr >= todayStr) ? faltam.filter(passa) : [];
          const marks = [
            // O que aí vem no plano: o ponto cheio, sem visto (o feito) nem anel (o que falta).
            ...noPlano.map((k) => ({ key: k, planned: true, color: TYPE_COLOR[k] })),
            ...porRegistar.map((k) => ({ key: k, hollow: true, color: TYPE_LINE[k], label: `${NOME[k]} do plano, por registar` })),
            runs.length > 0 && { key: 'corrida', color: TYPE_COLOR.corrida, walk: runs.every(isWalk), label: runs.every(isWalk) ? 'caminhada' : 'corrida' },
            (gymByDay.get(dayStr) || []).length > 0 && { key: 'ginasio', color: TYPE_COLOR.ginasio, label: 'ginásio' },
            (mealsByDay.get(dayStr) || []).length > 0 && { key: 'nutricao', color: TYPE_COLOR.nutricao, label: 'refeições' },
            (bodyByDay.get(dayStr) || []).length > 0 && { key: 'corpo', color: TYPE_COLOR.corpo, label: 'avaliação' },
          ].filter(Boolean);
          const selected = isSameDay(date, selectedDate);
          const isToday = isSameDay(date, today);
          const isRace = races.length > 0;
          /* O estado da prova é o de dayStatus (utils/raceDayPhase.js), o mesmo da faixa do Início e
             das Provas (7.ª crítica, P1): sem a corrida ligada à prova, o losango fica oco. Com todas
             as corridas (allRuns): a que a registou pode ser de outro dia. */
          // Sem allRuns, as corridas do dia SEM o filtro de runsWithoutRaceRuns (o `runs` de cima já
          // tirou a corrida que registou a prova, e com ele toda a prova ficava «por registar»).
          const corridasDaProva = allRuns || runsByDay.get(dayStr) || [];
          // O estado de cada prova (revisão da 7.ª crítica): com duas no mesmo dia, cada uma o seu.
          const provas = races.map((r) => ({ race: r, state: dayStatus(dayStr, { today: todayStr, raceEvents: [r], runs: corridasDaProva }).state }))
            .map((p) => ({ ...p, porRegistar: p.state === 'provaPorRegistar' }));
          // O losango fica oco até todas as provas do dia estarem corridas e registadas.
          const raceHollow = provas.some((p) => p.state !== 'provaRegistada');
          const label = [
            format(date, "d 'de' MMMM", { locale: pt }),
            isToday ? 'hoje' : null,
            // Com duas provas, o estado de cada uma (aviso do hook de 8b78ed08): «São Silvestre, registada;
            // Milha Noturna, por registar». Com uma, só o «por registar», como antes.
            isRace ? `prova: ${provas.map((p) => `${p.race.name || 'prova'}${p.porRegistar ? ', por registar' : provas.length > 1 && p.state === 'provaRegistada' ? ', registada' : ''}`).join('; ')}` : null,
            ...marks.map((m) => m.label).filter(Boolean),
            noPlano.length ? `no plano: ${noPlano.map((k) => NOME[k]).join(' e ')}` : null,
          ].filter(Boolean).join(', ');
          return (
            <button
              key={dayStr}
              type="button"
              data-testid={`calendar-day-${dayStr}`}
              aria-label={label}
              aria-pressed={selected}
              onClick={() => onSelect(date)}
              className={`v2-cal-day${selected ? ' is-selected' : ''}${isToday ? ' is-today' : ''}${isRace ? ' is-race' : ''}`}
            >
              <span className="v2-cal-n v2-num">{date.getDate()}</span>
              <span className="v2-cal-dots" aria-hidden="true">
                {/* A forma também diz o tipo (3.ª crítica, P2): a prova é um losango. */}
                {isRace && (raceHollow
                  ? <i className="v2-cal-mark is-prova is-hollow" data-mark="prova" data-state={provas.some((p) => p.porRegistar) ? 'por-registar' : 'por-correr'} style={{ borderColor: TYPE_COLOR.prova, color: TYPE_COLOR.prova }} />
                  : <DoneMark type="prova" color={TYPE_COLOR.prova} />)}
                {marks.map((m) => {
                  const oco = m.hollow || (m.planned && m.key === 'prova');
                  if (!oco && !m.planned) return <DoneMark key={m.key} type={m.key} color={m.color} data-testid={m.walk ? `calendar-walk-${dayStr}` : undefined} style={{ opacity: m.walk ? 0.5 : 1 }} />;
                  return <i key={`${m.key}-${m.planned ? 'plano' : 'oco'}`} className={`v2-cal-mark is-${m.key}${oco ? ' is-hollow' : ''}`} data-mark={m.key} data-state={m.planned ? 'planeado' : 'por-registar'} style={oco ? { borderColor: m.color, color: m.color } : { background: m.color }} />;
                })}
              </span>
            </button>
          );
        })}
      </div>

      {/* O filtro é também a legenda: o ponto de cada tipo e o nome, planos. */}
      <div role="group" aria-label="Filtrar a agenda" data-testid="calendar-filter" className="v2-cal-filter">
        <button type="button" aria-pressed={filter.type === CALENDAR_ALL} onClick={() => onChooseType(CALENDAR_ALL)} data-testid="calendar-filter-todos" className="v2-cal-chip">Tudo</button>
        {CALENDAR_RECORD_TYPES.map((t) => (
          <button key={t.key} type="button" aria-pressed={filter.type === t.key} onClick={() => onChooseType(t.key)} data-testid={`calendar-filter-${t.key}`} className="v2-cal-chip">
            <i className={`v2-cal-mark is-${t.key}`} data-mark={t.key} style={{ background: TYPE_COLOR[t.key] || t.color }} aria-hidden="true" />
            {t.label}
          </button>
        ))}
      </div>
      {planByDay && filter.type !== 'nutricao' && filter.type !== 'corpo' && (
        <DayStateLegend testId="calendar-legend" semMeio />
      )}
      {filter.type === 'prova' && (
        <div role="group" aria-label="Estado das provas" className="v2-cal-filter v2-cal-filter-2">
          {RACE_STATUS_FILTERS.map((s) => (
            <button key={s.key} type="button" aria-pressed={filter.raceStatus === s.key} onClick={() => onChooseRaceStatus(s.key)} data-testid={`calendar-filter-prova-${s.key}`} className="v2-cal-chip">
              {s.label}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
