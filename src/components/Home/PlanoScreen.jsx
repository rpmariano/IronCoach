import React, { useEffect, useMemo, useRef, useState } from 'react';
import { rescueFocusSoon, useFocusTitleOnOpen } from '../../utils/usefulFocus';
import RegisterButton from '../shared/RegisterButton';
import { format, parseISO } from 'date-fns';
import { pt } from 'date-fns/locale';
import { ChevronDown, ChevronRight, ChevronUp, MessageCircle, Utensils } from 'lucide-react';
import { useAppStore, sliceKnown, sliceReady, sliceRead } from '../../store';
import { todayISO, addDaysISO } from '../../lib/utils';
import { scrollBehavior } from '../../utils/scrollBehavior';
import { computeAcceptedWindow, buildPlanDays } from './WeeklyPlanCard';
import { planWeekLabel, noPlanCopy, weekStartISO } from './DayPlanCard';
import { formatDayMonth, formatDayRange, formatWeekday, dayTitle, dayStatus, mealsForDay, planItemTitle, isRacePlanItem, isUnplannedDay, liveItems, raceNameForDate, trainingItems } from '../../utils/homeModels';
import { isMealOnlyItem } from '@formulas/mealSuggestions.ts';
import { dayStatus as estadoDoDia, openPlanItems, raceRegisterable } from '../../utils/raceDayPhase';
import { dayOfRaceFixLabel, detectPlanDivergence } from '../../utils/planDivergence';
import usePlanFix from './usePlanFix';
import { usePlanoScreenStore, forgetOnTabOrAccountChange } from '../../store/planoScreenStore';
import MealSheet from './MealSheet';
import { CarolTalkButton } from '../shared/CarolActions';
import PrescriptionExercises from '../shared/PrescriptionExercises';
import ScreenTitleV2 from '../shared/ScreenTitleV2';
import ACarregar, { useSlicesReady } from '../shared/ACarregar';
import '../../styles/v2-plano.css';
import { isWalkPlanItem } from '@formulas/runKinds.ts';

/* "O plano" — o plano acordado inteiro, dia a dia, em ecrã cheio
   (redesenho 2026-09-15). É para aqui que veio o trabalho do carrossel que
   vivia dentro do cartão "O que faço hoje": lá dava para ver um dia de cada
   vez, sem nunca se perceber a forma da semana nem quanto falta para a
   prova. Os dados são exatamente os mesmos (computeAcceptedWindow +
   buildPlanDays), só que rendidos como lista agrupada por semana.

   Mudar o plano continua a ser conversa com a Carol — o botão do fim leva
   lá, tal como o "Adaptar plano" que este ecrã substituiu. */


/* "seg", "ter", "sáb" — as três primeiras letras do dia por extenso. O
   date-fns abrevia em pt com ponto ("seg.") e aqui a caixa da data é
   estreita; os sete dias portugueses distinguem-se todos em três letras. */
function shortWeekday(dateISO) {
  return formatWeekday(dateISO).slice(0, 3);
}

/* O estado do dia em uma palavra, como o mock. `dayStatus` dá o tom certo
   (é o mesmo que colore a data no cartão de hoje); aqui só se traduz para
   a etiqueta curta da lista, e um dia sem nada a dizer não leva nenhuma. */
function dayPill(day, today, estado) {
  /* A prova da agenda nesse dia, com ou sem item no plano (8.ª crítica, P2): o estado é o da faixa do
     Início e do Calendário. */
  if (estado.race) {
    if (estado.state === 'provaRegistada') return { text: 'Registada', color: 'var(--ok)' };
    if (estado.state === 'provaPorRegistar') return { text: 'Por registar', color: 'var(--race)' };
    return { text: 'Prova', color: 'var(--race)' };
  }
  const status = dayStatus(day, today);
  // O resto do estado é o da faixa e do Calendário (9.ª crítica, P2: um só estado do dia).
  if (estado.state === 'porRegistar') return { text: 'Por registar', color: estado.kind === 'prova' ? 'var(--race)' : 'var(--warn)' };
  /* O plano conta só os do plano (18.ª crítica, P2): «1 de 2 feitos» num dia com 1 item, por fazer, e uma
     corrida fora dele, ao lado do cabeçalho «0/4». */
  /* Nada do plano feito, num dia que já chegou: «Por registar», como a faixa e o painel (19.ª crítica,
     P2: um treino fora do plano punha aqui «0 de 1 feito»). */
  if (estado.state === 'parcial' && (estado.planDone ?? estado.done) === 0 && day.dateISO <= today) return { text: 'Por registar', color: 'var(--warn)' };
  if (estado.state === 'parcial') return { text: `${estado.planDone ?? estado.done} de ${estado.planTotal ?? estado.total} ${(estado.planTotal ?? estado.total) === 1 ? 'feito' : 'feitos'}`, color: day.dateISO < today ? 'var(--warn)' : 'var(--text-1)' };
  if (status.tone === 'race') return { text: 'Prova', color: 'var(--race)' };
  if (estado.state === 'feito') {
    const extra = !treinosPorContar(day).length; // um treino fora do plano, num dia sem treino
    return { text: extra ? (estado.kind === 'ginasio' ? 'Ginásio feito' : 'Corrida feita') : 'Feito', color: 'var(--ok)' };
  }
  if (day.dateISO === today) return { text: 'Hoje', color: 'var(--text-1)' };
  if (status.label === 'Cancelado') return { text: 'Cancelado', color: 'var(--danger)' };
  return null;
}

