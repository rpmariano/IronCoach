import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useEscapeClose } from '../shared/Sheet';
import { rescueFocusSoon, useReturnFocusToOpener } from '../../utils/usefulFocus';
import RegisterButton from '../shared/RegisterButton';
import ACarregar, { useSlicesReady } from '../shared/ACarregar';
import { useAppStore, sliceRead } from '../../store';
import { supabase } from '../../lib/supabase';
import { useToast } from '../shared/ToastProvider';
import { showUndoToast } from '../shared/undoToast';
import { format, startOfMonth, endOfMonth, eachDayOfInterval, isSameDay, addMonths, subMonths } from 'date-fns';
import { pt } from 'date-fns/locale';
import { ChevronLeft, ChevronRight, Calendar as CalendarIcon, X } from 'lucide-react';
import { isWalk } from '@formulas/runKinds.ts';

import RaceCard from '../Run/RaceCard';

import RunRegistration from '../Run/RunRegistration';
import GymRegistration from '../Gym/GymRegistration';
import MealRegistration from '../Nutrition/MealRegistration';
import BodyRegistration from '../Body/BodyRegistration';
import CreatedRecordModal from '../shared/CreatedRecordModal';
import DayRecordList from '../shared/DayRecordList';
import CoachInsightsDock from '../BI/CoachInsightsDock';
import RaceRemoveDialog from '../Run/RaceRemoveDialog';
import { runsWithoutRaceRuns } from '../../utils/raceDay';
import { scrollToTop } from '../../utils/scrollToTop';
import { useDesignV2 } from '../../utils/designV2';
import { CalendarMonthV2 } from './CalendarV2Parts';
import { buildPlanDays } from '../Home/WeeklyPlanCard';
import { planItemTitle, isRacePlanItem, liveItems } from '../../utils/homeModels';
import { isMealOnlyItem } from '@formulas/mealSuggestions.ts';
import { openPlanItems, raceMoment } from '../../utils/raceDayPhase';
import { todayISO } from '../../lib/utils';
import { scrollBehavior } from '../../utils/scrollBehavior';
import {
  CALENDAR_ALL,
  CALENDAR_FILTER_ALL,
  CALENDAR_RECORD_TYPES,
  RACE_STATUS_FILTERS,
  normalizeCalendarFilter,
  filterCalendarRecords,
  isCalendarFilterActive,
  calendarFilterLabel,
  emptyDayMessage,
  listRacesByStatus,
  pageOf,
} from '../../utils/calendarFilter';

const isoDay = (d) => format(d, 'yyyy-MM-dd');
const fromIsoDay = (iso) => {
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
};

/* Um botão do filtro da agenda: a cor do tipo (a mesma dos tracinhos da
   grelha — o filtro é também a legenda) e o nome. Escolhido, pinta-se na
   tinta dessa cor; "Tudo" não tem cor de registo e fica no neutro. O nome
   escolhido fica em --text-1: na cor do tipo, por cima da tinta e dos dois
   vidros, "Nutrição" e "Corpo" ficavam em 4,3:1 (revisão pré-deploy). */
function FilterChip({ label, color, tone, active, onClick, testId }) {
  const activeStyle = tone
    ? { background: `var(--tint-${tone}-bg)`, borderColor: `var(--tint-${tone}-bd)`, color: 'var(--text-1)' }
    : { background: 'rgba(255,255,255,.08)', borderColor: 'var(--border-glass-strong)', color: 'var(--text-1)' };
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      data-testid={testId}
      className="min-h-[44px] min-w-0 px-1.5 rounded-[12px] border inline-flex items-center justify-center gap-1.5 text-[11.5px] font-bold transition-colors"
      style={active ? activeStyle : { background: 'transparent', borderColor: 'transparent', color: 'var(--text-3)' }}
    >
      {color && <span aria-hidden="true" className="w-3.5 h-1.5 rounded-[2px] shrink-0" style={{ background: color }} />}
      <span className="truncate">{label}</span>
    </button>
  );
}

