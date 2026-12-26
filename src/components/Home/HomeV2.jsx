import { clockText } from '../../utils/startTime';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import CarolDeletionLine from '../shared/CarolDeletionLine';
import { CalendarDays, Check, ChevronLeft, ChevronRight } from 'lucide-react';
import '../../styles/v2-components.css';
import '../../styles/v2-inicio-semana.css';
import DayRecordList from '../shared/DayRecordList';
import { semTravessao } from '../../utils/noDash';
import { runsWithoutRaceRuns } from '../../utils/raceDay';
import { useAppStore, sliceKnown, sliceReady, sliceRead } from '../../store';
import { addDaysISO } from '../../lib/utils';
import { planGapCandidate, isPlanGapInFlight } from '../../utils/planGap';
import { wasProactiveSent } from '../../utils/coachProactive';
import { buildPlanDays, computeAcceptedWindow, hasCurrentAcceptedPlan, isMealsOnlyPlan, planRaceAhead } from './WeeklyPlanCard';
import { liveItems, trainingItems, planItemTitle, isRacePlanItem, MEAL_LABEL_BY_TIPO } from '../../utils/homeModels';
import { prescriptionExercises } from '../../utils/prescriptionView';
import { mealNutrients } from '../../utils/nutrition';
import { raceForecast } from '../../utils/raceTimes';
import { findRaceRun, formatDuration } from '../../utils/run';
import { raceResultSeconds } from '../../utils/raceOutcome';
import { runRaceAction } from '../../utils/raceActions';
import { heroRaceOf, pendingRacesOf, homeMoment, carolMessagesForMoment, withRaceVoice, withoutOpenRaceAction, withoutDayLine } from '../../utils/homeV2Focus';
import { useRaceDayVoice, raceDoneToday } from '../../utils/raceDayVoice';
import { dayStatus, raceOfDay, openPlanItems, partialDayText, raceDayPhase } from '../../utils/raceDayPhase';
import { divergenceTextV2 } from '../../utils/planDivergence';
import { useCupListing } from '../../utils/useCup';
import RegisterButton from '../shared/RegisterButton';
import ACarregar, { useSlicesReady } from '../shared/ACarregar';
import DayStateLegend from '../shared/DayStateLegend';
import CheckinCard from './CheckinCard';
import GettingStartedCard from './GettingStartedCard';
import { useCoachDailyMessages, MessageAction, MessageActions, MessageText } from './CarolCard';
import { pendingProposalsText, useDayDoneMoment, noPlanCopy } from './DayPlanCard';
import RaceCard, { useRaceCardModel, RaceMilestoneLine } from './RaceCard';
import WeekDoneRibbon from './WeekDoneRibbon';
import usePlanFix from './usePlanFix';
import { weekDone } from './weekDone';
import { isQuotaNoticeActive } from '../../utils/quotaNotice';
import { todaysCheckin } from '../../utils/checkin';
import { checkinReply } from '../../utils/checkinReply';
import { checkinDay } from '../../utils/carolWelcome';
import { isSafetyIntervention } from '../../utils/carolTopics';
import { PAIN_ALARM_THRESHOLD } from '@formulas/checkinAlarms.ts';
import { haptic } from '../../utils/haptics';
import { useHomeDayStore } from '../../store/homeDayStore';

/* O Início no Design v2 (direção C · Painel, 2026-11-24; utils/designV2.js). Só com o v2 ligado: o
   Home.jsx escolhe-o e passa-lhe os mesmos modelos e os mesmos handlers — a lógica é a de sempre,
   só a forma muda. De cima para baixo:
   · o herói: a próxima prova (a contagem a âmbar, o objetivo ou a previsão à direita) ou, sem
     prova, o treino de hoje;
   · a Carol numa linha, com o traço ciano (a primeira mensagem do dia, a mesma do cartão dela);
   · «Hoje»: o treino do dia por extenso, e um toque começa a registá-lo (pedido do Rui, 25/11);
   · «Esta semana»: os 7 dias do plano, o tipo de cada um e um visto nos feitos;
   · «Nutrição de hoje»: as kcal, a proteína e as refeições registadas;
   · o check-in, e a ação do dia (começar o treino, registar a prova, abrir a prova). */

const nf1 = new Intl.NumberFormat('pt-PT', { maximumFractionDigits: 1 });
const nf0 = new Intl.NumberFormat('pt-PT', { maximumFractionDigits: 0, useGrouping: 'always' });
const kmText = (km) => (Number(km) > 0 ? `${nf1.format(Math.round(Number(km) * 10) / 10)} km` : null);
const diasEntre = (a, b) => Math.round((Date.UTC(...b.split('-').map((x, i) => (i === 1 ? x - 1 : +x))) - Date.UTC(...a.split('-').map((x, i) => (i === 1 ? x - 1 : +x)))) / 86400000);

/** Uma célula do dia («18 km» / «amanhã, rodagem longa»), a partir dos itens do plano. */
export function dayCell(items, quando, raceName = null) {
  const vivos = liveItems(items);
  const treino = trainingItems(vivos);
  if (!treino.length) return { big: vivos.length ? 'Descanso' : 'Livre', small: quando, done: false };
  const first = treino[0];
  const titulo = planItemTitle(first, raceName).split(' · ')[0];
  const big = kmText(first.target_distance_km) || (first.target_duration_min ? `${first.target_duration_min} min` : titulo);
  const resto = treino.length > 1 ? ` e mais ${treino.length - 1}` : '';
  return {
    big,
    small: big === titulo ? `${quando}${resto}` : `${quando}, ${titulo.toLowerCase()}${resto}`,
    done: treino.every((i) => i.status === 'concluido'),
    race: isRacePlanItem(first) || !!first.isRace,
  };
}

function Cell({ big, small, dot = null, pct = null, testId, onClick = null, label = null }) {
  const body = (
    <>
      <b className="v2-num">{big}</b>
      <span>{dot && <i className="v2-dot" style={{ background: dot }} aria-hidden="true" />}{small}</span>
      {pct != null && <div className="v2-bar" aria-hidden="true"><i style={{ width: `${Math.max(2, Math.min(100, pct))}%` }} /></div>}
    </>
  );
  // Com ação (as refeições de hoje), o mosaico é um botão.
  return onClick
    ? <button type="button" className="v2-cell v2-cell-btn" data-testid={testId} onClick={onClick} aria-label={label || undefined}>{body}</button>
    : <div className="v2-cell" data-testid={testId}>{body}</div>;
}

const DIAS_CURTOS = ['seg', 'ter', 'qua', 'qui', 'sex', 'sáb', 'dom'];
const DIAS_LONGOS = ['segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado', 'domingo'];

/** A segunda-feira da semana de `iso` (a semana do plano vai de segunda a domingo). */
export function mondayOf(iso) {
  const d = new Date(`${iso}T12:00:00Z`);
  const wd = (d.getUTCDay() + 6) % 7;
  return addDaysISO(iso, -wd);
}

const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const diaMes = (iso) => {
  const [, m, d] = iso.split('-').map(Number);
  return { d, m: MESES_CURTOS[m - 1] };
};

/** O título da faixa: «Esta semana», «Semana passada», «Próxima semana», ou «1 a 7 dez». */
export function weekTitle(offset, mondayISO) {
  if (offset === 0) return 'Esta semana';
  if (offset === -1) return 'Semana passada';
  if (offset === 1) return 'Próxima semana';
  const a = diaMes(mondayISO);
  const b = diaMes(addDaysISO(mondayISO, 6));
  return a.m === b.m ? `${a.d} a ${b.d} ${b.m}` : `${a.d} ${a.m} a ${b.d} ${b.m}`;
}

/** O título do dia escolhido: «Hoje», «Ontem», «Amanhã», ou «qua, 9 dez». */
export function dayTitle(iso, today) {
  const n = diasEntre(today, iso);
  if (n === 0) return 'Hoje';
  if (n === -1) return 'Ontem';
  if (n === 1) return 'Amanhã';
  const { d, m } = diaMes(iso);
  return `${DIAS_CURTOS[diasEntre(mondayOf(iso), iso)]}, ${d} ${m}`;
}
const KIND_LABEL = { prova: 'prova', corrida: 'corrida', ginasio: 'ginásio', descanso: 'descanso', livre: 'livre' };
// Na faixa cabem 7 colunas a 375 px: «descanso» não cabe, diz-se «folga» (o nome acessível diz «descanso»).
const KIND_SHORT = { ...KIND_LABEL, descanso: 'folga' };
// Os pontos da faixa têm tokens próprios (v2.css, --v2-week-*: Opção C, escolha do Rui, 2026-12-07).
// As marcas ocas (por registar) e a do dia parcial: a cor de traço, que se lê também no Claro.
const KIND_LINE = { prova: 'var(--v2-week-race)', corrida: 'var(--run)', ginasio: 'var(--gym)' };
// A linha do título de um treino do plano, cheia na cor da área (a dose forte, 2026-12-20).
const fillOf = (item) => (isRacePlanItem(item) || item.isRace ? undefined : item.kind === 'ginasio' ? 'ginasio' : 'corrida');
const KIND_DOT = { prova: 'var(--v2-week-race)', corrida: 'var(--v2-week-run)', ginasio: 'var(--v2-week-gym)' };

/* Um treino do plano por extenso: o título, o estado (quem chama decide qual), a duração da
   corrida, os exercícios do ginásio (prescription.blocks) e a nota da Carol, onde vêm o ritmo e as
   zonas. É o «Hoje» e o dia escolhido na faixa da semana (pedido do Rui, 2026-12-07: um dia
   futuro só dizia «Ginásio»). Os testids levam o prefixo de quem chama. */
function PlanItemDetail({ item, raceName, state = null, testPrefix }) {
  const prova = isRacePlanItem(item) || item.isRace;
  const exercicios = !prova && item.kind === 'ginasio' ? prescriptionExercises(item.prescription) : [];
  const nota = !prova && typeof item.notes === 'string' && item.notes.trim() ? semTravessao(item.notes.trim()) : null;
  return (
    <>
      <span className="v2-today-head">
        {prova && <i className="v2-dot" style={{ background: 'var(--race)' }} aria-hidden="true" />}
        <b className="v2-today-t">{planItemTitle(item, raceName)}</b>
        {state}
      </span>
      {/* A distância já vem no título («Corrida contínua · 8 km»); a duração, se o plano a tiver. */}
      {!prova && item.kind === 'corrida' && item.target_duration_min > 0 && (
        <span className="v2-today-s" data-testid={`${testPrefix}-duration`}>{item.target_duration_min} min</span>
      )}
      {exercicios.length > 0 && (
        <ul className="v2-today-ex" data-testid={`${testPrefix}-exercises`}>
          {exercicios.map((e) => <li key={e.name}><span>{e.name}</span>{e.target && <b className="v2-num">{e.target}</b>}</li>)}
        </ul>
      )}
      {nota && <span className="v2-today-note" data-testid={`${testPrefix}-note`}>{nota}</span>}
    </>
  );
}