/* Os treinos que contam num dia: os vivos (liveItems) — o cancelado do
   bloco antigo ao lado do treino do novo não entra nas contas, senão um
   dia cumprido dava "1/2 feitos" (pedido 2026-09-26). */
const treinosVivos = (d) => trainingItems(liveItems(d.items));

/* Nas contas, nenhum cancelado entra. liveItems devolve o treino que o
   atleta cancelou quando é a única coisa no dia (para o dia se dizer
   "Cancelado"), mas não é uma sessão por fazer: contava "1/2" com um só
   treino vivo (revisão de 2026-09-26). */
const treinosPorContar = (d) => treinosVivos(d).filter((i) => i.status !== 'cancelado');

/* Os feitos, com a régua do estado do dia: concluídos, ou com o registo desse dia (openPlanItems). */
const feitosDoDia = (d, { runs, gym }) => {
  const abertos = openPlanItems(d.dateISO, { items: d.items, runs, gym });
  return treinosPorContar(d).filter((i) => i.status === 'concluido' || (!isRacePlanItem(i) && !i.isRace && !abertos.includes(i)));
};

/* O resumo que fica no cabeçalho da semana fechada — é o que torna o
   colapso honesto: sem ele, fechar uma semana esconde informação em vez de
   a arrumar. "2/4" são as sessões dadas; uma semana sem nenhum treino
   planeado diz-se pelo nome, para não se confundir com "0/0 feitos". E a
   semana que ainda está por escrever (as tranches do plano de uma prova)
   diz isso, e não "Sem treinos", que soava a semana de folga decidida. */
function weekSummary(week, registos) {
  const days = week?.days || [];
  const items = days.flatMap(treinosPorContar);
  if (items.length === 0) return days.some((d) => d.porPlanear) ? 'Por planear' : 'Sem treinos';
  const done = days.reduce((n, d) => n + feitosDoDia(d, registos).length, 0);
  return `${done}/${items.length} do plano`; // o rótulo diz o que se conta: a faixa também conta o que se fez fora dele
}

/* O convite no primeiro dia por planear: "este dia" quando é só um, "estes
   dias" quando são vários — dantes era sempre o plural, mesmo para um dia
   só (pedido 2026-09-26). Na voz dela e com energia: é ela a chamar o
   atleta para o trabalho, e ele pode tocar como quem responde "vamos". */
export function convitePlanear(dias) {
  return dias > 1 ? 'Vamos planear estes dias' : 'Vamos planear este dia';
}

/* O que ele diz quando toca no convite (revisão de 2026-09-26). O botão
   lê-se como a resposta dele ("Vamos planear estes dias"), e é isso que
   entra no chat, com os dias por extenso, como se o tivesse escrito lá — o
   `say` que o balanço da prova já usa (RaceBalanceCard). Num pedido dele,
   ela tem as ferramentas todas e propõe o plano desses dias.
   Dantes ia pelo canal dos desvios que a app deteta sozinha
   (plan_divergence), e o servidor abria-lhe a conversa com "A app detetou
   que o plano já não bate certo com a realidade e chamou-te — o atleta
   abriu o chat a partir desse aviso", a pedir-lhe que explicasse o que
   mudou e perguntasse se tinha havido algum motivo. Nada disso era
   verdade: não houve aviso nenhum, foi ele que quis planear. Com o
   contexto errado, a primeira frase dela saía a falar de um desvio que não
   existiu. */