/* `header`: o título do ecrã (App.jsx). Sai com o formulário aberto daqui, que tem o seu: havia dois h1. */
export default function Calendar({ header = null }) {
  const { coachPlans, coachPlanItems, runs, raceEvents, gymSessions, meals, bodyAssessments, setRaceEvents, setEditingRaceId, pendingCalendarDate, clearPendingCalendarDate, calendarView } = useAppStore();
  const { showToast } = useToast();
  // O Design v2 (utils/designV2.js): a grelha e a lista na forma do v2; a lógica é esta.
  const v2 = useDesignV2();
  // Até os registos e o plano chegarem, «A carregar…» em vez do dia vazio (21.ª crítica, n.º 1 e 12).
  const diaLido = useSlicesReady(['runs', 'gym', 'meals', 'body', 'races', 'plans', 'planItems']);
  /* Com os treinos por ler, falhados ou presos, não se sabe o que falta (revisão de 0e5e6a63): sem «Por registar»
     nem «Registar» num dia que pode estar feito (registava a dobrar), nem as marcas de por registar no mês. */
  const treinosLidos = useAppStore((s) => sliceRead(s, ['runs']));

  // Onde abrir. Gravar uma prova nova (RunAgenda) deixa aqui a data da
  // prova, para o Calendário abrir logo nesse dia/mês em vez do de hoje —
  // ver pendingCalendarDate no store; com ela o filtro volta a "Tudo", para
  // o registo acabado de gravar não ficar escondido por ele. Sem ela, o
  // sítio onde o Calendário estava antes de um ecrã de topo o tapar (o hub
  // de uma prova, um registo — calendarView no store). Senão, hoje e sem
  // filtro. Lido só na inicialização (lazy); pendingCalendarDate é
  // consumido uma única vez pelo useEffect abaixo, para não voltar a
  // aplicar-se numa visita normal e futura ao Calendário.
  const [initialView] = useState(() => {
    const pending = pendingCalendarDate ? fromIsoDay(pendingCalendarDate) : null;
    if (pending) return { month: pending, selected: pending, filter: CALENDAR_FILTER_ALL, racePage: 0 };
    const month = calendarView?.month ? fromIsoDay(calendarView.month) : null;
    const selected = calendarView?.selected ? fromIsoDay(calendarView.selected) : null;
    if (month && selected) {
      return { month, selected, filter: normalizeCalendarFilter(calendarView.filter), racePage: Number.isInteger(calendarView.racePage) ? calendarView.racePage : 0 };
    }
    const today = new Date();
    return { month: today, selected: today, filter: CALENDAR_FILTER_ALL, racePage: 0 };
  });
  const [currentDate, setCurrentDate] = useState(initialView.month);
  const [selectedDate, setSelectedDate] = useState(initialView.selected);
  // O filtro da agenda (pedido 2026-09-27) — ver utils/calendarFilter.js.
  const [filter, setFilter] = useState(initialView.filter);
  // A página da lista de provas (na "Prova", 5 de cada vez).
  const [racePage, setRacePage] = useState(initialView.racePage);

  // O registo acabado de guardar (19.ª crítica, P2): o Calendário abria no topo e o cartão ficava
  // fora do ecrã (y 980 em 844). Leva-se o scroll a ele e, sem diálogo aberto, o foco.
  const [savedKey, setSavedKey] = useState(null);
  useEffect(() => {
    if (pendingCalendarDate) {
      const d = fromIsoDay(pendingCalendarDate);
      if (d) {
        setCurrentDate(d);
        setSelectedDate(d);
        setFilter(CALENDAR_FILTER_ALL);
        setRacePage(0);
      }
      const novo = useAppStore.getState().newlyCreatedRecord;
      if (novo?.record?.id) setSavedKey(`${novo.type}-${novo.record.id}`);
      clearPendingCalendarDate();
    }
  }, [pendingCalendarDate, clearPendingCalendarDate]);
  // Com o aviso «Registo guardado» aberto, espera-se que feche (até ~1 min) para levar lá o foco.
  useEffect(() => {
    if (!savedKey) return undefined;
    let t;
    const tentar = (vezes) => {
      t = setTimeout(() => {
        const card = document.querySelector(`[data-record-key="${savedKey}"]`)?.firstElementChild;
        if (!card) { setSavedKey(null); return; }
        /* A folha da análise ao guardar não fecha sozinha: enquanto está aberta, espera-se por ela sem limite. */
        if (document.querySelector('[role="dialog"]')) { if (vezes > 0 || useAppStore.getState().newlyCreatedRecord) tentar(Math.max(vezes - 1, 0)); else setSavedKey(null); return; }
        setSavedKey(null);
        card.scrollIntoView?.({ block: 'center', behavior: 'instant' });
        if (document.activeElement?.matches?.('input, select, textarea')) return;
        if (!card.hasAttribute('tabindex')) card.setAttribute('tabindex', '-1');
        card.focus({ preventScroll: true });
      }, vezes === 200 ? 60 : 300);
    };
    tentar(200);
    return () => clearTimeout(t);
  }, [savedKey]);

  // Desmontado por baixo de um ecrã de topo (o separador continua a ser o
  // Calendário): guarda onde estava, para o "voltar" o repor tal e qual.
  // Mudar de separador já apagou o calendarView (setActiveTab) e aqui não
  // se volta a escrever — a próxima visita começa em hoje. Sem sessão
  // (saiu-se da conta com o Calendário aberto) também não: quem entrar a
  // seguir neste telemóvel não herda o sítio de quem saiu.
  const viewRef = useRef(null);
  viewRef.current = { month: isoDay(currentDate), selected: isoDay(selectedDate), filter, racePage };
  useEffect(() => () => {
    const s = useAppStore.getState();
    if (s.activeTab === 'calendario' && s.session) s.setCalendarView?.(viewRef.current);
  }, []);

  // Tocar no tipo que já está escolhido volta a "Tudo": o botão aceso é
  // também a saída do filtro. O estado das provas só existe dentro de
  // "Prova" (normalizeCalendarFilter).
  // Mudar de filtro volta sempre à primeira página da lista de provas.
  const chooseType = (type) => {
    setRacePage(0);
    setFilter((prev) => (
      type === CALENDAR_ALL || prev.type === type
        ? CALENDAR_FILTER_ALL
        : normalizeCalendarFilter({ type, raceStatus: prev.raceStatus })
    ));
  };
  const chooseRaceStatus = (raceStatus) => {
    setRacePage(0);
    setFilter(normalizeCalendarFilter({ type: 'prova', raceStatus }));
  };
  const clearFilter = () => {
    setRacePage(0);
    setFilter(CALENDAR_FILTER_ALL);
    // O botão de tirar o filtro sai com ele (19.ª crítica, P2): o foco vai para o «Tudo», agora escolhido.
    setTimeout(() => document.querySelector('[data-testid="calendar-filter-todos"]')?.focus(), 0);
  };
  const filterActive = isCalendarFilterActive(filter);
  const activeFilterLabel = calendarFilterLabel(filter);

  const [editingRunId, setEditingRunId] = useState(null);
  const [editingGymId, setEditingGymId] = useState(null);
  const [editingMealId, setEditingMealId] = useState(null);
  const [editingBodyId, setEditingBodyId] = useState(null);

  const isEditingAny = !!(editingRunId || editingGymId || editingMealId || editingBodyId);
  /* O formulário aberto daqui tapa o Calendário sem ser um ecrã do histórico: o «voltar» do telemóvel
     fecha-o (com o aviso do que está por gravar), em vez de sair para o separador anterior. */
  useEscapeClose(() => {
    const guard = useAppStore.getState().navGuard;
    if (guard && !guard(null)) return;
    setEditingRunId(null); setEditingGymId(null); setEditingMealId(null); setEditingBodyId(null);
    rescueFocusSoon();
  }, isEditingAny, { escape: false });
  const prevEditingRef = useRef(isEditingAny);
  useEffect(() => {
    if (prevEditingRef.current !== isEditingAny) {
      prevEditingRef.current = isEditingAny;
      scrollToTop();
    }
  }, [isEditingAny]);
  // Prova cuja eliminação está por confirmar. Era um window.confirm — o
  // popup do sistema não fala a língua da app, não diz o que se perde e
  // não respeita os 44px de toque (auditoria a11y). Passa pelo Dialog
  // partilhado, como a confirmação de dispensar um assunto da Carol.
  const [raceToDelete, setRaceToDelete] = useState(null);

  /* Ao mudar de mês, a lista do dia acompanha (19.ª crítica): ficava no dia do mês anterior, fora da grelha.
     No mês de hoje vai a hoje; nos outros, ao dia 1. */
  const mudarMes = (mes) => {
    setCurrentDate(mes);
    const hoje = new Date();
    setSelectedDate(format(mes, 'yyyy-MM') === format(hoje, 'yyyy-MM') ? hoje : startOfMonth(mes));
  };

  const daysInMonth = useMemo(() => {
    return eachDayOfInterval({
      start: startOfMonth(currentDate),
      end: endOfMonth(currentDate)
    });
  }, [currentDate]);

  /* Na "Prova" (pedido 2026-09-27) a agenda deixa de mostrar o dia
     escolhido e lista todas as provas do estado escolhido — por realizar ou
     concluídas —, 5 de cada vez. A grelha continua a acender os dias delas. */
  const isRaceList = filter.type === 'prova';
  const raceList = useMemo(
    () => (isRaceList ? listRacesByStatus(raceEvents, filter.raceStatus) : []),
    [isRaceList, raceEvents, filter.raceStatus],
  );
  const racePageInfo = pageOf(raceList, racePage);
  // A lista encolheu (uma prova apagada ou concluída) e a página guardada
  // ficou para lá do fim: o estado acompanha a página que se vê, para não
  // ficar guardado no calendarView um número que já não existe.
  useEffect(() => {
    if (isRaceList && racePageInfo.page !== racePage) setRacePage(racePageInfo.page);
  }, [isRaceList, racePageInfo.page, racePage]);
  const raceListRef = useRef(null);
  const raceListTitleRef = useRef(null);
  const goToRacePage = (next) => {
    setRacePage(next);
    // A página nova começa no topo da lista, não onde estava o botão. O
    // foco vai para o título: na última página o "Seguintes" desativa-se, e
    // com o foco nele o teclado e o leitor de ecrã ficavam sem sítio.
    raceListRef.current?.scrollIntoView?.({ block: 'start', behavior: scrollBehavior() });
    raceListTitleRef.current?.focus?.({ preventScroll: true });
  };
  // "3 provas por realizar", "1 prova concluída": o título diz o que a lista
  // é — tocar num dia da grelha não a muda.
  const raceListTitle = (() => {
    const n = racePageInfo.total;
    const provas = n === 1 ? 'prova' : 'provas';
    if (filter.raceStatus === 'concluida') return `${n} ${provas} ${n === 1 ? 'concluída' : 'concluídas'}`;
    /* As que já passaram sem resultado não estão «por realizar» (18.ª crítica, P2): estão por registar. */
    /* Pelo momento da prova (raceMoment), como nas Provas e no hub (19.ª crítica): a de hoje depois da meta
       prevista também está por registar. */
    const hoje = todayISO();
    const passadas = raceList.filter((r) => !['futura', 'antes', 'aCorrer'].includes(raceMoment(r, { runs, today: hoje }))).length;
    if (!passadas) return `${n} ${provas} por realizar`;
    const porVir = n - passadas;
    if (!porVir) return `${n} ${provas} por registar`;
    return `${porVir} ${porVir === 1 ? 'prova' : 'provas'} por realizar e ${passadas} por registar`;
  })();

  // A grelha e a lista do dia leem os mesmos registos já filtrados: um dia
  // só se acende com o que o filtro deixa ver.
  /* Os treinos do plano aceite, por dia do mês que se vê (8.ª crítica, P2): só para marcar os que
     passaram sem registo, com o mesmo estado da faixa do Início (dayStatus). */
  const hojeISO = todayISO();
  const planByDay = useMemo(() => {
    const aceites = (coachPlans || []).filter((p) => p?.status === 'aceite');
    if (!aceites.length || !daysInMonth.length) return null;
    const ids = new Set(aceites.map((p) => p.id));
    const items = (coachPlanItems || []).filter((i) => ids.has(i?.plan_id));
    return new Map(buildPlanDays(items, isoDay(daysInMonth[0]), daysInMonth.length, { plans: aceites, today: hojeISO }).map((d) => [d.dateISO, d.items]));
  }, [coachPlans, coachPlanItems, daysInMonth, hojeISO]);

  const { runsByDay, racesByDay, gymByDay, mealsByDay, bodyByDay } = useMemo(() => {
    const visible = filterCalendarRecords({ runs, raceEvents, gymSessions, meals, bodyAssessments }, filter);
    const groupBy = (rows) => {
      const map = new Map();
      for (const row of rows || []) {
        if (!map.has(row.date)) map.set(row.date, []);
        map.get(row.date).push(row);
      }
      return map;
    };
    return {
      runsByDay: groupBy(visible.runs),
      racesByDay: groupBy(visible.raceEvents),
      gymByDay: groupBy(visible.gymSessions),
      mealsByDay: groupBy(visible.meals),
      bodyByDay: groupBy(visible.bodyAssessments),
    };
  }, [runs, raceEvents, gymSessions, meals, bodyAssessments, filter]);

  // raceEvents toggle status and delete are handled inside RaceCard via optimistic updates, 
  // but to keep it simple, we can pass them down.
  const handleToggleRaceStatus = async (ev) => {
    const newStatus = ev.status === 'concluida' ? 'agendada' : 'concluida';
    // Sobre a lista do momento (o «Anular» corre segundos depois deste render).
    const gravar = async (status) => {
      const pintar = (s) => setRaceEvents((useAppStore.getState().raceEvents || []).map(e => e.id === ev.id ? { ...e, status: s } : e));
      const antes = (useAppStore.getState().raceEvents || []).find(e => e.id === ev.id)?.status ?? ev.status;
      pintar(status);
      const { error } = await supabase.from('race_events').update({ status }).eq('id', ev.id);
      if (!error) return true;
      console.error(error);
      pintar(antes);
      return false;
    };
    if (await gravar(newStatus)) {
      showUndoToast(showToast, newStatus === 'concluida' ? 'Prova marcada como concluída.' : 'A prova voltou a agendada.', () => gravar(ev.status || 'agendada'), { haptic: 'success' });
    } else showToast('Não consegui mudar o estado da prova. Tenta outra vez.', 'error');
  };

  /* Registar a prova abre o registo de corrida em MODO PROVA, pelo store
     (specs/prova-concluida.md §3) — ecrã de topo no separador Corrida, como
     as outras duas entradas. Antes disto era um planItemPrefill montado à
     mão que abria o formulário aqui dentro, sem ligação nenhuma à prova: a
     corrida ficava órfã e o hub só a encontrava por coincidência de data. */
  const handleRegisterRace = (ev) => useAppStore.getState().openRaceRun(ev.id);

  // As provas canceladas: uma prova do plano num desses dias não fica por registar (dayStatus).
  // Antes dos returns de baixo: um hook depois deles rebentava ao abrir «Editar» (menos hooks).
  const canceladas = useMemo(() => (raceEvents || []).filter((r) => r?.status === 'cancelada'), [raceEvents]);
  // Fechada a edição, o foco volta ao «Editar» que a abriu (15.ª crítica, P3), e não ao título.
  useReturnFocusToOpener(isEditingAny);

  if (editingRunId) return <RunRegistration onClose={() => setEditingRunId(null)} runIdToEdit={editingRunId} />;
  if (editingGymId) return <GymRegistration onClose={() => setEditingGymId(null)} sessionIdToEdit={editingGymId} />;
  if (editingMealId) return <MealRegistration onClose={() => setEditingMealId(null)} mealIdToEdit={editingMealId} />;
  if (editingBodyId) return <BodyRegistration onClose={() => setEditingBodyId(null)} assessmentIdToEdit={editingBodyId} />;

  const firstWeekday = (startOfMonth(currentDate).getDay() + 6) % 7;
  const selectedDayStr = format(selectedDate, 'yyyy-MM-dd');
  /* Tocar num dia leva a lista dele à vista (20.ª crítica, bloco C): a 390×844 o detalhe começava por baixo
     dos filtros e da legenda, tapado pela faixa da Carol. Só quando o título do dia está na metade de baixo
     do ecrã: com ele à vista, a grelha não salta. */
  const escolherDia = (d) => {
    setSelectedDate(d);
    setTimeout(() => {
      const el = raceListRef.current;
      if (!el || typeof window === 'undefined') return;
      if (el.getBoundingClientRect().top <= window.innerHeight * 0.55) return;
      const reduzido = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
      el.scrollIntoView?.({ block: 'start', behavior: reduzido ? 'auto' : 'smooth' });
    }, 0);
  };

  const selectedRaces = racesByDay.get(selectedDayStr) || [];
  // Bug #117: a corrida que registou uma prova deste dia vai no cartão da prova, não à parte.
  const selectedRuns = runsWithoutRaceRuns(runsByDay.get(selectedDayStr) || [], selectedRaces);
  const selectedGym = gymByDay.get(selectedDayStr) || [];
  const selectedMeals = mealsByDay.get(selectedDayStr) || [];
  const selectedBody = bodyByDay.get(selectedDayStr) || [];

  const hasRecords = selectedRuns.length > 0 || selectedRaces.length > 0 || selectedGym.length > 0 || selectedMeals.length > 0 || selectedBody.length > 0;

  /* O que o plano diz deste dia (9.ª crítica, P2: um dia com treino marcado dizia «Sem registos neste
     dia»): os treinos sem registo, com o estado e o «Registar», e o que se fez noutro dia. O que já
     tem registo é o cartão dele, por baixo. O mesmo estado da faixa do Início e d'O plano. */
  const planoDoDia = (() => {
    const items = v2 ? planByDay?.get(selectedDayStr) : null;
    if (!items) return [];
    const provaNaAgenda = (raceEvents || []).some((r) => r?.date?.slice(0, 10) === selectedDayStr);
    const abertos = openPlanItems(selectedDayStr, { items, runs, gym: gymSessions });
    const temRegisto = (kind) => (kind === 'corrida' ? runs : gymSessions || [])?.some((r) => r?.date === selectedDayStr);
    const passou = selectedDayStr < hojeISO;
    if (!treinosLidos) {
      return liveItems(items).filter((i) => i.status !== 'cancelado' && i.kind !== 'descanso').map((item) => {
        const prova = isRacePlanItem(item) || !!item.isRace;
        if (filter.type !== CALENDAR_ALL && filter.type !== (prova ? 'prova' : item.kind)) return null;
        if (prova && provaNaAgenda) return null;
        return { item, estado: null };
      }).filter(Boolean);
    }
    return liveItems(items).filter((i) => i.status !== 'cancelado').map((item) => {
      const prova = isRacePlanItem(item) || !!item.isRace;
      if (filter.type !== CALENDAR_ALL && filter.type !== (prova ? 'prova' : item.kind)) return null;
      if (prova && provaNaAgenda) return null;
      if (item.kind === 'descanso') return isMealOnlyItem(item) || hasRecords || passou ? null : { item, estado: null };
      /* Um treino do plano no dia da prova (18.ª crítica, P2: a rodagem de 18 km não se assinalava). */
      const naProva = provaNaAgenda && !prova;
      if (abertos.includes(item) || (prova && item.status === 'pendente')) return { item, estado: passou ? 'Por registar' : 'Por fazer', registar: !prova && selectedDayStr <= hojeISO, naProva };
      return temRegisto(item.kind) ? null : { item, estado: 'Feito' };
    }).filter(Boolean);
  })();

  return (
    <>
    {header}
    <div className="space-y-4 tab-enter-fade pb-8" data-testid="calendar-screen">
      
      {v2 && (
        <CalendarMonthV2
          currentDate={currentDate}
          onPrev={() => mudarMes(subMonths(currentDate, 1))}
          onNext={() => mudarMes(addMonths(currentDate, 1))}
          onToday={() => { const hoje = new Date(); setCurrentDate(hoje); setSelectedDate(hoje); }}
          daysInMonth={daysInMonth}
          firstWeekday={firstWeekday}
          selectedDate={selectedDate}
          onSelect={escolherDia}
          racesByDay={racesByDay}
          runsByDay={runsByDay}
          allRuns={runs}
          allGym={gymSessions}
          planByDay={treinosLidos ? planByDay : null}
          canceladas={canceladas}
          gymByDay={gymByDay}
          mealsByDay={mealsByDay}
          bodyByDay={bodyByDay}
          filter={filter}
          onChooseType={chooseType}
          onChooseRaceStatus={chooseRaceStatus}
        />
      )}

      {/* Calendar Card styled with Homepage aesthetic (Glassmorphism Light) */}
      {!v2 && (
      <div className="rounded-[28px] p-5 bg-[var(--surface-dim)] backdrop-blur-[20px] border border-[var(--border-glass)] shadow-[0_12px_32px_rgba(0,0,0,0.3)]">
        <div className="flex items-center justify-between mb-5">
          <button type="button" aria-label="Mês anterior" onClick={() => setCurrentDate(subMonths(currentDate, 1))} className="v2-act is-icon">
            <ChevronLeft size={20} aria-hidden="true" />
          </button>
          <span className="text-[15px] font-bold text-[var(--text-1)] tracking-tight">{format(currentDate, 'MMMM yyyy', { locale: pt })}</span>
          <button type="button" aria-label="Mês seguinte" onClick={() => setCurrentDate(addMonths(currentDate, 1))} className="v2-act is-icon">
            <ChevronRight size={20} aria-hidden="true" />
          </button>
        </div>

        {/* -mx-4: as sete células a 44px (piso de toque) precisam de
            7x44 + 6x4 = 332px e o interior do cartão só dá 301 — a grelha
            sai 16px para cada lado do padding do cartão, que lhe passa a
            dar 333. O cabeçalho dos dias sai com ela, senão desalinhava. */}
        <div className="grid grid-cols-7 gap-y-3 gap-x-1 text-center mb-4 -mx-4">
          {['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'].map((d, i) => (
            <span className="text-[11px] font-extrabold text-[var(--text-2)] uppercase tracking-wide" key={i}>{d}</span>
          ))}
        </div>

        <div className="grid grid-cols-7 gap-y-3 gap-x-1 text-center -mx-4">
          {Array.from({ length: firstWeekday }).map((_, i) => (
            <div key={`empty-${i}`} className="flex justify-center items-center"></div>
          ))}

          {daysInMonth.map(date => {
            const dayNum = date.getDate();
            const dayStr = format(date, 'yyyy-MM-dd');
            const isSelected = isSameDay(date, selectedDate);
            
            const dayRaces = racesByDay.get(dayStr) || [];
            // Bug #117: a prova é uma marca só — a corrida que a registou não acende outra.
            const dayRuns = runsWithoutRaceRuns(runsByDay.get(dayStr) || [], dayRaces);
            const dayGym = gymByDay.get(dayStr) || [];
            const dayMeals = mealsByDay.get(dayStr) || [];
            const dayBody = bodyByDay.get(dayStr) || [];

            return (
              <div className="flex justify-center items-center" key={dayStr}>
                <button
                  type="button"
                  data-testid={`calendar-day-${dayStr}`}
                  onClick={() => setSelectedDate(date)}
                  className={`w-[44px] h-[46px] rounded-xl flex flex-col items-center justify-between py-1.5 border-[1.5px] transition cursor-pointer outline-none ${
                    isSelected 
                      ? 'bg-[var(--surface-faint)] border-[var(--green)] text-[var(--text-1)] shadow-[0_4px_15px_rgba(0,0,0,0.08)] scale-[1.05] font-black' 
                      : dayRaces.length > 0
                        ? 'bg-[linear-gradient(135deg,var(--race-from),var(--race-to))] border-transparent text-white shadow-[0_2px_8px_var(--race-glow)] hover:opacity-90'
                        : 'bg-[var(--surface-faint)] border-transparent shadow-[0_2px_8px_rgba(0,0,0,0.04)] text-[var(--text-2)] hover:bg-[var(--surface-soft)]'
                  }`}
                >
                  <span className="text-xs font-bold leading-none mt-[1px]">{dayNum}</span>
                  <div className="flex gap-[3px] justify-center w-full px-1.5 h-1">
                    {dayRaces.length > 0 && <span className="flex-1 rounded-[2px]" style={{ backgroundColor: isSelected ? 'var(--mod-prova)' : 'rgba(255,255,255,0.7)' }} />}
                    {/* Só caminhadas nesse dia: a mesma cor, mais apagada (2026-10-05) —
                        a caminhada é do módulo da corrida mas não é corrida. */}
                    {dayRuns.length > 0 && (dayRuns.every(isWalk)
                      ? <span data-testid={`calendar-walk-${dayStr}`} className="flex-1 rounded-[2px] bg-[var(--mod-corrida)] opacity-50" />
                      : <span className="flex-1 rounded-[2px] bg-[var(--mod-corrida)]" />)}
                    {dayGym.length > 0 && <span className="flex-1 rounded-[2px] bg-[var(--mod-ginasio)]" />}
                    {dayMeals.length > 0 && <span className="flex-1 rounded-[2px] bg-[var(--mod-nutricao)]" />}
                    {dayBody.length > 0 && <span className="flex-1 rounded-[2px] bg-[var(--mod-corpo)]" />}
                    
                    {!dayRaces.length && !dayRuns.length && !dayGym.length && !dayMeals.length && !dayBody.length && isSelected && (
                       <span className="flex-[0_0_14px] mx-auto rounded-[2px] bg-[var(--text-3)] opacity-50" />
                    )}
                  </div>
                </button>
              </div>
            );
          })}
        </div>

        {/* Legenda e filtro num só (pedido 2026-09-27): cada tipo é a
            legenda da sua cor na grelha e, ao toque, o filtro da agenda por
            ele. Na "Prova" abre-se uma segunda linha com o estado — por
            realizar ou concluídas. */}
        <div
          role="group"
          aria-label="Filtrar a agenda"
          data-testid="calendar-filter"
          className="mt-6 p-1.5 bg-[var(--surface-glass)] rounded-[16px] border border-[var(--border-glass)]"
        >
          <div className="grid grid-cols-3 gap-1">
            <FilterChip label="Tudo" active={filter.type === CALENDAR_ALL} onClick={() => chooseType(CALENDAR_ALL)} testId="calendar-filter-todos" />
            {CALENDAR_RECORD_TYPES.map((t) => (
              <FilterChip
                key={t.key}
                label={t.label}
                color={t.color}
                tone={t.tone}
                active={filter.type === t.key}
                onClick={() => chooseType(t.key)}
                testId={`calendar-filter-${t.key}`}
              />
            ))}
          </div>
          {filter.type === 'prova' && (
            <div role="group" aria-label="Estado das provas" className="grid grid-cols-2 gap-1 mt-1 pt-1 border-t border-[var(--border-glass)] fade-in">
              {RACE_STATUS_FILTERS.map((s) => (
                <FilterChip
                  key={s.key}
                  label={s.label}
                  tone="race"
                  active={filter.raceStatus === s.key}
                  onClick={() => chooseRaceStatus(s.key)}
                  testId={`calendar-filter-prova-${s.key}`}
                />
              ))}
            </div>
          )}
        </div>
      </div>
      )}

      {/* Selected Date Details */}
      {/* gap, e não space-y (bloco C da 20.ª): a margin: 0 das listas v2 anulava o space-y, e o plano, o registo e
          «Registar neste dia» ficavam colados (0 px). */}
      <div className="flex flex-col gap-3" data-testid="calendar-day-list">
        {/* Com um filtro ligado, o nome dele fica ao lado do dia — a lista
            está lá em baixo, longe dos botões do filtro, e um dia "vazio"
            tem de dizer porquê. Tocar tira o filtro. */}
        <div ref={raceListRef} className="flex items-center justify-between gap-2 px-1 pt-2" style={{ scrollMarginTop: 'calc(var(--header-h) + 8px)' }}>
          <h3
            ref={raceListTitleRef}
            tabIndex={isRaceList ? -1 : undefined}
            className={v2 ? 'v2-cal-list-title outline-none' : 'text-[11px] font-semibold text-[var(--text-3)] uppercase tracking-wide outline-none'}
            data-testid="calendar-list-title"
          >
            {isRaceList ? raceListTitle : format(selectedDate, v2 ? "d 'de' MMMM" : 'dd MMMM yyyy', { locale: pt })}
          </h3>
          {filterActive && (
            <button
              type="button"
              onClick={clearFilter}
              data-testid="calendar-filter-clear"
              aria-label={`Tirar o filtro: ${activeFilterLabel}`}
              className="v2-act" style={{ margin: '-8px 0' }}
            >
              {activeFilterLabel}
              {/* shrink-0 (bloco C da 20.ª, área 1, P3 7): com um nome de duas linhas o × ficava com 0 px. */}
              <X size={16} aria-hidden="true" className="shrink-0" />
            </button>
          )}
        </div>

        {!isRaceList && planoDoDia.length > 0 && (
          <ul className="v2-cal-plan" data-testid="calendar-plan" aria-label="No plano">
            {planoDoDia.map(({ item, estado, registar, naProva }) => (
              <li key={item.id} data-testid="calendar-plan-item">
                <i className="v2-dot" style={{ background: item.kind === 'ginasio' ? 'var(--gym)' : isRacePlanItem(item) ? 'var(--v2-week-race)' : item.kind === 'corrida' ? 'var(--run)' : 'var(--text-3)' }} aria-hidden="true" />
                <span className="v2-cal-plan-t"><b>{planItemTitle(item)}</b><small>{`No plano${estado ? `, ${estado.toLowerCase()}` : ''}`}</small>{naProva && <small className="v2-cal-plan-race" data-testid="calendar-plan-on-race-day">No dia da prova: o plano ainda o tem.</small>}</span>
                {registar && <RegisterButton onClick={() => useAppStore.getState().registerPlanItem(item)} what={planItemTitle(item)} />}
              </li>
            ))}
          </ul>
        )}
        {!diaLido && v2 && (isRaceList ? racePageInfo.total === 0 : !hasRecords && !planoDoDia.length) && (
          <ACarregar className="v2-cal-empty" testId="calendar-v2-loading" />
        )}
        {diaLido && (isRaceList ? racePageInfo.total === 0 : !hasRecords && !planoDoDia.length) && v2 && (
          <div className="v2-cal-empty" data-testid="calendar-v2-empty">
            <p>{emptyDayMessage(filter)}</p>
            {/* Um dia vazio que já chegou: a folha do «+», com este dia posto (10.ª crítica, P2). */}
            {!isRaceList && selectedDayStr <= hojeISO && (
              <RegisterButton data-testid="calendar-register-day" onClick={() => useAppStore.setState({ registerSheetDay: selectedDayStr })}>Registar neste dia</RegisterButton>
            )}
          </div>
        )}
        {(isRaceList ? racePageInfo.total === 0 : !hasRecords && !planoDoDia.length) && !v2 && (
          <div className="rounded-2xl p-6 bg-[var(--surface-dim)] border border-white/15 border-dashed flex flex-col items-center justify-center text-[var(--text-3)]">
            <CalendarIcon size={24} className="opacity-40 mb-2" />
            <p className="text-[11px]">{emptyDayMessage(filter)}</p>
          </div>
        )}

        {isRaceList && racePageInfo.items.map(race => (
          <RaceCard
            key={race.id}
            ev={race}
            onEdit={setEditingRaceId}
            onRegisterRace={handleRegisterRace}
            onViewRun={setEditingRunId}
            onToggleStatus={handleToggleRaceStatus}
            onDelete={() => setRaceToDelete(race)}
          />
        ))}

        {isRaceList && racePageInfo.pages > 1 && (
          <nav aria-label="Páginas das provas" data-testid="race-list-pager" className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() => goToRacePage(racePageInfo.page - 1)}
              disabled={racePageInfo.page === 0}
              className="v2-act"
            >
              <ChevronLeft size={16} aria-hidden="true" /> Anteriores
            </button>
            <span className="text-[11.5px] font-bold text-[var(--text-3)]" aria-live="polite">
              Página {racePageInfo.page + 1} de {racePageInfo.pages}
            </span>
            <button
              type="button"
              onClick={() => goToRacePage(racePageInfo.page + 1)}
              disabled={racePageInfo.page === racePageInfo.pages - 1}
              className="v2-act"
            >
              Seguintes <ChevronRight size={16} aria-hidden="true" />
            </button>
          </nav>
        )}

        {!isRaceList && selectedRaces.map(race => (
          <RaceCard
            key={race.id}
            ev={race}
            onEdit={setEditingRaceId}
            onRegisterRace={handleRegisterRace}
            onViewRun={setEditingRunId}
            onToggleStatus={handleToggleRaceStatus}
            onDelete={() => setRaceToDelete(race)}
          />
        ))}
        {/* Os registos do dia pela hora (DayRecordList, a mesma lista do dia escolhido no Início).
            As provas ficam em cima: são o dia. */}
        {!isRaceList && (
          <DayRecordList
            runs={selectedRuns} gym={selectedGym} meals={selectedMeals} body={selectedBody}
            onEditRun={setEditingRunId} onEditGym={setEditingGymId}
            onEditMeal={setEditingMealId} onEditBody={setEditingBodyId}
          />
        )}
        {/* Também num dia que já tem registos ou plano (19.ª crítica, P2: juntar o jantar de ontem
            obrigava a mudar a data à mão). O dia vazio tem o seu, acima. */}
        {v2 && !isRaceList && (hasRecords || planoDoDia.length > 0) && selectedDayStr <= hojeISO && (
          <RegisterButton className="self-start" data-testid="calendar-register-day" onClick={() => useAppStore.setState({ registerSheetDay: selectedDayStr })}>Registar neste dia</RegisterButton>
        )}
      </div>
      
      {/* O mesmo diálogo do hub (RaceRemoveDialog): numa prova com resultado, «Apagar o resultado»
          primeiro e «Eliminar a prova» como secundária (bug de 2026-11-15). */}
      <RaceRemoveDialog
        isOpen={!!raceToDelete}
        race={raceToDelete}
        onClose={() => setRaceToDelete(null)}
        // O «voltar» é «Cancelar»: o Calendário fica onde estava (revisão do reporScroll).
        keepScrollOnBack
      />

      <CreatedRecordModal />
      {/* Os avisos da Carol acompanham o atleta em todo o lado menos no
          Chat (pedido do utilizador). */}
      <CoachInsightsDock />
    </div>
    </>
  );
}