/* «Hoje»: o treino do dia por extenso (o título, o que o plano diz e o estado), e, se está por
   fazer, o toque abre o registo já com o item do plano (o mesmo caminho do «Começar treino»). */
function TodayBlock({ items, open = null, raceName, onStart, heroItemId = null, doneMoment = false, racePassed = false, raceInAgenda = false, raceToRegister = null, onRegisterRace = null, onMarkRace = null, raceRegistered = null, onOpenRace = null, semEstado = false }) {
  const vivos = liveItems(items);
  const treinos = trainingItems(vivos).filter((i) => i.status !== 'cancelado' && !isRacePlanItem(i) && !i.isRace);
  if (!treinos.length) {
    const doPlano = vivos.some((i) => isRacePlanItem(i) || i.isRace);
    /* O herói e as Provas leem a agenda (6.ª crítica, P1): uma prova que só o plano marca não é «a
       prova de hoje», e diz-se o que é, sem o «Hoje, o que conta é a prova». Uma prova da agenda
       sem item no plano continua a ser a prova de hoje (7.ª crítica, P1: o «Hoje» é o sítio do
       «Registar» dela). */
    const prova = raceInAgenda;
    const soNoPlano = doPlano && !raceInAgenda;
    /* Com a prova só no plano, o herói diz o facto («hoje, prova no plano») e o «Hoje» a explicação,
       sem repetir «Prova no plano» (revisão de 6e74f7a2). */
    const titulo = prova ? `Prova${raceName ? `: ${raceName}` : ''}` : soNoPlano ? 'Não está nas tuas provas' : vivos.length ? 'Descanso' : 'Sem treino no plano';
    // Acabada a prova de hoje (o Início já passou à véspera da de amanhã), já não «conta» (4.ª crítica).
    // Sem «Hoje, o que conta é a prova.» (6.ª crítica, P2): o herói e a Carol já o dizem.
    /* Registada, a prova de hoje parecia esquecida («A prova de hoje já passou.»): diz o resultado, e o toque abre-a
       (21.ª crítica, n.º 33). Sem tempo no registo, a frase de sempre. */
    const registada = prova && !raceToRegister && raceRegistered?.seconds > 0 ? `Prova registada: ${formatDuration(Math.round(raceRegistered.seconds))}.` : null;
    const sub = prova ? (raceToRegister ? 'A prova de hoje já passou. Falta registá-la.' : registada || (racePassed ? 'A prova de hoje já passou.' : null))
      : soNoPlano ? 'Marca-a nas Provas para eu a acompanhar no dia.'
        : vivos.length ? 'Hoje é para recuperar.' : 'O plano não tem nada para hoje.';
    return (
      <div className="v2-panel v2-today" data-testid="home-v2-today">
        <b className="v2-today-t">{titulo}</b>
        {registada && onOpenRace ? (
          <button type="button" className="v2-link v2-link-inline v2-today-s" data-testid="home-v2-today-registered" onClick={() => onOpenRace(raceRegistered.id)}>{registada}</button>
        ) : sub && <span className="v2-today-s">{sub}</span>}
        {/* A prova de hoje já passou e falta registá-la (7.ª crítica, P1): o «Registar» é dela, aqui, e
            a linha «Falta registar» dessa prova sai (eram duas vezes a mesma prova no Início). */}
        {/* A prova só no plano tem caminho (7.ª crítica, P2): marcá-la nas Provas, já com a data e a
            distância do item do plano. */}
        {soNoPlano && onMarkRace && (
          <button type="button" className="v2-act is-acc" data-testid="home-v2-mark-race" onClick={onMarkRace}>Marcar nas Provas</button>
        )}
        {prova && raceToRegister && onRegisterRace && (
          <RegisterButton data-testid="home-v2-today-register" onClick={() => onRegisterRace(raceToRegister.id)} aria-label={`Registar a prova: ${raceToRegister.name || 'prova de hoje'}`} />
        )}
      </div>
    );
  }
  return (
    <div className="v2-today-list">
      {treinos.map((item) => {
        const feito = item.status === 'concluido' || (!!open && !open.includes(item));
        const titulo = planItemTitle(item, raceName);
        const detalhe = (
          <PlanItemDetail
            item={item}
            raceName={raceName}
            testPrefix="home-v2-today"
            state={semEstado && !feito ? null : <span className={`v2-today-state${feito ? ' is-done' : ''}${feito && doneMoment ? ' day-done-check' : ''}`} data-testid="home-v2-today-state">{feito ? 'Feito' : 'Por fazer'}</span>}
          />
        );
        /* Com os treinos por ler ou falhados (revisão de 3d4bf6bc), o treino mostra-se sem estado e sem o toque que
           o regista: a corrida feita hoje parecia «Por fazer», e registá-la outra vez duplicava-a. */
        if (semEstado) return <div key={item.id} className="v2-panel v2-today" data-fill={fillOf(item)} data-testid="home-v2-today">{detalhe}</div>;
        /* O treino que o botão principal já regista: o cartão só o mostra (18.ª crítica, P2: o botão, o
           «Registar» do cartão e o cartão inteiro faziam o mesmo). */
        return feito || item.id === heroItemId ? (
          <div key={item.id} className="v2-panel v2-today" data-fill={fillOf(item)} data-testid="home-v2-today">{detalhe}</div>
        ) : (
          <button key={item.id} type="button" className="v2-panel v2-today v2-today-btn" data-fill={fillOf(item)} data-testid="home-v2-today" onClick={() => onStart(item)} aria-label={`${titulo}, por fazer. Começar a registar`}>
            {detalhe}
            <RegisterButton as="span" />
          </button>
        );
      })}
      {/* A prova de hoje já passou e falta registá-la, num dia que ainda tem treino (revisão pré-deploy
          de 8b78ed08: a linha «Falta registar» sai a contar com este «Registar», e sem ele a prova
          sumia do Início). */}
      {raceInAgenda && raceToRegister && onRegisterRace && (
        <div className="v2-panel v2-today" data-testid="home-v2-today-race">
          <b className="v2-today-t">{`Prova${raceToRegister.name ? `: ${raceToRegister.name}` : ''}`}</b>
          <span className="v2-today-s">A prova de hoje já passou. Falta registá-la.</span>
          <RegisterButton data-testid="home-v2-today-register" onClick={() => onRegisterRace(raceToRegister.id)} aria-label={`Registar a prova: ${raceToRegister.name || 'prova de hoje'}`} />
        </div>
      )}
    </div>
  );
}

/* As ações de uma mensagem da Carol (a prova, a inscrição no Troféu): as mesmas do cartão de sempre. */
function CarolMessageActions({ m, onOpenRace }) {
  if (!m) return null;
  if (m.actions?.length) return <div className="v2-say-act"><MessageActions actions={m.actions} onOpenRace={onOpenRace} /></div>;
  if (m.action) return <div className="v2-say-act"><MessageAction action={m.action} onOpenRace={onOpenRace} /></div>;
  return null;
}

/* A faixa da semana (segunda a domingo): o tipo de cada dia e um visto nos feitos. Desliza para
   trás e para a frente (e tem setas, para quem não desliza e para o teclado), e cada dia é um
   botão: escolhido, o «Hoje» por baixo passa a mostrar esse dia (pedido do Rui, 2026-12-07).

   O deslizar segue o dedo (2.º pedido do Rui, 2026-12-07: «mais suave»): a faixa tem três
   semanas lado a lado (a anterior, a que se vê, a seguinte) e só a do meio se vê. Durante o gesto
   a faixa anda com o dedo; ao largar, um gesto curto volta ao sítio e um gesto comprido troca de
   semana. A troca muda logo o estado (o título, os dias) e a faixa parte de onde o dedo a deixou
   até ao centro, com ease-out (FLIP: a semana que se via passa a ser a vizinha, no mesmo sítio do
   ecrã). As setas fazem a mesma animação. Com prefers-reduced-motion, troca direta, sem seguir o
   dedo. O gesto só conta na horizontal (touch-action: pan-y): o deslizar da página fica com o
   browser, que cancela o nosso (pointercancel) e a faixa volta ao sítio. */
const SWIPE_MIN = 40;
const DRAG_START = 8;
const SLIDE = 'transform 280ms cubic-bezier(0.22, 1, 0.36, 1)';
const reducedMotion = () => typeof window === 'undefined' || typeof window.matchMedia !== 'function'
  || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
// A faixa tem 300% de largura: 100%/3 é uma semana. -1 é a do meio.
const trackAt = (weeks, px = 0) => `translateX(calc(${weeks} * 100% / 3 + ${px}px))`;

/* O dia parcial (9.ª crítica, P2): metade cheia na cor do que se fez, o contorno na do que falta.
   A metade cheia é a cor das outras marcas cheias (KIND_DOT), com o aro escuro no Claro
   (.v2-week-half, 19.ª crítica): no Claro era azul e verde escuros, ao lado do néon com aro. */
const HalfDot = ({ done, open }) => (
  <svg className="v2-week-hollow" data-kind={done} data-state="parcial" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
    <circle cx="8" cy="8" r="6" fill="none" stroke={KIND_LINE[open]} strokeWidth="2" />
    <path className="v2-week-half" d="M8 1 A7 7 0 0 0 8 15 Z" fill={KIND_DOT[done] || KIND_LINE[done]} />
  </svg>
);

/* O losango oco da prova por correr (13.ª crítica, P2): só a corrida leva o visto. A que já passou e
   falta registar leva um ponto no meio (14.ª crítica, P2): oca, parecia «por correr». */
const HollowDiamond = ({ color, pending = false }) => (
  <svg className="v2-week-hollow" data-kind="prova" data-state={pending ? 'por-registar' : 'por-correr'} width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
    <path d="M8 1.5 L14.5 8 L8 14.5 L1.5 8 Z" fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" />
    {pending && <circle cx="8" cy="8" r="2" fill={color} />}
  </svg>
);

/* A marca de um tipo na faixa, conforme o estado do dia: feito, por registar ou planeado. */
function marcaDoTipo(kind, { feito, porRegistar, segundo = false }) {
  const extra = segundo ? { 'data-testid': 'home-v2-week-second' } : {};
  if (porRegistar && KIND_DOT[kind]) return <i className="v2-week-hollow-dot" data-kind={kind} data-state="por-registar" style={{ borderColor: KIND_LINE[kind] }} {...extra} />;
  if (feito && KIND_DOT[kind]) return <span className="v2-week-done" data-kind={kind} style={{ background: KIND_DOT[kind] }} {...extra}><Check size={11} strokeWidth={3.5} /></span>;
  if (feito) return <Check size={14} strokeWidth={3} />;
  return KIND_DOT[kind] ? <i className="v2-dot" data-state="planeado" style={{ background: KIND_DOT[kind], margin: 0 }} {...extra} /> : <i className="v2-week-none" />;
}