const porExtenso = (iso) => format(parseISO(iso), "d 'de' MMMM", { locale: pt });

export function pedidoPlanear(inicio, fim) {
  if (!fim || fim === inicio) return `Vamos planear o dia ${porExtenso(inicio)}.`;
  return `Vamos planear os dias de ${porExtenso(inicio)} a ${porExtenso(fim)}.`;
}

/* A proposta que já está no chat, por decidir, para os dias [inicio, fim]
   (revisão de 2026-09-26). É o caso de todos os dias num plano de prova: ela
   escreve a tranche seguinte, e até ele a aceitar esses dias continuam
   vazios no plano aceite. O convite pedia-lhe então que planeasse o que ela
   tinha acabado de planear, e ela escrevia outra proposta por cima da
   primeira. Com uma proposta assim, o convite aponta para ela, com as
   palavras do "O que faço hoje" para o mesmo caso (noPlanCopy). As
   sugestões só de refeições não contam: não planeiam treino nenhum. Sem os
   itens carregados, na dúvida, conta. */
export function propostaNoChat(plans, items, inicio, fim) {
  return (plans || []).some((p) => {
    if (p?.status !== 'proposto') return false;
    const ini = String(p.period_start || '').slice(0, 10);
    const fimP = String(p.period_end || '').slice(0, 10);
    if (!ini || !fimP || ini > fim || fimP < inicio) return false;
    const dela = (items || []).filter((i) => i?.plan_id === p.id);
    return dela.length === 0 || dela.some((i) => !isMealOnlyItem(i));
  });
}

/* Design v2 (2026-12-07): um número do resumo da semana, sem caixa (o painel é um só, v2-plano.css). */
function Stat({ value, suffix, label, testId }) {
  return (
    <div className="v2-plano-stat">
      <b data-testid={testId} className="v2-num">
        {value}<small>{suffix}</small>
      </b>
      <span>{label}</span>
    </div>
  );
}

forgetOnTabOrAccountChange(useAppStore);