function WeekDays({ days, today, selected, onSelect, statusOf, label, live, canSelect }) {
  return (
    <ol
      className="v2-week"
      data-testid={live ? 'home-v2-week' : undefined}
      aria-label={live ? label : undefined}
      aria-hidden={live ? undefined : 'true'}
      inert={live ? undefined : true}
    >
      {days.map((d, i) => {
        // O estado do dia é o de dayStatus (utils/raceDayPhase.js), o mesmo do Calendário e das
        // Provas: a prova de cada dia (com ou sem item no plano), e o que foi feito ganha ao plano.
        const estado = statusOf(d.dateISO, d.items);
        const { kind, state } = estado;
        const parcial = state === 'parcial';
        const feito = state === 'feito' || state === 'provaRegistada';
        const provaPorRegistar = state === 'provaPorRegistar';
        const porRegistar = provaPorRegistar || state === 'porRegistar';
        const hoje = d.dateISO === today;
        const escolhido = live && d.dateISO === selected;
        /* Um segundo treino no dia (19.ª crítica): a faixa mostrava só o primeiro. Vê-se «+1» e o nome
           acessível di-lo. O dia parcial já conta os dois («1 de 2»). */
        const treinosDoDia = parcial || kind === 'prova' ? [] : trainingItems(liveItems(d.items || [])).filter((t) => t.status !== 'cancelado' && !isRacePlanItem(t) && !t.isRace);
        const outros = treinosDoDia.length > 1 ? treinosDoDia.length - 1 : 0;
        const outrosNomes = outros ? [...new Set(treinosDoDia.map((t) => KIND_LABEL[t.kind] || t.kind))] : [];
        // Sem tipo (as provas por ler num dia sem treino, revisão de 3d4bf6bc): o nome do dia, sem «Livre» nem «Descanso».
        const tipoTexto = outros ? (outrosNomes.length > 1 ? outrosNomes.join(' e ') : `${treinosDoDia.length} treinos de ${outrosNomes[0]}`) : (KIND_LABEL[kind] || '');
        return (
          <li key={i}>
            <button
              type="button"
              className={`v2-week-d${hoje ? ' is-today' : ''}${escolhido ? ' is-selected' : ''}${kind === 'prova' ? ' is-race' : ''}`}
              data-testid={live ? 'home-v2-week-day' : undefined}
              aria-pressed={live ? escolhido : undefined}
              aria-label={`${DIAS_LONGOS[i]}${hoje ? ', hoje' : ''}${parcial || tipoTexto ? `: ${parcial ? partialDayText(estado, d.dateISO, today) : tipoTexto}` : ''}${feito ? (kind === 'prova' ? ', registada' : ', feito') : porRegistar ? ', por registar' : ''}`}
              tabIndex={live ? undefined : -1}
              onClick={live ? () => { if (canSelect()) { haptic('select'); onSelect(d.dateISO); } } : undefined}
            >
              <span className="v2-week-n">{DIAS_CURTOS[i]}</span>
              <span className={`v2-week-k${outros ? ' is-two' : ''}`} aria-hidden="true">
                {/* Feito: o círculo cheio na cor do tipo, com o visto por dentro (o tipo não se perde). */}
                {parcial ? <HalfDot done={kind} open={estado.open[0].kind} />
                  : kind === 'prova' && !feito ? <HollowDiamond color={KIND_DOT.prova} pending={porRegistar} />
                  : marcaDoTipo(kind, { feito, porRegistar })}
                {/* Dois treinos (20.ª crítica, P2): o segundo ponto, como no Calendário. O «+1» no texto não cabia
                    na coluna (47,8 px em 47,7) e não se via. */}
                {outros > 0 && marcaDoTipo(treinosDoDia[1].kind, { feito, porRegistar, segundo: true })}
              </span>
              <span className="v2-week-l">{parcial ? `${estado.done} de ${estado.total}` : KIND_SHORT[kind]}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

function WeekStrip({ weeks, today, selected, onSelect, statusOf, title, onPrev, onNext }) {
  const track = useRef(null);
  const gesture = useRef(null);
  const swipedAt = useRef(0);
  const slideFrom = useRef(null);
  const setTrack = (weeksPos, px, animate) => {
    const el = track.current;
    if (!el) return;
    el.style.transition = animate ? SLIDE : 'none';
    el.style.transform = trackAt(weeksPos, px);
  };
  // dir +1: a semana seguinte; -1: a anterior. px: onde o dedo deixou a faixa.
  const go = (dir, px = 0) => {
    slideFrom.current = reducedMotion() ? null : { pos: dir > 0 ? 0 : -2, px };
    haptic('select');
    if (dir > 0) onNext(); else onPrev();
  };
  const monday = weeks[1]?.[0]?.dateISO;
  useLayoutEffect(() => {
    const from = slideFrom.current;
    slideFrom.current = null;
    if (!from) { setTrack(-1, 0, false); return; }
    setTrack(from.pos, from.px, false);
    track.current?.getBoundingClientRect(); // o ponto de partida fica pintado antes da transição
    setTrack(-1, 0, true);
  }, [monday]);

  const onPointerDown = (e) => {
    if (e.button > 0) return;
    gesture.current = { x: e.clientX, y: e.clientY, dragging: false };
  };
  const onPointerMove = (e) => {
    const g = gesture.current;
    if (!g || reducedMotion()) return;
    const dx = e.clientX - g.x;
    if (!g.dragging) {
      if (Math.abs(dx) < DRAG_START || Math.abs(dx) < Math.abs(e.clientY - g.y)) return;
      g.dragging = true;
      try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch { /* sem captura: segue na mesma */ }
    }
    setTrack(-1, dx, false);
  };
  const onPointerUp = (e) => {
    const g = gesture.current;
    gesture.current = null;
    if (!g) return;
    const dx = e.clientX - g.x; const dy = e.clientY - g.y;
    if (Math.abs(dx) >= SWIPE_MIN && Math.abs(dx) >= Math.abs(dy)) {
      swipedAt.current = Date.now();
      go(dx < 0 ? 1 : -1, g.dragging ? dx : 0);
    } else if (g.dragging) {
      // Curto de mais: volta ao sítio, e o toque não escolhe um dia.
      swipedAt.current = Date.now();
      setTrack(-1, 0, !reducedMotion());
    }
  };
  const onPointerCancel = () => {
    const g = gesture.current;
    gesture.current = null;
    if (g?.dragging) setTrack(-1, 0, !reducedMotion());
  };
  const canSelect = () => Date.now() - swipedAt.current > 350;
  const shared = { today, selected, onSelect, statusOf, canSelect };
  return (
    <div className="v2-weeknav" data-testid="home-v2-weeknav">
      <div className="v2-weeknav-head">
        <button type="button" className="v2-weeknav-arrow" onClick={() => go(-1)} aria-label="Semana anterior" data-testid="home-v2-week-prev"><ChevronLeft size={20} aria-hidden="true" /></button>
        <h2 className="v2-label v2-weeknav-t" aria-live="polite" data-testid="home-v2-week-title">{title}</h2>
        <button type="button" className="v2-weeknav-arrow" onClick={() => go(1)} aria-label="Semana seguinte" data-testid="home-v2-week-next"><ChevronRight size={20} aria-hidden="true" /></button>
      </div>
      <div
        className="v2-week-viewport"
        data-testid="home-v2-week-viewport"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
      >
        <div className="v2-week-track" ref={track} data-testid="home-v2-week-track">
          <WeekDays days={weeks[0]} {...shared} live={false} />
          <WeekDays days={weeks[1]} {...shared} live label={title} />
          <WeekDays days={weeks[2]} {...shared} live={false} />
        </div>
      </div>
      {/* O tipo está escrito por baixo de cada dia; a legenda diz só o estado (12.ª crítica, P3). */}
      <DayStateLegend testId="home-v2-week-legend" />
    </div>
  );
}

const ESTADO = { feito: 'Feito', porRegistar: 'Por registar', porFazer: 'Por fazer' };
/* Outro dia que não hoje: a prova desse dia (com ou sem item no plano), o que o plano dizia (com
   o estado), o que foi registado e o caminho para o Calendário. Os registos são os cartões do
   detalhe do dia do Calendário (DayRecordList) sem Editar nem Eliminar, que se fazem no
   Calendário; a análise da Carol que pede conversa mantém «Falar com a Carol» / «Dispensar».
   Sem as ações de hoje: nada de começar um treino. */
const ESTADO_PROVA = { provaPorRegistar: 'Por registar', provaRegistada: 'Registada' };

function OtherDay({ iso, today, items, race, records, onOpenCalendar, status = null, onRegisterRace = null, onRegisterItem = null, semEstado = false, itensIncertos = false, provasIncertas = false }) {
  const raceName = race?.name || null;
  const vivos = liveItems(items);
  const treinos = trainingItems(vivos).filter((i) => i.status !== 'cancelado');
  /* Com os treinos nunca lidos, não se sabe o que falta (revisão de c4295d30): ontem dizia «Por registar» com
     «Registar», e a corrida ficava gravada duas vezes. A regra do «Hoje» (semEstado). */
  const abertos = openPlanItems(iso, { items, runs: records.allRuns || records.runs, gym: records.gym });
  const provaNoPlano = treinos.some((i) => isRacePlanItem(i) || i.isRace);
  const temRegistos = records.runs.length + records.gym.length + records.meals.length + records.body.length > 0;
  const passado = iso < today;
  /* O estado da prova desse dia é o de dayStatus, o mesmo da faixa e das Provas (7.ª crítica, P1):
     por registar até haver a corrida ligada à prova, e daí o «Registar». */
  const estadoProva = race ? ESTADO_PROVA[status?.state] || null : null;
  const provaEstado = estadoProva && (
    <span className={`v2-today-state${status.state === 'provaRegistada' ? ' is-done' : ''}`} data-testid="home-v2-day-race-state">{estadoProva}</span>
  );
  const registarProva = race && status?.state === 'provaPorRegistar' && onRegisterRace && (
    <RegisterButton data-testid="home-v2-day-race-register" onClick={() => onRegisterRace(race.id)} aria-label={`Registar a prova: ${race.name || 'prova'}`} />
  );
  return (
    <div className="v2-otherday" data-testid="home-v2-day">
      {race && !provaNoPlano && (
        <div className="v2-panel v2-today" data-testid="home-v2-day-race">
          <span className="v2-today-head">
            <i className="v2-dot" style={{ background: 'var(--race)' }} aria-hidden="true" />
            <b className="v2-today-t">{`Dia de prova${raceName ? `: ${raceName}` : ''}`}</b>
          </span>
          {provaEstado}
          {registarProva}
        </div>
      )}
      {treinos.length > 0 ? (
        <div className="v2-today-list" data-testid="home-v2-day-plan">
          {treinos.map((item) => {
            const prova = isRacePlanItem(item) || item.isRace;
            const aberto = abertos.includes(item);
            const estado = item.status === 'concluido' || (!prova && !aberto) ? 'feito' : passado ? 'porRegistar' : 'porFazer';
            return (
              <div key={item.id} className="v2-panel v2-today" data-fill={fillOf(item)} data-testid="home-v2-day-item">
                <PlanItemDetail
                  item={item}
                  raceName={raceName}
                  testPrefix="home-v2-day"
                  state={prova ? provaEstado : semEstado && estado !== 'feito' ? null : <span className={`v2-today-state${estado === 'feito' ? ' is-done' : estado === 'porRegistar' ? ' is-pending' : ''}`} data-testid="home-v2-day-state">{ESTADO[estado]}</span>}
                />
                {prova && registarProva}
                {aberto && passado && !semEstado && onRegisterItem && (
                  <RegisterButton data-testid="home-v2-day-register" onClick={() => onRegisterItem(item)} what={planItemTitle(item, raceName)} />
                )}
              </div>
            );
          })}
        </div>
      ) : itensIncertos && !vivos.length ? null : (
        /* Com os itens do plano nunca lidos, «Sem treino no plano» não se sabe (revisão de c4295d30). */
        <div className="v2-panel v2-today" data-testid="home-v2-day-plan">
          <b className="v2-today-t">{vivos.length ? 'Descanso' : 'Sem treino no plano'}</b>
          {/* Com descanso marcado, o plano tem algo para o dia (19.ª crítica, P2: dizia o contrário). */}
          {/* Com os treinos nunca lidos, «Nada registado neste dia.» também não se sabe. */}
          {/* Com as provas nunca lidas, o dia pode ser de prova: sem «Dia para recuperar.» (revisão de c4295d30). */}
          {!temRegistos && !race && !(semEstado && passado) && !(provasIncertas && !passado && vivos.length) && <span className="v2-today-s">{passado ? 'Nada registado neste dia.' : (vivos.length ? 'Dia para recuperar.' : 'O plano ainda não tem nada para este dia.')}</span>}
        </div>
      )}
      {temRegistos && (
        <div className="v2-otherday-recs" data-testid="home-v2-day-records">
          <DayRecordList runs={records.runs} gym={records.gym} meals={records.meals} body={records.body} hideActions />
        </div>
      )}
      <button type="button" className="v2-act" data-testid="home-v2-day-calendar" onClick={() => onOpenCalendar(iso)}>Abrir este dia no calendário</button>
    </div>
  );
}

export default function HomeV2({ today, gauges, notices, onOpenRace, onRegisterRace, onCreateRace, onCompleteItem, onOpenMeals = null, onGettingStarted = null, onOpenAllRaces = null, onRegisterMeal = null, onOpenMealSuggestion = null }) {
  const { raceEvents, runs, profile, coachPlans, coachPlanItems, loadDailySummary, meals, dailyCheckins, dailySummaryNotice, setActiveTab, coachNotes } = useAppStore();
  const messages = useCoachDailyMessages();
  const [carolAberta, setCarolAberta] = useState(false);
  useEffect(() => { loadDailySummary?.(); }, [today]); // eslint-disable-line react-hooks/exhaustive-deps

  /* Uma só prova manda no ecrã (utils/homeV2Focus.js): a de hoje, a de amanhã, ou a próxima (a
     principal na janela de afinação). Uma que já passou e falta registar não é o herói: fica numa
     linha por baixo, com a ação dela. As jornadas fixas do Troféu futuras saem, como sempre. */
  const { listing: cupListing } = useCupListing();
  const cupFixed = cupListing ? cupListing.isFixed : null;
  const agoraMin = Math.floor(Date.now() / 60000);
  const { race, porRegistar } = useMemo(() => {
    const registadas = new Set((raceEvents || []).filter((e) => findRaceRun(runs, e)).map((e) => e.id));
    const isRegistered = (id) => registadas.has(id);
    const hero = heroRaceOf({ raceEvents, today, runs, isRegistered, cupFixed });
    // Todas as por registar, uma linha cada (6.ª crítica, P1).
    const pendentes = pendingRacesOf({ raceEvents, today, isRegistered });
    /* A semana da prova (4.ª crítica, P2): a prova de hoje já acabou e há outra amanhã → o Início
       passa à véspera da de amanhã; a de hoje, se falta registar, fica na primeira linha discreta. */
    if (hero && String(hero.date).slice(0, 10) === today && raceDoneToday(hero, runs, new Date(agoraMin * 60000))) {
      const amanha = heroRaceOf({ raceEvents: (raceEvents || []).filter((e) => e.id !== hero.id), today, runs, isRegistered, cupFixed });
      if (amanha && String(amanha.date).slice(0, 10) === addDaysISO(today, 1)) {
        return { race: amanha, porRegistar: isRegistered(hero.id) ? pendentes : [hero, ...pendentes] };
      }
    }
    return { race: hero, porRegistar: pendentes };
  }, [raceEvents, runs, today, cupFixed, agoraMin]);
  const momento = homeMoment(race, today);
  /* A fala única da Carol sobre a prova (utils/raceDayVoice.js): a mesma do hub, do Calendário e das
     Leituras, com a ação da fase (o plano antes da partida, o registo depois). */
  const raceVoice = useRaceDayVoice(momento === 'prova' || momento === 'vespera' ? race : null);
  /* No dia da prova, o Início é só a prova (3.ª crítica, distill): o herói, a fala da Carol e uma
     ação âmbar. Sem o «Hoje», a semana, a nutrição, o «O que falta para começar» e a pergunta do
     check-in (o check-in já feito fica, com a resposta dela). */
  const diaDaProva = momento === 'prova';
  /* Os conflitos do plano (um treino de 18 km no dia da prova; duas principais no mesmo bloco) vão
     para o topo, por cima do herói: na aba lateral ficavam escondidos. */
  const conflitos = (notices?.alerts || []).filter((a) => a?.id === 'plano' || a?.id === 'conflito-provas');
  /* A segurança no dia da prova (revisão de b2a904c3): uma dor acima do limiar no check-in de hoje
     sobe ao topo, com os assuntos dela (a intervenção da dor, se o servidor a abriu); sem esse
     assunto, o aviso da dor com a resposta dela ao check-in. 9.ª crítica, P2: por cima do herói só a
     dor e a carga grave; os outros assuntos e os conflitos do plano ficam por baixo da prova. */
  const assuntosDoDia = diaDaProva ? (notices?.alerts || []).filter((a) => a?.id === 'assuntos') : [];
  const assuntos = isSafetyIntervention(profile) ? assuntosDoDia : [];
  // A carga acima do limite; «corres menos do que a prova pede» (volume) não é para hoje.
  const cargaGrave = diaDaProva ? (notices?.alerts || []).filter((a) => a?.id === 'carga' && a.state !== 'volume') : [];
  const checkinHoje = todaysCheckin(dailyCheckins, today);
  const dorAlta = diaDaProva && (Number(checkinHoje?.pain) || 0) >= PAIN_ALARM_THRESHOLD;
  const dorTexto = dorAlta && !assuntos.length
    ? checkinReply(dailyCheckins, today, checkinDay(today, { coachPlans, coachPlanItems, raceEvents, coachNotes }), { agora: new Date(agoraMin * 60000) })?.text
    : null;
  const avisosDoTopo = [
    ...(dorTexto ? [{ id: 'dor', title: 'A dor que marcaste hoje', message: dorTexto, onTalk: () => setActiveTab?.('coach') }] : []),
    ...assuntos,
    ...cargaGrave,
    ...(diaDaProva ? [] : conflitos),
  ];
  /* No dia da prova, até à partida, só o ajuste desta prova (15.ª crítica, P2, e a revisão dela): de manhã
     aparecia o conserto da prova de amanhã, mas «Tirar a rodagem do dia da prova» é desta e serve de
     manhã. Os motivos de outras provas, e o conflito entre provas, só depois da partida. */
  const depoisDaPartida = diaDaProva && race && raceDayPhase(race, { agora: new Date(agoraMin * 60000) }) !== 'antes';
  const conflitosDestaProva = diaDaProva && !depoisDaPartida ? conflitos.flatMap((a) => {
    if (a.id !== 'plano') return [];
    const desta = (a.reasons || []).filter((r) => r.fix?.raceId && r.fix.raceId === race?.id);
    return desta.length ? [{
      ...a, message: divergenceTextV2(desta), fixes: desta.map((r) => r.fix), fixesAll: true,
      ...(a.lines ? { lines: a.lines.filter((l) => l.fix?.raceId && l.fix.raceId === race?.id) } : {}),
    }] : [];
  }) : conflitos;
  const avisosDaProvaEmBaixo = diaDaProva ? [...assuntosDoDia.filter((a) => !assuntos.includes(a)), ...conflitosDestaProva] : [];
  const TOPO_TESTID = { dor: 'home-v2-pain-alert', assuntos: 'home-v2-topics-alert', carga: 'home-v2-load-alert' };
  const { consertando, consertar } = usePlanFix();
  /* Um aviso grave fica à vista (7.ª crítica, P1): o que não é informação e não subiu ao topo (a carga,
     os assuntos fora do dia da prova) ocupa o lugar da linha da Carol, com a ação dele. No dia da
     prova, o Início é só a prova. */
  /* Dispensado o aviso, o painel sai: o foco vai à linha da Carol que fica no lugar dele, e não ao body
     (17.ª crítica, P2). */
  const focusAfterAlert = () => setTimeout(() => {
    const el = document.querySelector('[data-testid="home-v2-carol"]') || document.querySelector('h1');
    if (!el) return;
    if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
    el.focus();
  }, 60);
  const avisoGrave = diaDaProva ? null
    : (notices?.alerts || []).find((a) => a && a.severity && a.severity !== 'info' && !avisosDoTopo.some((t) => t.id === a.id)) || null;
  /* A segurança num dia de treino (19.ª crítica, A1-5): com uma dor que a Carol quer ver antes do treino,
     o aviso vem por cima do herói e o «Registar» passa a secundário. Vinha por baixo do botão. */
  const segurancaEmCima = !!avisoGrave && avisoGrave.id === 'assuntos' && isSafetyIntervention(profile);
  const forecast = useMemo(() => (race ? raceForecast({ race, runs, profile }) : null), [race, runs, profile]);

  // A semana do plano (segunda a domingo); o dia de hoje sai dela.
  const semana = useMemo(() => {
    const segunda = mondayOf(today);
    const window = computeAcceptedWindow(coachPlans, coachPlanItems, today);
    const aceites = (coachPlans || []).filter((p) => p.status === 'aceite');
    const ids = new Set(aceites.map((p) => p.id));
    const items = window ? (coachPlanItems || []).filter((i) => ids.has(i.plan_id)) : [];
    return buildPlanDays(items, segunda, 7, { plans: aceites, today });
  }, [coachPlans, coachPlanItems, today]);
  const hoje = semana.find((d) => d.dateISO === today)?.items || [];

  /* A faixa que desliza: a semana que se vê (0 é esta) e o dia escolhido. Tudo do store: as semanas
     vizinhas não pedem nada ao servidor. Fora desta semana, os itens são os de todos os planos
     aceites (o que se planeou e fez antes), não só os do plano em curso. */
  const pick = useHomeDayStore((s) => s.pick);
  const setPick = useHomeDayStore((s) => s.setPick);
  const escolha = pick?.today === today ? pick : { offset: 0, day: today };
  const semanaOffset = escolha.offset;
  const diaEscolhido = escolha.day;
  const setSemanaOffset = (v) => setPick(today, (a) => ({ offset: typeof v === 'function' ? v(a.offset) : v }));
  const setDiaEscolhido = (v) => setPick(today, (a) => ({ day: typeof v === 'function' ? v(a.day) : v }));
  const segundaVista = addDaysISO(mondayOf(today), semanaOffset * 7);
  // A semana que se vê e as duas vizinhas (a faixa desliza entre elas e mostra-as durante o gesto).
  const semanasFaixa = useMemo(() => {
    const aceites = (coachPlans || []).filter((p) => p.status === 'aceite');
    const ids = new Set(aceites.map((p) => p.id));
    const items = (coachPlanItems || []).filter((i) => ids.has(i.plan_id));
    return [-1, 0, 1].map((d) => (semanaOffset + d === 0
      ? semana
      : buildPlanDays(items, addDaysISO(mondayOf(today), (semanaOffset + d) * 7), 7, { plans: aceites, today })));
  }, [semanaOffset, semana, coachPlans, coachPlanItems, today]);
  const semanaVista = semanasFaixa[1];
  const { gymSessions, bodyAssessments, setPendingCalendarDate } = useAppStore();
  const registosDoDia = (iso) => {
    const provas = (raceEvents || []).filter((r) => r?.date?.slice(0, 10) === iso);
    return {
      runs: runsWithoutRaceRuns((runs || []).filter((r) => r?.date === iso), provas),
      allRuns: runs,
      gym: (gymSessions || []).filter((g) => g?.date === iso),
      meals: (meals || []).filter((m) => m?.date === iso),
      body: (bodyAssessments || []).filter((b) => b?.date === iso),
    };
  };
  // O estado de cada dia (utils/raceDayPhase.js, dayStatus): o mesmo da faixa, do dia escolhido, do
  // Calendário e das Provas.
  // Os 21 dias da faixa calculam-se de uma vez (avisos dos hooks de 8b78ed08 e bd2324b7): cada
  // dayStatus percorre as corridas e as provas. Sem chave à mão: o memo depende das próprias semanas
  // (que vêm dos itens do plano), e um dia só usa o valor guardado com os mesmos itens (a mesma lista).
  /* As fatias por ler ou falhadas (revisão de 3d4bf6bc): o que depende delas não se diz. Sem aviso nem frase nova. */
  /* «Não se sabe» é «nunca lida nesta conta» (sliceKnown; revisão de c4295d30): voltar à app sem rede falhava a
     releitura e escondia o que já estava lido. */
  const provasPorChegar = !useSlicesReady(['races']);
  const provasIncertas = !useAppStore((s) => sliceKnown(s, ['races']));
  /* Os treinos decidem o que se oferece registar e o que se diz em falta: só os lidos mesmo (sliceRead; revisão de
     0e5e6a63). Presos sem falhar, depois dos 45 s o sliceKnown dava-os como conhecidos, e ontem dizia «Por registar». */
  const treinosIncertos = !useAppStore((s) => sliceRead(s, ['runs']));
  const itensFalharam = useAppStore((s) => sliceReady(s, ['planItems']) && !sliceKnown(s, ['planItems']));
  const itensIncertos = !useAppStore((s) => sliceKnown(s, ['plans', 'planItems']));
  const perfilFalhou = !useAppStore((s) => sliceKnown(s, ['profile'])) || !profile?.id;
  const estadosFaixa = useMemo(() => {
    const agora = new Date(agoraMin * 60000);
    return new Map(semanasFaixa.flat().map((d) => [d.dateISO, {
      items: d.items,
      estado: dayStatus(d.dateISO, { today, items: d.items, raceEvents, runs, gym: gymSessions, agora }),
    }]));
  }, [semanasFaixa, raceEvents, runs, gymSessions, today, agoraMin]);
  const statusLido = (iso, items) => {
    const guardado = estadosFaixa.get(iso);
    if (guardado && guardado.items === items) return guardado.estado;
    return dayStatus(iso, { today, items, raceEvents, runs, gym: gymSessions, agora: new Date(agoraMin * 60000) });
  };
  /* O que não se sabe fica de fora (revisão de 3d4bf6bc). Com os treinos por ler ou falhados, o dia mostra o que o
     plano diz, sem estado (feito, por registar, parcial): a corrida de hoje parecia por fazer. Com as provas por ler
     ou falhadas, um dia sem treino não diz «Livre» nem «Descanso»: pode ser dia de prova. */
  /* Não saber só vale para a ausência (revisão de aa1aa603): o que o store já mostra feito (um item concluído, ou o dia
     com o registo desse tipo) continua feito; o resto fica planeado. */
  const statusOf = (iso, items) => {
    let e = statusLido(iso, items);
    /* O resto, como antes: o dia calculado sem registos (um parcial trazia o tipo do que se fez, e a faixa dizia
       «ginásio» com o ponto de «no plano» por cima de «Corrida · 8 km»). */
    if (treinosIncertos && e.state !== 'feito' && e.state !== 'provaRegistada') e = { ...dayStatus(iso, { today, items, raceEvents, runs: [], gym: [], agora: new Date(agoraMin * 60000) }), state: 'planeado' };
    if (provasIncertas && (e.kind === 'livre' || e.kind === 'descanso')) e = { ...e, kind: null };
    // «Livre» quer dizer sem plano e sem treino: com os itens ou os treinos nunca lidos, não se sabe (revisão de c4295d30).
    else if ((itensIncertos || treinosIncertos) && e.kind === 'livre') e = { ...e, kind: null };
    return e;
  };
  // O detalhe acompanha a faixa: o mesmo dia da semana que passa a ver-se (12.ª crítica, P2).
  const mudarSemana = (dir) => { setSemanaOffset((o) => o + dir); setDiaEscolhido((d) => addDaysISO(d, dir * 7)); };
  /* O botão sai com o clique: o foco vai ao dia de hoje na faixa, não ao body (18.ª crítica, P2). */
  const voltarHoje = () => {
    setSemanaOffset(0); setDiaEscolhido(today);
    setTimeout(() => document.querySelector('[data-testid="home-v2-week-day"][aria-pressed="true"]')?.focus(), 0);
  };
  const foraDeHoje = diaEscolhido !== today;
  /* Até os planos, as provas e as refeições chegarem, «A carregar…» em vez de «Sem plano acordado» ou de «Ainda sem
     refeições hoje» (21.ª crítica, n.º 1 e 12). */
  /* «A carregar…» só quando não há nada para mostrar (revisão de 77a398b4): com os planos lidos e um plano em curso,
     o «Hoje» mostra-se mesmo com as provas presas; o «sem plano» diz a prova, por isso espera também por elas. A
     nutrição de hoje compõe-se das refeições e do objetivo do perfil (o histórico de objetivos não entra aqui). */
  const planosBaseLidos = useSlicesReady(['plans', 'planItems']);
  const planoLido = useSlicesReady(['plans', 'planItems', 'races']);
  const nutricaoLida = useSlicesReady(['meals', 'profile']);
  const itensEscolhido = useMemo(() => {
    if (!foraDeHoje) return [];
    const dia = semanaVista.find((d) => d.dateISO === diaEscolhido);
    if (dia) return dia.items;
    const aceites = (coachPlans || []).filter((p) => p.status === 'aceite');
    const ids = new Set(aceites.map((p) => p.id));
    return buildPlanDays((coachPlanItems || []).filter((i) => ids.has(i.plan_id)), diaEscolhido, 1, { plans: aceites, today })[0]?.items || [];
  }, [foraDeHoje, semanaVista, diaEscolhido, coachPlans, coachPlanItems, today]);
  const abrirNoCalendario = (iso) => { setPendingCalendarDate?.(iso); setActiveTab?.('calendario'); };
  const raceDateISO = race?.date?.slice(0, 10) || null;
  // O nome da prova de hoje (pela agenda, como o cartão de sempre), mesmo que o herói seja outra.
  // Sem as canceladas (raceOfDay; aviso do hook de bd2324b7): o nome de uma prova cancelada não dá
  // nome ao item de prova do plano.
  const raceName = raceDateISO === today ? race.name : (raceOfDay(raceEvents, today)?.name || null);
  const cHoje = dayCell(hoje, 'hoje', raceName);
  const abertosHoje = openPlanItems(today, { items: hoje, runs, gym: gymSessions });
  // Com os treinos por ler ou falhados, não se sabe o que falta: sem «Registar a corrida de hoje» (registava a dobrar).
  const pendenteHoje = treinosIncertos ? undefined : abertosHoje[0];
  // Um dia sem treino com as provas por ler pode ser dia de prova: nem «Livre», nem «Descanso», nem «recuperar».
  const semTreinoHoje = !trainingItems(liveItems(hoje)).filter((i) => i.status !== 'cancelado' && !isRacePlanItem(i) && !i.isRace).length;
  const esperaProvas = semTreinoHoje && provasIncertas;
  const checkinFeito = (dailyCheckins || []).some((c) => c?.date === today);

  /* Os avisos do Início de sempre, com as mesmas regras (revisão de 2026-11-25: «os avisos para falar
     com a Carol não apareciam» com o v2). O que vem do botão flutuante (useCarolNotices: as
     intervenções, o assunto da carga, os balanços, os insights) já cá estava, montado pelo Home:
     · as propostas de plano por rever (o aviso do «O que faço hoje», DayPlanCard);
     · a semana do plano cumprida (WeekDoneRibbon, weekDone);
     · o momento do dia fechado (useDayDoneMoment, o mesmo do DayPlanCard);
     · o marco da contagem da prova (RaceMilestoneLine, com o modelo do RaceCard);
     · as ações das mensagens da Carol (a prova, a inscrição no Troféu) e o aviso da quota. */
  const propostas = (coachPlans || []).filter((p) => p.status === 'proposto').length;
  /* Sem plano aceite, o «Hoje» diz o que o cartão de sempre diz (noPlanCopy, DayPlanCard): a prova
     de hoje, as propostas no chat, o plano que acabou, ou «Sem plano acordado» com o pedido à
     Carol; e o aviso das propostas só aparece quando esse texto não as diz já (hideBanner). */
  // Só conta como plano o que ainda tem treino de hoje em diante: um plano que vai até à prova
  // com os treinos acabados é «o plano acabou», com o pedido da semana seguinte (2026-12-07).
  const temPlano = hasCurrentAcceptedPlan(coachPlans, coachPlanItems, today);
  /* A linha «O plano» vai com a janela do plano aceite (computeAcceptedWindow), que conta também o de refeições:
     só com ele, o ecrã mostra as refeições de cada dia e a linha saía do Início (revisão da navegação, 2). */
  const temJanela = !!computeAcceptedWindow(coachPlans, coachPlanItems, today);
  /* Só com planos de refeições em curso, a linha diz «Refeições sugeridas» (o título dessa parte n'O plano): «Os
     próximos treinos, um a um» prometia treinos que não há (revisão da navegação). */
  const planosEmCurso = (coachPlans || []).filter((p) => p?.status === 'aceite' && String(p.period_end || '') >= today);
  const soRefeicoes = !temPlano && planosEmCurso.length > 0 && planosEmCurso.every((p) => isMealsOnlyPlan(p, coachPlanItems));
  // A prova do plano (race_id) quando a há e ainda vem aí; senão, a próxima (a do herói).
  const provaDoPlano = planRaceAhead(coachPlans, raceEvents, today, race && raceDateISO > today ? race : null);
  const provaDoPlanoISO = provaDoPlano?.date?.slice(0, 10) || null;
  const semPlano = temPlano ? null : noPlanCopy({
    pendingCount: propostas,
    // Só um plano de treino conta como «o último plano»: o de refeições não (revisão da navegação, 2).
    hadPlan: (coachPlans || []).some((p) => p?.status === 'aceite' && !isMealsOnlyPlan(p, coachPlanItems)),
    raceToday: raceOfDay(raceEvents, today),
    nextRace: provaDoPlano && provaDoPlanoISO > today ? { name: provaDoPlano.name, days: diasEntre(today, provaDoPlanoISO) } : null,
  });
  const mostrarPropostas = propostas > 0 && (temPlano || !semPlano?.hideBanner);
  /* A prova de hoje que já passou e falta registar (dayStatus): com o «Hoje» à vista, o «Registar» é
     dele e a linha «Falta registar» dessa prova sai (7.ª crítica, P1). */
  const estadoHoje = statusOf(today, hoje);
  const hojeLevaRegistar = !diaDaProva && !semPlano && estadoHoje.state === 'provaPorRegistar';
  // A prova de hoje já registada (21.ª crítica, n.º 33): o resultado no «Hoje», com o toque que a abre.
  const provaRegistadaHoje = (() => {
    const p = raceOfDay(raceEvents, today);
    const corrida = p ? findRaceRun(runs, p) : null;
    return p && corrida ? { id: p.id, seconds: raceResultSeconds(corrida) } : null;
  })();
  const semPlanoAcao = () => {
    if (semPlano?.raceId) { onOpenRace(semPlano.raceId); return; }
    const st = useAppStore.getState();
    // Com uma falha de plano antes da prova, o mesmo caminho da notificação (utils/planGap.js):
    // a oferta plan_resume com «Manda a próxima semana» / «Agora não». Já dita e respondida (sem
    // chips à frente), ou sem falha, pede-se a adaptação do plano como antes.
    let gap = null;
    try { gap = !propostas ? planGapCandidate(st, today) : null; } catch { gap = null; }
    // A abertura da app ainda está a pedir esta oferta: não se pede outra vez (dava 409); a
    // resposta entra no chat quando chegar.
    if (gap && isPlanGapInFlight(gap.key)) { setActiveTab?.('coach'); return; }
    if (gap && !wasProactiveSent(st.profile?.id, gap)) st.setProactiveKeyRequested(gap.key);
    else if (!propostas && !(gap && st.coachSuggestions?.length)) st.setCoachIntent('adapt_plan');
    setActiveTab?.('coach');
  };
  const semanaFeita = useMemo(() => weekDone({ plans: coachPlans, planItems: coachPlanItems, today }), [coachPlans, coachPlanItems, today]);
  /* O «Hoje» sem nada por baixo perde também o título (revisão de c4295d30): com as provas ou os itens falhados num
     dia sem treino, ficava só «Hoje». As mesmas condições do bloco do dia, mais a fita da semana e «O plano». */
  const hojeACarregar = !planosBaseLidos || (semPlano && !planoLido) || (esperaProvas && provasPorChegar);
  const hojeSemNada = !foraDeHoje && ((itensFalharam && semTreinoHoje) || (!hojeACarregar && esperaProvas))
    && !semanaFeita && !(planosBaseLidos && (temPlano || temJanela));
  const doneMoment = useDayDoneMoment(hoje, today);
  const raceModel = useRaceCardModel({ race, profile, runs, today });
  const quota = isQuotaNoticeActive(dailySummaryNotice, Date.now(), today) ? dailySummaryNotice.text : null;

  const kcal = gauges?.macros?.find((m) => m.key === 'calories');
  const prot = gauges?.macros?.find((m) => m.key === 'protein');
  const refeicoes = useMemo(() => (meals || []).filter((m) => m?.date === today), [meals, today]);

  // O herói.
  let hero;
  if (race) {
    const dias = diasEntre(today, raceDateISO);
    const hora = clockText(race.start_time);
    const right = forecast?.target
      ? { v: forecast.target.timeLabel, l: 'objetivo' }
      : forecast?.predicted ? { v: forecast.predicted.timeLabel, l: 'previsão' } : null;
    hero = dias === 0
      ? { n: kmText(race.distance_km) || 'Hoje', l: `${race.name}${hora ? `, às ${hora}` : ', hoje'}`, right, race: true }
      : { n: dias === 1 ? 'Amanhã' : `${dias} dias`, l: `para a ${race.name}${kmText(race.distance_km) ? `, ${kmText(race.distance_km)}` : ''}`, right, race: true };
  } else if (esperaProvas || (itensFalharam && semTreinoHoje)) {
    hero = null;
  } else {
    /* Uma prova que só o plano marca não é «a prova de hoje» (6.ª crítica, P1: o herói confia na
       agenda): diz-se que é do plano. */
    // Sem as canceladas, como o estado do dia (raceOfDay; revisão pré-deploy de 8b78ed08).
    const soNoPlano = cHoje.race && !raceOfDay(raceEvents, today);
    hero = { n: cHoje.big, l: soNoPlano ? 'hoje, prova no plano' : cHoje.small === 'hoje' ? 'hoje' : cHoje.small, right: null, race: false };
  }
  /* A prova que só o plano marca (7.ª crítica, P2): «Marcar nas Provas» abre a prova nova já com a
     data e a distância do item do plano (racePrefill, o mesmo caminho do arranque). Só no «Hoje», ao
     pé da razão: no herói também era a mesma ação duas vezes (11.ª crítica, P3). */
  const itemProvaHoje = liveItems(hoje).find((i) => i.status !== 'cancelado' && (isRacePlanItem(i) || i.isRace)) || null;
  const marcarNasProvas = itemProvaHoje && !raceOfDay(raceEvents, today) ? () => {
    const km = Number(itemProvaHoje.target_distance_km);
    useAppStore.getState().setRacePrefill?.({
      date: String(itemProvaHoje.planned_date || today).slice(0, 10),
      ...(km > 0 ? { distance_km: String(km) } : {}),
    });
    onCreateRace();
  } : null;

  /* A ação principal é a do dia: começar o treino de hoje. No dia da prova é a da fase (raceDayAction,
     em baixo): nunca «Registar a prova» antes da partida. Sem treino por fazer não há botão quando outro sítio já cumpre a ação (6.ª crítica,
     P1): a prova abre-se no próprio herói, e o check-in é o cartão dele (eram dois «check-in»). */
  /* O treino de hoje que o aviso do plano diz que não cabe (14.ª crítica, P1: «na véspera só cabe
     corrida leve» e o botão era «Começar a corrida de hoje» para intervalos): o botão principal é o
     conserto, e o aviso não o repete. */
  // No dia da prova não há botão principal do dia: o conserto fica no aviso.
  const consertoDeHoje = pendenteHoje && !diaDaProva
    ? conflitos.flatMap((a) => a.fixes || []).find((f) => f.itemId === pendenteHoje.id) || null
    : null;
  const acaoDoDia = diaDaProva
    ? null
    : consertoDeHoje
      ? { label: consertando === consertoDeHoje.itemId ? 'A mudar o plano…' : consertoDeHoje.label, cls: '', onClick: () => consertar(consertoDeHoje), fix: true, fixItem: consertoDeHoje.itemId }
    : pendenteHoje
      /* «Registar», e não «Começar» (18.ª crítica, P2): a app regista o que se fez, não cronometra. */
      ? { label: pendenteHoje.kind === 'ginasio' ? 'Registar o treino de hoje' : 'Registar a corrida de hoje', cls: '', onClick: () => onCompleteItem(pendenteHoje), itemId: pendenteHoje.id }
      : race || !checkinFeito
        ? null
        : { label: 'Marcar prova', cls: 'is-quiet', onClick: onCreateRace };
  const action = acaoDoDia && segurancaEmCima ? { ...acaoDoDia, cls: 'is-quiet' } : acaoDoDia;
  const painelGrave = avisoGrave && (
    <div className="v2-panel v2-conflict" role="status" data-testid="home-v2-grave-alert" data-alert={avisoGrave.id}>
      <b className="v2-conflict-t"><i className="v2-dot" style={{ background: avisoGrave.severity === 'critical' ? 'var(--danger)' : 'var(--warn)' }} aria-hidden="true" />{avisoGrave.title}</b>
      <span className="v2-conflict-m">{avisoGrave.message}</span>
      {avisoGrave.onTalk && <button type="button" className="v2-act is-acc" onClick={avisoGrave.onTalk}>Falar com a Carol</button>}
      {avisoGrave.onDismiss && <button type="button" className="v2-act" onClick={() => { avisoGrave.onDismiss(); focusAfterAlert(); }}>{avisoGrave.dismissLabel || 'Dispensar'}</button>}
    </div>
  );
  /* Um só «Abrir a prova» (5.ª e 6.ª críticas): o herói de uma prova é tocável e abre-a, por isso a
     fala da Carol não repete a ação. */
  const heroAbreAProva = !!race;
  // Só no próprio dia (revisão pré-deploy de 8b78ed08): com outro dia escolhido na faixa, não há check-in.
  const checkinEmCima = !diaDaProva && !action;
  const semAbrirRepetido = (m) => (heroAbreAProva ? withoutOpenRaceAction(m, race.id) : m);
  // No dia da prova, a única ação é a da fase: «Abrir o plano da prova» antes da partida, «Registar a
  // prova» depois. Registada, a ação seria «Abrir a prova», que o herói já faz.
  const raceDayAction = diaDaProva && raceVoice?.action && raceVoice.action.kind !== 'openRace' ? {
    label: raceVoice.action.label,
    // Pelo seu destino (revisão de 6e74f7a2): «Abrir o plano da prova» abria só o hub.
    onClick: () => (raceVoice.action.registar ? onRegisterRace(race.id) : runRaceAction(raceVoice.action, { onOpenRace })),
  } : null;

  /* A Carol do momento do herói (utils/homeV2Focus.js): num dia de prova, nada de treinos nem da
     véspera de outra prova; na véspera, só a prova de amanhã. A mais específica primeiro. */
  /* Quando o «Hoje» já diz o que o dia é, a Carol não o repete (6.ª crítica, P2): diz o resto ou
     cala-se. Só quando o «Hoje» está à vista: não no dia da prova, nem com outro dia escolhido na
     faixa (aí o bloco é desse dia, e só a Carol diz o que é hoje; revisão de e5b4cea9). */
  const doMomento = useMemo(() => {
    const base = withRaceVoice(carolMessagesForMoment(messages, momento), raceVoice);
    return diaDaProva ? base : withoutDayLine(base);
  }, [messages, momento, raceVoice, diaDaProva]);
  // Sem travessões no texto (direção C): as frases do cartão da Carol trazem-nos.
  const carol = doMomento[0]?.text ? semTravessao(doMomento[0].text) : null;
  const carolLonga = !!carol && (carol.length > 140 || doMomento.length > 1);

  /* A véspera com um foco (8.ª crítica, P2): a prova abre o ecrã, o conflito do plano fica logo a
     seguir, e o administrativo (o que falta registar, «O que falta para começar») desce para o fim.
     Nos outros dias, os conflitos continuam por cima do herói. */
  const vespera = momento === 'vespera';
  // Dois consertos iguais (duas provas) dizem no nome acessível de que prova é cada um (16.ª crítica, P3).
  const botaoConserto = (f, todos) => (
    <button key={f.itemId} type="button" className="v2-act is-acc" data-testid="home-v2-plan-fix" data-fix-item={f.itemId} disabled={!!consertando} onClick={() => consertar(f)}
      aria-label={f.raceLabel && consertando !== f.itemId && todos.filter((g) => g.label === f.label).length > 1 ? `${f.label}: ${f.raceLabel}` : undefined}>
      {consertando === f.itemId ? 'A mudar o plano…' : f.label}
    </button>
  );
  const avisoPlano = (a, depois) => (
    <div key={a.id} className={`v2-panel v2-conflict${depois ? ' is-after' : ''}`} role="alert" data-testid={TOPO_TESTID[a.id] || 'home-v2-plan-conflict'}>
      <b className="v2-conflict-t"><i className="v2-dot" style={{ background: 'var(--warn)' }} aria-hidden="true" />{a.title}</b>
      {a.lines?.length > 1 ? (
        /* Um motivo por linha, cada um com o seu conserto (14.ª crítica, P2). */
        <ul className="v2-conflict-lines" data-testid="home-v2-plan-lines">
          {a.lines.map((l, i) => (
            <li key={`${l.key}-${i}`}>
              <span className="v2-conflict-m">{l.text}</span>
              {l.fix && l.fix.itemId !== consertoDeHoje?.itemId && botaoConserto(l.fix, a.lines.map((x) => x.fix).filter(Boolean))}
            </li>
          ))}
        </ul>
      ) : (
        <>
          <span className="v2-conflict-m">{a.lines?.[0]?.text || a.message}</span>
          {(a.fixes || []).filter((f) => f.itemId !== consertoDeHoje?.itemId).map((f) => botaoConserto(f, a.fixes))}
        </>
      )}
      {a.onTalk && !(a.fixes?.length && a.fixesAll) && <button type="button" className={`v2-act${a.fixes?.length ? '' : ' is-acc'}`} onClick={a.onTalk}>Falar com a Carol</button>}
    </div>
  );
  const avisosNoTopo = avisosDoTopo.map((a) => avisoPlano(a, vespera));
  // As provas que já passaram e faltam registar: uma linha secundária cada, com a ação dela.
  /* Com outro dia escolhido na faixa, a prova dele tem o «Registar» no painel do dia: a linha não o
     repete (18.ª crítica, P2). */
  const provaDoDiaEscolhido = foraDeHoje ? raceOfDay(raceEvents, diaEscolhido) : null;
  const linhasPorRegistar = porRegistar.filter((p) => p.id !== race?.id && !(hojeLevaRegistar && p.id === estadoHoje.race.id) && p.id !== provaDoDiaEscolhido?.id).map((p) => (
    <div key={p.id} className="v2-panel v2-pending" data-testid="home-v2-pending-race">
      <span><i className="v2-dot" style={{ background: 'var(--text-3)' }} aria-hidden="true" />Falta registar: {p.name}</span>
      <RegisterButton onClick={() => onRegisterRace(p.id)} aria-label={`Registar a prova: ${p.name}`} />
    </div>
  ));

  return (
    <div className="v2-screen v2-enter pb-2" data-testid="home-v2">
      {/* Um h1 por ecrã (2.ª crítica): o Início não tem título à vista, o herói é o número; para o
          leitor de ecrã, o nome do ecrã. A marca do cabeçalho já não é h1 no v2. */}
      <h1 className="sr-only">Início</h1>
      {!vespera && avisosNoTopo}
      {segurancaEmCima && painelGrave}
      {race ? (
        /* O herói de uma prova é tocável e abre o hub (6.ª crítica, P1: «Abrir a prova» estava no
           último bloco, a 1483 de 1702 px na véspera). */
        <section data-testid="home-v2-hero" aria-label={`Próxima prova: ${race.name}`}>
          <button
            type="button"
            className="v2-hero v2-hero-btn"
            data-testid="home-v2-open-race"
            aria-label={`${hero.n}, ${hero.l}${hero.right ? `, ${hero.right.v} ${hero.right.l}` : ''}. Abrir a prova`}
            onClick={() => onOpenRace(race.id)}
          >
            <span className="min-w-0">
              <span className={`v2-hero-n v2-num${hero.race ? ' is-race' : ''}${hero.small ? ' is-small' : ''}`}>{hero.n}</span>
              <span className="v2-hero-l">{hero.l}</span>
              <span className="v2-hero-go" aria-hidden="true">Abrir a prova<ChevronRight size={16} /></span>
            </span>
            {hero.right && (
              <span className="v2-hero-r">
                <b className="v2-num">{hero.right.v}</b>
                <span>{hero.right.l}</span>
              </span>
            )}
          </button>
        </section>
      ) : !hero ? (
        provasPorChegar && !itensFalharam ? <ACarregar testId="home-v2-hero-loading" /> : null
      ) : (
        <section className="v2-hero" data-testid="home-v2-hero" aria-label="O treino de hoje">
          <div className="min-w-0">
            <div className={`v2-hero-n v2-num${hero.small ? ' is-small' : ''}`}>{hero.n}</div>
            <div className="v2-hero-l">{hero.l}</div>
          </div>
        </section>
      )}

      {/* Na véspera o conflito do plano vem logo a seguir ao herói (8.ª crítica, P2). */}
      {vespera && avisosNoTopo}
      {/* A ação do dia logo a seguir ao herói (6.ª crítica, P1), não no fundo do ecrã. */}
      {raceDayAction && (
        <button type="button" className="v2-btn is-race" onClick={raceDayAction.onClick} data-testid="home-v2-action">{raceDayAction.label}</button>
      )}
      {/* Sem hora de partida (20.ª crítica, P1 9): «Marcar a hora», ao lado de «Registar a prova». */}
      {raceDayAction && raceVoice?.secondary && (
        <button type="button" className="v2-btn is-quiet" onClick={() => runRaceAction(raceVoice.secondary, { onOpenRace })} data-testid="home-v2-action-secondary">{raceVoice.secondary.label}</button>
      )}
      {action && (
        <button type="button" className={`v2-btn ${action.cls}`} onClick={action.onClick} disabled={action.fix && !!consertando} data-testid="home-v2-action" data-fix-item={action.fixItem}>{action.label}</button>
      )}
      {/* Sem ação do dia, o check-in sobe para logo a seguir ao herói (7.ª crítica, P2): é ele a ação. */}
      {checkinEmCima && <div className="v2-embed" data-testid="home-v2-checkin"><CheckinCard /></div>}

      {!vespera && !diaDaProva && linhasPorRegistar}

      {/* O que o cartão da prova de sempre diz além da próxima prova: a prova concluída do dia a
          seguir e a jornada do Troféu (RaceCard only="extras", a mesma lógica e o mesmo
          interruptor da Taça). */}
      {!diaDaProva && (
        <div className="v2-embed v2-race-extras" data-testid="home-v2-race-extras">
          <RaceCard only="extras" raceEvents={raceEvents} runs={runs} profile={profile} onOpenRace={onOpenRace} onCreateRace={onCreateRace} onRegisterRace={onRegisterRace} onOpenAllRaces={onOpenAllRaces} />
        </div>
      )}

      {/* O marco da contagem (100, 50, 30, 14, 7, 3 dias), como no cartão da prova de sempre. */}
      {race && raceModel.model && raceDateISO !== today && (
        <div className="v2-embed v2-milestone">
          <RaceMilestoneLine key={`${race.id}-${raceModel.model.days}`} raceId={race.id} days={raceModel.model.days} prioridade={race.race_priority} flags={raceModel.flags} comPlano={raceModel.comPlano} comCorridas={raceModel.comCorridas} />
        </div>
      )}

      {!segurancaEmCima && painelGrave}

      {carol && !avisoGrave && (
        <div className="v2-say v2-say-home" data-testid="home-v2-carol">
          <i aria-hidden="true" />
          <div className="min-w-0">
            <p id="home-v2-carol-text" style={carolAberta ? undefined : { display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
              <span className="v2-who">Carol.</span> <MessageText m={{ ...doMomento[0], text: carol }} />
            </p>
            {!(diaDaProva && raceDayAction) && <CarolMessageActions m={semAbrirRepetido(doMomento[0])} onOpenRace={onOpenRace} />}
            {carolAberta && doMomento.slice(1).map((m) => (
              <div key={m.key} data-testid="home-v2-carol-more">
                <p className="v2-say-more">
                  <span className="v2-say-label" style={m.color === 'var(--warn)' ? { color: 'var(--warn)' } : undefined}>{m.label}.</span>{' '}
                  <MessageText m={{ ...m, text: semTravessao(String(m.text)) }} />
                </p>
                <CarolMessageActions m={semAbrirRepetido(m)} onOpenRace={onOpenRace} />
              </div>
            ))}
            {quota && <p role="status" className="v2-say-more" data-testid="carol-quota-notice">{quota}</p>}
            <CarolDeletionLine className="v2-say-more" testId="home-v2-deletion-line" />
            <div className="v2-say-actions">
              {carolLonga && (
                <button type="button" className="v2-link v2-link-inline" aria-expanded={carolAberta} aria-controls="home-v2-carol-text" data-testid="home-v2-carol-more-toggle" onClick={() => setCarolAberta((a) => !a)}>
                  {carolAberta ? 'Ler menos' : 'Ler mais'}
                </button>
              )}
              {/* Sem «Falar com a Carol» aqui (pedido do Rui, 2026-11-25): o chat está no menu. */}
            </div>
          </div>
        </div>
      )}

      {/* No dia da prova, o que não é segurança vem depois da prova (9.ª crítica, P2). */}
      {avisosDaProvaEmBaixo.map((a) => avisoPlano(a, true))}
      {diaDaProva && linhasPorRegistar}

      {/* No dia da prova sai só a pergunta; o check-in já feito fica, com a resposta dela. */}
      {diaDaProva && checkinFeito && <div className="v2-embed" data-testid="home-v2-checkin"><CheckinCard /></div>}

      {!diaDaProva && (
      <>
      {mostrarPropostas && (
        <button type="button" className="v2-panel v2-alert" data-testid="home-v2-proposals" onClick={() => setActiveTab?.('coach')}>
          <i className="v2-dot" style={{ background: 'var(--coach)' }} aria-hidden="true" />
          <span>{pendingProposalsText(propostas)}</span>
        </button>
      )}

      {/* A faixa por cima do dia escolhido (menores da 9.ª crítica): o dia muda de altura, e com ela por
          baixo os botões fugiam do dedo ao tocar num dia. O que está por cima não depende do dia. */}
      <WeekStrip
        weeks={semanasFaixa}
        today={today}
        selected={diaEscolhido}
        onSelect={(iso) => setDiaEscolhido(iso)}
        statusOf={statusOf}
        title={weekTitle(semanaOffset, segundaVista)}
        onPrev={() => mudarSemana(-1)}
        onNext={() => mudarSemana(1)}
      />

      {!hojeSemNada && (
      <div className="v2-label-row">
        <h2 className="v2-label" data-testid="home-v2-day-title">{dayTitle(diaEscolhido, today)}</h2>
        {foraDeHoje && (
          <button type="button" className="v2-act" data-testid="home-v2-back-today" onClick={voltarHoje}>Voltar a hoje</button>
        )}
      </div>
      )}
      {foraDeHoje ? (
        <OtherDay
          iso={diaEscolhido}
          today={today}
          items={itensEscolhido}
          race={raceOfDay(raceEvents, diaEscolhido)}
          records={registosDoDia(diaEscolhido)}
          onOpenCalendar={abrirNoCalendario}
          status={statusOf(diaEscolhido, itensEscolhido)}
          onRegisterRace={onRegisterRace}
          onRegisterItem={onCompleteItem}
          semEstado={treinosIncertos}
          itensIncertos={itensIncertos}
          provasIncertas={provasIncertas}
        />
      ) : (
      <>
      {semanaFeita && <div className="v2-embed" style={{ marginTop: 0, marginBottom: 8 }}><WeekDoneRibbon done={semanaFeita} /></div>}
      {itensFalharam && semTreinoHoje ? null
        : !planosBaseLidos || (semPlano && !planoLido) || (esperaProvas && provasPorChegar) ? (
        <ACarregar testId="home-v2-today-loading" />
      ) : esperaProvas ? null : semPlano ? (
        <div className="v2-panel v2-today" data-testid="home-v2-today">
          <b className="v2-today-t">{semPlano.title}</b>
          <span className="v2-today-s">{semPlano.body}</span>
          <button type="button" className={`v2-btn ${semPlano.raceId ? 'is-race' : 'is-quiet'}`} data-testid="home-v2-no-plan-cta" onClick={semPlanoAcao}>{semPlano.cta}</button>
        </div>
      ) : (
        <TodayBlock items={hoje} open={abertosHoje} raceName={raceName} onStart={onCompleteItem} heroItemId={action?.itemId || null} doneMoment={doneMoment} racePassed={raceDoneToday(raceOfDay(raceEvents, today), runs, new Date(agoraMin * 60000))} raceInAgenda={!!estadoHoje.race} raceToRegister={hojeLevaRegistar ? estadoHoje.race : null} onRegisterRace={onRegisterRace} onMarkRace={marcarNasProvas} raceRegistered={provaRegistadaHoje} onOpenRace={onOpenRace} semEstado={treinosIncertos} />
      )}
      {/* A entrada para o ecrã «O plano» (o plano acordado inteiro, dia a dia). Era o onOpenPlano
          do cartão do dia no Início v1, que saiu (52262e45): sem ela o ecrã não tinha caminho.
          Só com plano aceite em curso; sem plano, o cartão de cima já diz o que fazer. */}
      {planosBaseLidos && (temPlano || temJanela) && (
        <button type="button" className="v2-row is-solo v2-home-plano" data-testid="home-v2-plano" onClick={() => useAppStore.getState().setOpenCreationMode('plano')}>
          <CalendarDays aria-hidden="true" />
          <span className="v2-row-m">
            <span className="v2-row-t">O plano</span>
            <span className="v2-row-s">{soRefeicoes ? 'Refeições sugeridas' : 'Os próximos treinos, um a um'}</span>
          </span>
          <ChevronRight aria-hidden="true" />
        </button>
      )}
      </>
      )}

      {/* Só com o «Hoje» à vista (12.ª crítica, P2): por baixo de outro dia lia-se como a nutrição dele.
          As refeições desse dia estão nos registos do detalhe. */}
      {!foraDeHoje && (
      <>
      <h2 className="v2-label">Nutrição de hoje</h2>
      {!nutricaoLida ? (
        <ACarregar testId="home-v2-nutrition-loading" />
      ) : kcal && prot && !(kcal.value > 0) && !(prot.value > 0) ? (
        <div className="v2-panel v2-empty" data-testid="home-v2-nutrition-empty">
          {/* Sem o perfil, o objetivo não se sabe (revisão de 3d4bf6bc): dizia o de omissão, 2 000 kcal. */}
          <span>{perfilFalhou ? 'Ainda sem refeições hoje.' : `Ainda sem refeições hoje. O objetivo são ${nf0.format(kcal.target)} kcal e ${nf0.format(prot.target)} g de proteína.`}</span>
          {onRegisterMeal && <button type="button" className="v2-act is-acc" onClick={onRegisterMeal}>Registar uma refeição</button>}
        </div>
      ) : (
      <>
      <div className="v2-grid" data-testid="home-v2-grid" style={{ marginTop: 0 }}>
        {kcal && (perfilFalhou
          ? <Cell testId="home-v2-kcal" onClick={onOpenMeals} label={onOpenMeals ? `${nf0.format(kcal.value)} kcal. Ver as refeições de hoje` : null} big={nf0.format(kcal.value)} small="kcal" dot="var(--nutrition)" pct={0} />
          : <Cell testId="home-v2-kcal" onClick={onOpenMeals} label={onOpenMeals ? `${nf0.format(kcal.value)} de ${nf0.format(kcal.target)} kcal. Ver as refeições de hoje` : null} big={nf0.format(kcal.value)} small={`de ${nf0.format(kcal.target)} kcal`} dot="var(--nutrition)" pct={kcal.target ? (kcal.value / kcal.target) * 100 : 0} />)}
        {prot && (perfilFalhou
          ? <Cell testId="home-v2-proteina" onClick={onOpenMeals} label={onOpenMeals ? `${nf0.format(prot.value)} g de proteína. Ver as refeições de hoje` : null} big={`${nf0.format(prot.value)} g`} small="de proteína" dot="var(--nutrition)" pct={0} />
          : <Cell testId="home-v2-proteina" onClick={onOpenMeals} label={onOpenMeals ? `${nf0.format(prot.value)} de ${nf0.format(prot.target)} g de proteína. Ver as refeições de hoje` : null} big={`${nf0.format(prot.value)} g`} small={`de ${nf0.format(prot.target)} g de proteína`} dot="var(--nutrition)" pct={prot.target ? (prot.value / prot.target) * 100 : 0} />)}
      </div>
      <button type="button" className="v2-panel v2-meals" data-testid="home-v2-meals" onClick={onOpenMeals || undefined} disabled={!onOpenMeals}>
        {refeicoes.length ? (
          <ul>
            {refeicoes.map((m) => {
              const n = mealNutrients(m);
              return (
                <li key={m.id}>
                  <span>{MEAL_LABEL_BY_TIPO[m.meal_type] || m.meal_type || 'Refeição'}</span>
                  {n?.calories > 0 && <b className="v2-num">{nf0.format(Math.round(n.calories))} kcal</b>}
                </li>
              );
            })}
          </ul>
        ) : (
          <span className="v2-today-s">Ainda sem refeições hoje.</span>
        )}
        <span className="v2-meals-go">Ver as refeições de hoje</span>
      </button>
      </>
      )}
      {onOpenMealSuggestion && (
        <button type="button" className="v2-act" data-testid="home-v2-meal-suggestion" onClick={onOpenMealSuggestion}>
          Sugestão da Carol para hoje
        </button>
      )}
      </>
      )}

      {/* O que falta para começar (só enquanto falta alguma coisa: o próprio cartão decide). Depois
          do dia: o que interessa primeiro é o treino de hoje. */}
      {onGettingStarted && !vespera && <div className="v2-embed"><GettingStartedCard onAction={onGettingStarted} /></div>}

      {/* O check-in diário (como te sentes hoje): o mesmo cartão, com os tokens do v2. */}
      {!checkinEmCima && <div className="v2-embed" data-testid="home-v2-checkin"><CheckinCard /></div>}
      {vespera && linhasPorRegistar}
      {vespera && onGettingStarted && <div className="v2-embed"><GettingStartedCard onAction={onGettingStarted} /></div>}
      </>
      )}
    </div>
  );
}