export default function PlanoScreen({ onClose }) {
  const { coachPlans, coachPlanItems, raceEvents, runs, gymSessions, setActiveTab } = useAppStore();
  const { consertando, consertar } = usePlanFix();
  // O foco entra no título ao abrir e volta ao ecrã de baixo ao fechar: ficava no topo da página.
  useFocusTitleOnOpen();
  useEffect(() => () => rescueFocusSoon(), []);
  const today = todayISO();
  // O conserto do treino forte na véspera (15.ª crítica, P3): o Início oferecia-o e o plano não. O mesmo
  // motivo (detectPlanDivergence), por item: itemId → conserto.
  const consertosDaVespera = useMemo(() => new Map(
    detectPlanDivergence({ coachPlans, coachPlanItems, raceEvents, runs, gymSessions, today }).reasons
      .filter((r) => r.key === 'treino_forte_na_vespera' && r.fix).map((r) => [r.fix.itemId, r.fix]),
  ), [coachPlans, coachPlanItems, raceEvents, runs, gymSessions, today]);
  const [mealDay, setMealDay] = useState(null);

  const planWindow = useMemo(() => computeAcceptedWindow(coachPlans, coachPlanItems, today), [coachPlans, coachPlanItems, today]);
  // Até os planos chegarem, «A carregar…» em vez de «Sem plano acordado» (21.ª crítica, n.º 1 e 12).
  const planosLidos = useSlicesReady(['plans', 'planItems', 'races']);
  // Com os planos lidos e um plano em curso, mostra-se mesmo com as provas presas (revisão de 77a398b4).
  const planosBaseLidos = useSlicesReady(['plans', 'planItems']);
  /* O que não se sabe fica de fora (revisão de 3d4bf6bc), sem aviso nem frase nova: com os treinos por ler ou
     falhados, sem estados, sem contagens e sem «Registar» (a corrida de hoje parecia por fazer, e o plano dizia
     0/3); com os itens do plano falhados, sem «Vamos planear» nem «sem plano». */
  // «Não se sabe» é «nunca lida nesta conta» (sliceKnown; revisão de c4295d30).
  // O que falta registar só com os treinos lidos mesmo (sliceRead; revisão de 0e5e6a63): presos, não se sabe.
  const treinosIncertos = !useAppStore((s) => sliceRead(s, ['runs']));
  const itensFalharam = useAppStore((s) => sliceReady(s, ['planItems']) && !sliceKnown(s, ['planItems']));
  /* Com os planos: um cancelado que o sistema arrumou (bloco antigo
     fechado, prova antecipada) sai do dia, e um plano sem prova conta como
     escrito até ao fim — ver buildPlanDays (pedido 2026-09-26). */
  const days = useMemo(() => {
    if (!planWindow) return [];
    const aceites = (coachPlans || []).filter((p) => p.status === 'aceite');
    const acceptedIds = new Set(aceites.map((p) => p.id));
    return buildPlanDays((coachPlanItems || []).filter((i) => acceptedIds.has(i.plan_id)), planWindow.start, planWindow.days, { plans: aceites, today });
  }, [coachPlans, coachPlanItems, planWindow, today]);

  // Semanas de segunda a domingo, pela ordem em que os dias vêm.
  const weeks = useMemo(() => {
    const out = [];
    days.forEach((d) => {
      const start = weekStartISO(d.dateISO);
      const last = out[out.length - 1];
      if (last && last.start === start) last.days.push(d);
      else out.push({ start, days: [d] });
    });
    return out;
  }, [days]);

  const thisWeekStart = weekStartISO(today);
  const currentWeek = weeks.find((w) => w.start === thisWeekStart);
  // A «semana» conta as da lista, de segunda a domingo (19.ª crítica, A1-7): ver planWeekLabel.
  const week = planWeekLabel(planWindow, today);

  /* Semanas fechadas por omissão, menos a que está a correr (pedido do
     utilizador: um plano de 10 semanas abria com 70 linhas de dias, e a
     semana de hoje ficava perdida no meio). O estado guarda as semanas
     ABERTAS — assim uma semana que apareça depois (o plano cresce quando a
     Carol detalha o microciclo seguinte) nasce fechada, sem precisar de
     ser reconciliada aqui. */
  /* De volta de um registo (20.ª crítica, P2): as semanas que estavam abertas e o «Registar» de onde se
     saiu; o ecrã não rola para hoje. */
  /* Só no regresso de um registo (`back` preenchido, revisão do bloco B, B): aplicado sempre, a 2.ª abertura
     do dia já não rolava para hoje (bug #90) e um «back» por consumir levava o foco a um «Registar» antigo.
     Consome-se uma vez, à entrada; o store limpa-se também ao mudar de separador e de conta. */
  const [volta] = useState(() => {
    const s = usePlanoScreenStore.getState().saved;
    return s?.today === today && s?.back ? s : null;
  });
  useEffect(() => { usePlanoScreenStore.getState().reset(); }, []);
  const [openWeeks, setOpenWeeks] = useState(() => new Set(volta?.openWeeks || []));
  const initialisedRef = useRef(false);
  const voltaPorAplicarRef = useRef(!!volta);
  const registarDe = (testId, abrir) => {
    usePlanoScreenStore.getState().save({ today, openWeeks: [...openWeeks], back: testId });
    abrir();
  };
  // Declarado depois do useFocusTitleOnOpen: o setTimeout dele corre primeiro, este fica com o foco.
  useEffect(() => {
    if (!volta?.back) return undefined;
    const t = setTimeout(() => {
      const el = document.querySelector(`[data-testid="${CSS.escape(volta.back)}"]`);
      if (!el) return;
      el.scrollIntoView?.({ block: 'center' });
      el.focus({ preventScroll: true });
    }, 0);
    return () => clearTimeout(t);
  }, [volta]);
  useEffect(() => {
    if (initialisedRef.current || weeks.length === 0) return;
    /* As semanas lembradas que já não existem (um plano trocado) saem; sem nenhuma que fique, abre como
       sempre, com hoje à vista. */
    if (voltaPorAplicarRef.current) {
      voltaPorAplicarRef.current = false;
      const existem = new Set(weeks.map((w) => w.start));
      const ficam = [...openWeeks].filter((s) => existem.has(s));
      if (ficam.length) {
        initialisedRef.current = true;
        if (ficam.length !== openWeeks.size) setOpenWeeks(new Set(ficam));
        return;
      }
      jaRolouRef.current = false;
    }
    initialisedRef.current = true;
    // Sem semana em curso (plano só no futuro), abre a primeira: um ecrã
    // inteiramente fechado não diz nada a quem acabou de entrar.
    setOpenWeeks(new Set([currentWeek ? currentWeek.start : weeks[0].start]));
  }, [weeks, currentWeek]);

  const toggleWeek = (start) => {
    setOpenWeeks((prev) => {
      const next = new Set(prev);
      if (next.has(start)) next.delete(start);
      else next.add(start);
      return next;
    });
  };

  /* O foco em HOJE (bug #90): o ecrã abre com o dia de hoje à vista, centrado, e não só a semana —
     numa semana de sete dias com refeições, hoje podia ficar fora do ecrã. Sem o dia de hoje no
     plano (hoje caiu num intervalo sem item), cai na semana atual, com o cabeçalho ao topo. */
  const currentWeekRef = useRef(null);
  const todayRef = useRef(null);
  const jaRolouRef = useRef(!!volta);
  useEffect(() => {
    // Uma vez só, à entrada: sem esta guarda, abrir ou fechar qualquer
    // semana puxava o ecrã de volta para a de hoje a meio da leitura.
    if (jaRolouRef.current) return undefined;
    if (!currentWeek) return undefined;
    if (!openWeeks.has(currentWeek.start)) return undefined;
    const node = todayRef.current || currentWeekRef.current;
    if (!node?.scrollIntoView) return undefined;
    /* Num frame à frente, e não já: o efeito que abre a semana em curso só
       produz o layout novo no commit seguinte, e rolar antes disso media a
       página toda colapsada — o destino saía calculado com as alturas
       erradas e a semana acabava fora do sítio. */
    jaRolouRef.current = true;
    const id = requestAnimationFrame(() => {
      node.scrollIntoView({ block: todayRef.current ? 'center' : 'start', behavior: scrollBehavior() });
    });
    return () => cancelAnimationFrame(id);
  }, [currentWeek, weeks, openWeeks]);

  /* Dias por planear: o atleta tem de poder pedir à Carol que os escreva.
     Só os que estão mesmo por escrever (porPlanear, buildPlanDays) — um dia
     que ela deixou livre dentro do plano não é um convite a planeá-lo
     (pedido 2026-09-26). Um convite por dia seria ruído num bloco de cinco
     dias seguidos, por isso só aparece no PRIMEIRO dia de cada bloco
     contíguo, e diz quantos dias leva até ao fim dele. `porPlanear` já
     nunca é verdade no passado, e por isso um bloco nunca começa em
     ontem e perde o convite de hoje. */
  const convites = useMemo(() => {
    const out = new Map();
    let aberto = null;
    days.forEach((d) => {
      if (!d.porPlanear) { aberto = null; return; }
      if (!aberto) {
        aberto = { inicio: d.dateISO, fim: d.dateISO, dias: 0 };
        out.set(d.dateISO, aberto);
      }
      aberto.fim = d.dateISO;
      aberto.dias += 1;
    });
    // Com a tranche seguinte já no chat, o convite aponta para ela (ver
    // propostaNoChat).
    out.forEach((c) => { c.proposta = propostaNoChat(coachPlans, coachPlanItems, c.inicio, c.fim); });
    return out;
  }, [days, coachPlans, coachPlanItems]);

  /* O resumo é sempre da semana em curso. Os quilómetros são os REALMENTE
     corridos (o registo ligado por completed_run_id, o mesmo que fecha o
     dia em dayDone.js) — o alvo do plano só entra quando o treino fechou
     sem corrida ligada (ex.: ginásio, ou um registo antigo sem o campo). Um
     alvo de 10 km cumprido com 14 km reais dizia "10 km esta semana"
     (pedido 2026-09-26). Só as corridas ligadas ao plano, e o rótulo di-lo: «km do plano» (8.ª
     crítica, P2: «0 km esta semana» com a semana corrida fora do plano). */
  const summary = useMemo(() => {
    const items = (currentWeek?.days || []).flatMap(treinosPorContar);
    const done = (currentWeek?.days || []).flatMap((d) => feitosDoDia(d, { runs, gym: gymSessions }));
    const km = done.reduce((s, i) => {
      // Km de corrida: as caminhadas do plano contam como treino feito, não como km (2026-10-05).
      if (isWalkPlanItem(i)) return s;
      const run = (runs || []).find((r) => r?.id === i.completed_run_id);
      const dist = Number(run?.distance_km);
      return s + (dist > 0 ? dist : (Number(i.target_distance_km) || 0));
    }, 0);
    return { done: done.length, total: items.length, km: Math.round(km) };
  }, [currentWeek, runs, gymSessions]);

  /* A prova a que este plano leva: a do race_id do plano aceite (pedido
     2026-09-26). Era a primeira prova da agenda que caía dentro da janela —
     num plano para a Maratona do Porto com a Meia de Lisboa a meio, o
     subtítulo dizia "para a Meia de Lisboa"; um plano sem prova ganhava a
     de qualquer prova de treino lá dentro; e o "para a" posto à frente de
     qualquer nome dava "para a Trail do Sicó". Agora é a prova do plano,
     pelo nome e sem artigo, e nenhuma quando o plano não tem prova. Entre
     vários planos com prova na janela (um bloco que muda de objetivo), o
     que cobre hoje; senão, o que acaba mais tarde. */
  const raceName = useMemo(() => {
    if (!planWindow) return null;
    const end = addDaysISO(planWindow.start, planWindow.days - 1);
    const comProva = (coachPlans || []).filter((p) => p && p.status === 'aceite' && p.race_id
      && String(p.period_start || '').slice(0, 10) <= end && String(p.period_end || '').slice(0, 10) >= planWindow.start);
    const cobreHoje = (p) => String(p.period_start).slice(0, 10) <= today && String(p.period_end).slice(0, 10) >= today;
    const plano = comProva.find(cobreHoje)
      || comProva.slice().sort((a, b) => String(b.period_end).localeCompare(String(a.period_end)))[0];
    if (!plano) return null;
    return (raceEvents || []).find((r) => r && r.id === plano.race_id)?.name || null;
  }, [coachPlans, raceEvents, planWindow, today]);

  const goCoach = (intent) => {
    if (intent) useAppStore.getState().setCoachIntent(intent);
    onClose?.();
    setActiveTab?.('coach');
  };

  /* O título como os outros ecrãs v2 (ScreenTitleV2: o voltar e o nome), e o período por baixo. */
  /* Uma função, não um componente (revisão de 77a398b4): criado dentro do ecrã, cada render era um tipo novo, o
     título montava outra vez quando os dados chegavam e o foco caía no body. */
  const header = (subtitle) => (
    <>
      <ScreenTitleV2 title="O plano" onBack={() => onClose?.()} />
      {subtitle && <p className="v2-sub v2-plano-sub">{subtitle}</p>}
    </>
  );

  if (!planosBaseLidos || (!planWindow && !planosLidos)) {
    return (
      <div className="v2-screen v2-plano fade-in" data-testid="plano-screen">
        {header()}
        <ACarregar className="v2-plano-panel v2-plano-empty" testId="plano-loading" />
      </div>
    );
  }
  if (!planWindow && itensFalharam) {
    return <div className="v2-screen v2-plano fade-in" data-testid="plano-screen">{header()}</div>;
  }
  if (!planWindow) {
    // O mesmo texto do "O que faço hoje" (DayPlanCard, noPlanCopy): com uma
    // proposta por decidir, ela aponta para a proposta em vez de pedir outra,
    // e fala sempre na primeira pessoa (pedido 2026-09-26).
    const copy = noPlanCopy({
      pendingCount: (coachPlans || []).filter((p) => p?.status === 'proposto').length,
      hadPlan: (coachPlans || []).some((p) => p?.status === 'aceite'),
    });
    return (
      <div className="v2-screen v2-plano fade-in" data-testid="plano-screen">
        {header()}
        <section className="v2-plano-panel v2-plano-empty">
          <h2 className="v2-plano-empty-t">{copy.title}</h2>
          <p className="v2-plano-empty-b">
            {copy.body}
          </p>
          {/* Convenção única dos botões da Carol (2026-10-05): o primário
              dela, e o pedido vai ao chat ('adapt_plan', o check-in do plano)
              — com propostas à espera não, que estão no próprio chat. */}
          <CarolTalkButton
            className="mt-3"
            testId="plano-pedir-plano"
            onClick={() => goCoach((coachPlans || []).some((p) => p?.status === 'proposto') ? null : 'adapt_plan')}
          >
            {copy.cta}
          </CarolTalkButton>
        </section>
      </div>
    );
  }

  const endISO = addDaysISO(planWindow.start, planWindow.days - 1);
  // Sem travessões no texto: «1 set. a 7 set.» (era «1 set. – 7 set.»).
  const subtitle = [formatDayRange(planWindow.start, endISO), raceName].filter(Boolean).join(' · ');

  return (
    <div className="v2-screen v2-plano fade-in" data-testid="plano-screen">
      {header(subtitle)}

      <div className="v2-plano-panel v2-plano-stats">
        {!treinosIncertos && <Stat testId="plano-sessoes" value={summary.done} suffix={`/${summary.total}`} label="sessões do plano" />}
        {!treinosIncertos && <Stat testId="plano-km" value={summary.km} suffix=" km" label="do plano" />}
        <Stat testId="plano-semana" value={week.current} suffix={`/${week.total}`} label="semana" />
      </div>

      <div className="v2-plano-panel v2-plano-weeks">
        {weeks.map((w) => {
          const isOpen = openWeeks.has(w.start);
          const isCurrent = w.start === thisWeekStart;
          const label = isCurrent ? 'Esta semana'
            : w.start === addDaysISO(thisWeekStart, 7) ? 'Próxima semana'
              : `Semana de ${formatDayRange(w.start, addDaysISO(w.start, 6))}`;
          return (
          <div key={w.start} ref={isCurrent ? currentWeekRef : null} style={{ scrollMarginTop: 12 }}>
            {/* As semanas são títulos de nível 2 e os dias de nível 3 (13.ª crítica, P3): o ecrã só tinha o h1. */}
            <h2 className="v2-plano-week-h">
            <button
              type="button"
              data-testid={`plano-semana-${w.start}`}
              aria-expanded={isOpen}
              onClick={() => toggleWeek(w.start)}
              className={`v2-plano-week${isCurrent ? ' is-current' : ''}`}
            >
              <span className="v2-plano-week-l">{label}</span>
              {!treinosIncertos && !itensFalharam && <span className="v2-plano-week-s">{weekSummary(w, { runs, gym: gymSessions })}</span>}
              {isOpen
                ? <ChevronUp size={18} aria-hidden="true" />
                : <ChevronDown size={18} aria-hidden="true" />}
            </button>
            </h2>
            {isOpen && w.days.map((d) => {
              /* Com os treinos por ler, só a ausência fica por dizer (revisão de aa1aa603): o que o store mostra feito continua
                 «Feito»; o resto fica planeado. */
              const lido = estadoDoDia(d.dateISO, { today, items: d.items, raceEvents, runs, gym: gymSessions });
              const estado = treinosIncertos && lido.state !== 'feito' && lido.state !== 'provaRegistada'
                ? { ...estadoDoDia(d.dateISO, { today, items: d.items, raceEvents, runs: [], gym: [] }), state: 'planeado' } : lido;
              const prova = estado.race;
              const pill = dayPill(d, today, estado);
              /* No dia da prova, a linha é a da prova; o treino que o plano ainda tem lá diz-se a
                 seguir, com o conserto do Início (8.ª crítica, P2: só se lia «Rodagem · 18 km»). */
              const treinosNaProva = prova ? treinosPorContar(d).filter((it) => !isRacePlanItem(it) && !it.isRace) : [];
              const abertos = d.dateISO <= today && !treinosIncertos ? openPlanItems(d.dateISO, { items: d.items, runs, gym: gymSessions }) : [];
              const meals = mealsForDay(d.items);
              const unplanned = isUnplannedDay(d.items);
              const convite = itensFalharam ? null : convites.get(d.dateISO);
              const notes = treinosVivos(d).filter((it) => !isRacePlanItem(it) && typeof it.notes === 'string' && it.notes.trim());
              return (
                <div
                  key={d.dateISO}
                  ref={d.isToday ? todayRef : null}
                  data-testid={`plano-dia-${d.dateISO}`}
                  className={`v2-plano-day${d.isToday ? ' is-today' : ''}`}
                >
                  <span className="v2-plano-date">
                    <b className="v2-num">{d.dateISO.slice(8, 10)}</b>
                    <small>{shortWeekday(d.dateISO)}</small>
                  </span>

                  <div className="v2-plano-day-main">
                    {/* Com os itens nunca lidos, um dia vazio não é «Por planear» nem «Sem treino» (revisão de c4295d30). */}
                    {!(itensFalharam && unplanned && !prova) && (
                    <div role="heading" aria-level={3} className={`v2-plano-day-t${unplanned && !prova ? ' is-unplanned' : ''}`}>
                      {prova ? ['Prova', prova.name, prova.distance_km > 0 ? `${String(Math.round(Number(prova.distance_km) * 10) / 10).replace('.', ',')} km` : null /* «21,1 km», não «21,0975» (18.ª crítica) */].filter(Boolean).join(' · ')
                        : dayTitle(d.items, raceNameForDate(raceEvents, d.dateISO), { porPlanear: d.porPlanear })}
                    </div>
                    )}
                    {treinosNaProva.map((it) => (
                      <div key={`prova-${it.id}`} data-testid={`plano-treino-na-prova-${it.id}`}>
                        <p className="v2-plano-note">{`O plano ${d.dateISO < today ? 'tinha' : 'ainda tem'} neste dia: ${planItemTitle(it)}`}</p>
                        {it.status === 'pendente' && d.dateISO >= today && (
                          <button type="button" data-testid={`plano-tirar-${it.id}`} data-fix-item={it.id} disabled={!!consertando} onClick={() => consertar({ itemId: it.id })} className="v2-plano-act is-fix">
                            {consertando === it.id ? 'A mudar o plano…' : dayOfRaceFixLabel(it)}
                          </button>
                        )}
                      </div>
                    ))}
                    {treinosVivos(d).filter((it) => consertosDaVespera.has(it.id)).map((it) => {
                      const fix = consertosDaVespera.get(it.id);
                      return (
                        <button key={`vespera-${it.id}`} type="button" data-testid={`plano-vespera-${it.id}`} data-fix-item={it.id} disabled={!!consertando} onClick={() => consertar(fix)} className="v2-plano-act is-fix">
                          {consertando === it.id ? 'A mudar o plano…' : fix.label}
                        </button>
                      );
                    })}
                    {convite && !prova && (convite.proposta ? (
                      <button
                        type="button"
                        data-testid={`plano-proposta-${d.dateISO}`}
                        onClick={() => goCoach(null)}
                        className="v2-plano-act is-carol"
                      >
                        <MessageCircle size={16} aria-hidden="true" />
                        A proposta está no chat
                        <ChevronRight size={16} aria-hidden="true" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        data-testid={`plano-pedir-${d.dateISO}`}
                        onClick={() => goCoach({ kind: 'say', text: pedidoPlanear(convite.inicio, convite.fim) })}
                        className="v2-plano-act is-carol"
                      >
                        <MessageCircle size={16} aria-hidden="true" />
                        {convitePlanear(convite.dias)}
                        <ChevronRight size={16} aria-hidden="true" />
                      </button>
                    ))}
                    {treinosVivos(d).filter((it) => it.kind === 'ginasio').map((it) => (
                      <PrescriptionExercises key={'ex-' + it.id} prescription={it.prescription} resumo testid={'plano-exercicios-' + it.id} />
                    ))}
                    {notes.map((it) => (
                      <p key={it.id} className="v2-plano-note">{it.notes.trim()}</p>
                    ))}
                    {abertos.map((it) => (
                      <RegisterButton key={`reg-${it.id}`} className="v2-plano-reg" data-testid={`plano-registar-${it.id}`} onClick={() => registarDe(`plano-registar-${it.id}`, () => useAppStore.getState().registerPlanItem(it))} what={planItemTitle(it)}>
                        {abertos.length > 1 ? `Registar ${planItemTitle(it)}` : 'Registar'}
                      </RegisterButton>
                    ))}
                    {/* A prova regista-se aqui com a regra das Provas e do Calendário: da partida em diante. */}
                    {prova && raceRegisterable(prova, { runs, today }) && (
                      <RegisterButton className="v2-plano-reg" data-testid={`plano-registar-prova-${prova.id}`} onClick={() => registarDe(`plano-registar-prova-${prova.id}`, () => useAppStore.getState().openRaceRun(prova.id))} aria-label={`Registar a prova: ${prova.name || 'prova'}`} />
                    )}
                    {meals && (
                      <button type="button" data-testid={`plano-refeicoes-${d.dateISO}`} onClick={() => setMealDay({ dateISO: d.dateISO, items: d.items })} className="v2-plano-act">
                        <Utensils size={16} className="v2-plano-meal-ic" aria-hidden="true" />
                        Refeições sugeridas{meals.kcal ? ` · ~${meals.kcal} kcal` : ''}
                        <ChevronRight size={16} aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  {pill && <span className="v2-plano-pill" style={{ color: pill.color }}>{pill.text}</span>}
                </div>
              );
            })}
          </div>
          );
        })}
      </div>

      {/* Um CTA com contexto mantém o verbo, mas é o mesmo botão da Carol:
          gradiente e o balão (2026-10-05; era a tinta ciana e sem ícone). */}
      <CarolTalkButton testId="plano-adaptar" onClick={() => goCoach('adapt_plan')}>
        Adaptar o plano com a Carol
      </CarolTalkButton>

      {mealDay && <MealSheet day={mealDay} onClose={() => setMealDay(null)} />}
    </div>
  );
}
