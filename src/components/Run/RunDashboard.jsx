import React, { useMemo } from 'react';
import { v2DateTicks } from '../../utils/chartAxisV2';
import { runRgb } from '../../utils/designV2';
import { useFeature } from '../../utils/features';
import { useAppStore, sliceReady } from '../../store';
import { useShallow } from 'zustand/react/shallow';
import { Mountain, PersonStanding } from 'lucide-react';
import { Bar } from 'react-chartjs-2';
import '../../lib/chartSetup';
import RunIcon from '../shared/RunIcon';
import { CORRIDA } from '../BI/TimeFilterBar';
import ACWRChart, { fmtRatio } from '../BI/ACWRChart';
import { barGrowAnimation } from '../../utils/introAnimations';
import useReducedMotion from '../../utils/useReducedMotion';
import IntensityDonut from '../BI/IntensityDonut';
import ScatterTrendChart from '../BI/ScatterTrendChart';
import RacePredictionChart from '../BI/RacePredictionChart';
import ChartFrame from '../BI/ChartFrame';
import EmptyModuleState, { EmptyChartFrame } from '../BI/EmptyModuleState';
import {
  PeriodHeader, PeriodNav, PeriodSummary, EarlyPeriodState, TodayExcludedNote, DeltaVsPrevious, MinDataNote,
  VerdictLine, countOf, plural, earlyVerdict, firstPeriodNote, TODAY_EXCLUDED,
} from '../BI/period';
import { fmtNumber, fmtDatePt, NO_DATA } from '../../utils/verdicts/shared';
import { formatPaceKm } from '../../utils/run';
import { useCalendarPeriod } from '../../utils/useCalendarPeriod';
import { useOpenInClosedPeriod } from '../../store/periodStore';
import { fallbackAction } from '../BI/period/periodText';
import { useEvolutionView } from '../../store/evolution/useEvolutionView';
import {
  RUN_MIN_CLOSED, MIN_WEEKS_FOR_AVG, MIN_RUNS_FOR_ZONES, MIN_RUNS_FOR_EFFICIENCY, fmtRange,
} from '../../store/evolution/views/run';
import { chartGrid, chartTooltip } from '../../utils/chartTheme';
import { useUiTheme } from '../../utils/uiTheme';
import '../../styles/v2-evo-corrida.css';

const MONTHS_ABBR = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
/** "4 out" (de uma data AAAA-MM-DD). */
const dayLabel = (iso) => `${Number(iso.slice(8, 10))} ${MONTHS_ABBR[Number(iso.slice(5, 7)) - 1]}`;

/* Corrida por períodos de calendário (2026-10-04, fase 5 do plano da
   Evolução — R1, R5, R6, R10). A forma é a do mock-up aprovado da Nutrição:
   o seletor (Semana · Mês · Trimestre · Ano) e o navegador ‹ › dentro do
   resumo, só dias FECHADOS (hoje não entra), "X de N", ▲/▼ só contra o
   período anterior equivalente, e um estado "a começar"/"cedo" em vez de
   números sem base. Os números vêm da vista pré-calculada
   (store/evolution/views/run.js); aqui só se apresenta.

   O que NÃO é do período diz-se: a carga (ACWR) é "de hoje · 7 d vs 28 d" e
   o gráfico "últimas 12 semanas"; o VDOT e os recordes são "de sempre". */

// Antes deste ecrã tinha o seu próprio formatPace, com um formato visível
// diferente do resto da app — unificado por pedido explícito
// (specs/formulas-checklist.md Fase D; o canónico é "5:20" desde 2026-11-26). paceLabel() só
// acrescenta o "—" para dados em falta e o "/km", que aqui fazem parte do
// texto (o formatPace canónico devolve só o número).
function paceLabel(secPerKm) {
  if (!isFinite(secPerKm) || secPerKm <= 0) return '—';
  return formatPaceKm(secPerKm);
}

function formatDatePT(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateStr || ''));
  if (!m) return '';
  const months = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  return `${Number(m[3])} ${months[Number(m[2]) - 1]} ${m[1]}`;
}

// R9 (2026-10-04): os escalões não são "pelo menos X km" (o "+" do rótulo
// antigo) mas intervalos fechados — um treino de 4,0 km conta como "5 km" e
// uma corrida de 7 ou de 15 km não conta em nenhum. Os valores espelham
// DISTANCE_RANGES de bestPace.ts (4–6,5 / 8,5–12 / 19–23 km); o teste do
// dashboard prova as fronteiras contra computeBestPace, para os dois não
// divergirem em silêncio.
// O melhor pace de 5/10/21 km são os primeiros D km de cada corrida, pelas voltas (bestPace.ts, dev-back ebb73b60).
const BEST_PACE_LEGEND = 'O melhor ritmo dos primeiros 5, 10 e 21,1 km de cada corrida, pelas voltas do relógio. Uma corrida com essa distância (até +3%) conta inteira; sem voltas, só essa.';

/* Estado do ACWR de hoje → o vocabulário do PeriodSummary (✓ ↓ ↑). */
const ACWR_ROW_STATUS = { safe: 'ok', caution: 'above', danger: 'above', undertrained: null };

const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const corridas = (n) => `${n} ${plural(n, 'corrida', 'corridas')}`;

// A cor da corrida (a lima do v2, lida do tema por runRgb), lisa: no v2 não há gradientes.
const BAR_FILL = () => `rgba(${runRgb()}, 0.9)`;

/* Design v2 (v2-evo-corrida.css): o relógio, os recordes e as caminhadas são secções planas (o
   painel, raio 8, sem vidro nem sombra), o título em frase e os números em .v2-num. */

/* O texto de um bloco que precisa de N corridas com um dado (zonas de FC, FC média).
   Três casos (R2/R3, 2026-10-05): nunca as teve → o convite a registar; já as teve
   mas não neste período → diz a última e onde há; tem algumas, poucas → "tens N".
   O fim ("Em setembro tens 9.") só entra quando há um período que as tem. */
function hrGateText({ what, needs, none, min, have, ever, fb, scope }) {
  if (!ever || ever.count === 0) return none;
  const onde = fb ? ` ${cap(fb.where)} tens ${fb.count}.` : '';
  if (have === 0) {
    return `${what}: ${scope} não há ${needs}. A última foi a ${fmtDatePt(ever.lastDate) || ever.lastDate}.${onde}`;
  }
  return `${what}: preciso de pelo menos ${min} ${needs} ${scope} (tens ${have}).${onde}`;
}

/* Caminhadas do período (2026-10-05, feature "Caminhada"): à parte, numa linha
   própria — não contam para os km, o pace, a carga nem o VDOT desta vista
   (runKinds.ts). Do 1.º dia do período até hoje, inclusive. */
function WalksNote({ walks }) {
  if (!walks) return null;
  const n = walks.count;
  return (
    <section data-testid="caminhadas-periodo" className="v2-evo-run-sec v2-evo-run-walks">
      <PersonStanding size={16} className="v2-evo-run-walks-ic" aria-hidden="true" />
      <div className="min-w-0">
        <p className="v2-evo-run-walks-t">
          {n} {plural(n, 'caminhada', 'caminhadas')}{walks.km > 0 ? ` · ${fmtNumber(walks.km, 1)} km` : ''}
        </p>
        <p className="v2-evo-run-note">
          À parte das corridas: não contam para os km, o ritmo nem a carga.
        </p>
      </div>
    </section>
  );
}

function DeltaLine({ label, children }) {
  return (
    <p className="v2-evo-run-dl">
      <span>{label}</span>
      {children}
    </p>
  );
}

/* `heroShown` (Evolução v2, DashboardV2): o herói por cima já diz os km, as corridas e o ritmo médio;
   a tabela «No período» e o gráfico não os repetem (7.ª crítica, P2: 20,0 km ×3, «2 corridas» ×4). */
/* `emptyShown` (19.ª crítica, A5-13): a Evolução v2 já disse por cima que o período está vazio, com o
   botão de registar; aqui não se repete (as linhas a zero, o «cedo», o cartão vazio com outro botão). */
export default function RunDashboard({ heroShown = false, emptyShown = false } = {}) {
  // Os gráficos técnicos têm interruptor (v1 lite, advanced_charts): a carga ACWR, a intensidade por
  // zonas e a eficiência aeróbica. Ficam a distância e a previsão de prova.
  const advanced = useFeature('advanced_charts');
  /* Seletor com useShallow em vez de `useAppStore()` inteiro (2026-10-04): sem
     seletor, qualquer alteração ao store — um deslize entre separadores
     mexe em `lastDashboardTab` — redesenhava este separador mesmo escondido,
     que era o jank do deslize. Os dados de que a vista depende vêm do
     useEvolutionView (só redesenha quando uma dessas listas muda). */
  const { setOpenCreationMode } = useAppStore(useShallow((s) => ({ setOpenCreationMode: s.setOpenCreationMode })));
  const view = useEvolutionView('corrida');

  // UM só cal, partilhado pelo seletor, pelo navegador e pelo resumo (forma
  // do mock-up). Sem `daysWithData` de propósito: "9 de 30 dias com registo"
  // leria-se como falhas de registo, e para quem corre os dias de descanso não
  // são buracos — o rótulo diz só "desde …" e os dias fechados.
  const cal = useCalendarPeriod('corrida', { dataStartISO: view?.dataStartISO, minClosed: RUN_MIN_CLOSED });
  const reduced = useReducedMotion();
  const barsReady = useAppStore((s) => sliceReady(s, ['runs']));
  /* 2026-10-05: se o mês por omissão ainda não tem nenhum dia fechado, abre no
     anterior (a seta › leva ao mês a começar). Só decide quando as corridas JÁ
     chegaram (barsReady): useEvolutionView devolve sempre uma vista, mesmo com a
     fatia por carregar, e um null do 1.º render ficava gravado como "nunca
     registou" (revisão). Até lá, undefined = não decidir. */
  useOpenInClosedPeriod('corrida', view && barsReady ? (view.dataStartISO ?? null) : undefined);

  const bars = view?.bars || null;
  const barCount = bars?.values?.length;
  // As cores saem do tema: ao trocar de tema, o gráfico refaz-se.
  const uiTheme = useUiTheme();
  const chartData = useMemo(() => (bars ? {
    labels: bars.labels,
    datasets: [{
      label: 'Distância (km)',
      data: bars.values,
      // A cor da corrida, lisa (BAR_FILL).
      backgroundColor: BAR_FILL,
      borderRadius: 4,
      borderSkipped: false,
    }],
  } : null), [bars, uiTheme]);

  // Ponto 6: os ticks deixam de escrever dentro da tela. O total do período
  // é o número grande do ChartFrame e os extremos do eixo vão para os
  // cantos, em HTML. Ponto 9, animação 4: as barras crescem da base quando o
  // gráfico aparece no ecrã — a revelação é do ChartFrame; aqui só opções
  // estáveis e reduced-aware.
  const chartOptions = useMemo(() => ({
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      tooltip: {
        ...chartTooltip(),
        callbacks: {
          title: (items) => bars?.labels?.[items?.[0]?.dataIndex] || '',
          label: (ctx) => ` ${fmtNumber(ctx.raw, 1)} km`,
        },
      },
    },
    animation: barGrowAnimation({ reduced, count: barCount }),
    scales: {
      y: { beginAtZero: true, grid: { color: chartGrid() }, ticks: { display: false }, border: { display: false } },
      // No v2, o eixo das datas curtas (utils/chartAxisV2.js); na v1, sem eixo, como sempre.
      x: { grid: { display: false }, ticks: v2DateTicks() || { display: false }, border: { display: false } },
    },
  }), [reduced, barCount, bars, uiTheme]);

  if (!view) return null;

  const { cur, kind } = view;
  const period = cal.period;
  const early = view.earlyState;
  const scope = view.scope;
  const closedN = view.closedDays;
  const acwrZone = view.acwr?.status;
  const acwrHas = !!view.acwr?.hasEnoughData;

  /* ── Sem nenhuma corrida registada: o convite, com o seletor à vista. ── */
  if (!view.hasRuns) {
    return (
      <div className="v2-evo-run fade-in">
        <VerdictLine text={NO_DATA.text} tone={NO_DATA.tone} />
        <PeriodHeader tab="corrida" options={CORRIDA} cal={cal} navigator="none" />
        <EmptyModuleState
          tone="run"
          icon={<RunIcon className="w-[22px] h-[22px]" />}
          actionLabel="Registar corrida"
          onAction={() => setOpenCreationMode('run')}
        >
          Ainda não há corridas. Regista uma corrida para veres a tua evolução aqui.
        </EmptyModuleState>
        <WalksNote walks={view.walks} />
        <EmptyChartFrame label="Distância por dia" unit="km no período" />
      </div>
    );
  }

  const noDays = closedN === 0;
  const prevName = view.prevName;
  const prevFull = view.prevFull;

  /* ── As linhas do resumo (todas só de dias fechados) ── */
  const missingNoDays = view.beforeData ? 'antes do 1.º registo' : 'ainda sem dias completos';
  const rows = [];
  const semRepetir = emptyShown && cur.count === 0;
  if (semRepetir) {
    // Sem as linhas a zero: o painel de cima já o disse.
  } else if (heroShown) {
    // O herói diz quantas corridas; a tabela diz em quantos dias.
    rows.push({
      key: 'corridas',
      label: 'Dias com corrida',
      value: noDays ? null : `${countOf(cur.daysWithRun, closedN)}`,
      missingText: noDays ? missingNoDays : undefined,
    });
  } else {
  rows.push({
    key: 'corridas',
    label: 'Corridas',
    value: noDays ? null : String(cur.count),
    missingText: noDays ? missingNoDays : undefined,
    // Os dias com corrida vão no texto da linha, não numa segunda coluna por baixo do número
    // de corridas: dois números empilhados na mesma célula liam-se mal.
    statusText: noDays ? undefined : `em ${countOf(cur.daysWithRun, closedN)} ${plural(closedN, 'dia', 'dias')}`,
  });
  rows.push({
    key: 'distancia',
    label: 'Distância',
    value: noDays ? null : `${fmtNumber(cur.km, 1)} km`,
    missingText: noDays ? missingNoDays : undefined,
  });
  }
  if (!heroShown && !semRepetir) rows.push({
    key: 'pace',
    label: 'Ritmo médio',
    value: noDays || !cur.paceSec ? null : paceLabel(cur.paceSec),
    // R3/R4: o denominador do ritmo — "N de M com tempo" — só com corridas.
    statusText: !noDays && cur.paceSec ? (cur.withTime < cur.count ? `${cur.withTime} de ${cur.count} com tempo` : `em ${corridas(cur.withTime)}`) : undefined,
    missingText: noDays ? missingNoDays : (!cur.paceSec ? (cur.count === 0 ? 'sem corridas' : 'sem distância e tempo') : undefined),
  });
  if (kind !== 'semana') {
    const w = view.weekly;
    const enough = w.weeks >= MIN_WEEKS_FOR_AVG && w.avgKm != null;
    rows.push({
      key: 'semanal',
      label: 'Média por semana',
      value: !noDays && enough ? `${fmtNumber(w.avgKm, 1)} km` : null,
      // R4 (2026-10-05): semanas seg–dom fechadas que TOCAM o período; o intervalo vai na nota.
      // «completas» (15.ª crítica, P3): a semana a meio não entra na média, e o total do período sim; sem
      // o dizer, «22 km em 2 corridas» contra «média de 14 km em 2 semanas» parecia não bater certo.
      statusText: enough ? `em ${w.weeks} ${plural(w.weeks, 'semana completa', 'semanas completas')}` : undefined,
      missingText: noDays ? missingNoDays : (!enough
        ? (w.weeks === 0
          ? (w.nextCloseISO ? `a 1.ª semana fecha a ${dayLabel(w.nextCloseISO)}` : 'sem semanas completas')
          : `só ${w.weeks} ${plural(w.weeks, 'semana completa', 'semanas completas')}, pouco para média`)
        : undefined),
    });
  }
  if (advanced) rows.push({
    key: 'carga',
    label: 'Carga · 7 dias contra 28',
    value: acwrHas ? fmtRatio(view.acwr.ratio) : null,
    goal: '0,8–1,3',
    status: acwrHas ? ACWR_ROW_STATUS[acwrZone] : null,
    statusText: acwrHas ? view.acwrStatus.label : undefined,
    missingText: acwrHas ? undefined : view.acwrStatus.label,
    ariaLabel: acwrHas
      ? `Carga de hoje, últimos 7 dias contra a média dos últimos 28: ${fmtRatio(view.acwr.ratio)} de 0,8 a 1,3, ${view.acwrStatus.label}`
      : `Carga de hoje: ${view.acwrStatus.label}`,
  });

  // Uma só definição de "dias fechados" (2026-10-04): quem a diz é o navegador
  // ("em curso · 124 dias fechados", com o "desde 13 jul" quando o histórico
  // começa dentro do período — PeriodNav closedDays). O bloco de KPIs deixou de
  // a repetir ("No período (124 dias fechados)" ao lado de "276 de 365" eram
  // dois números para a mesma coisa).
  const averageLabel = 'No período';

  /* ── O veredicto: "cedo" substitui só o que fala do período (neutro); um
     aviso de carga é de hoje e fica. ── */
  const earlyIsVerdict = early === 'cedo' && view.verdict.tone === 'neutral';
  // Os dias fechados contam-se desde o 1.º registo; se o período começou antes dele,
  // diz-se, para não contradizer o rótulo do navegador ("6 de 7 dias fechados").
  const earlyWhere = closedN < period.closedDays ? `${scope} (desde o 1.º registo)` : undefined;
  const earlyOpts = { count: closedN, where: earlyWhere };
  const verdict = earlyIsVerdict ? earlyVerdict(cal, earlyOpts) : view.verdict;

  /* ── ▲/▼ face ao anterior equivalente e fechado (R5) ── */
  const d = view.delta;
  const showDeltas = early === 'ok' && !!d;
  const notes = [];
  if (early === 'ok' && !d && !view.beforeData) {
    if (view.prevCoverage === 'none') notes.push(firstPeriodNote(kind));
    else if (view.prevCoverage === 'partial') {
      notes.push(`${cap(prevName)} começou antes do teu primeiro registo (${fmtRange(view.dataStartISO, view.dataStartISO)}). Não dá para comparar.`);
    }
  }
  if (kind !== 'semana' && view.weekly.weeks >= 1 && !view.beforeData) {
    notes.push(`A média por semana usa as semanas completas (seg–dom) que tocam o período (${view.weekly.range}).`);
  }
  notes.push('A carga é a de hoje (últimos 7 dias contra a média semanal dos últimos 28), não a do período.');

  const prevSummaryText = prevFull
    ? `${prevName}: ${prevFull.count > 0 ? `${corridas(prevFull.count)} · ${fmtNumber(prevFull.km, 1)} km` : 'sem corridas'}`
    : null;
  /* M2/R10 (2026-10-05): "cedo" e período sem corridas dizem ONDE há corridas e
     levam lá: o período anterior e, se nem esse tem, o tipo maior ("Ver o ano"). */
  const dataFb = view.fallbacks?.data || null;
  const emptyPeriod = cur.count === 0;
  const fbSummary = (fb) => (fb.type === 'prev' && prevSummaryText
    ? prevSummaryText
    : `${cap(fb.where)}: ${corridas(fb.count)} · ${fmtNumber(fb.km, 1)} km`);
  const previousLine = early === 'cedo'
    ? (dataFb
      ? { text: fbSummary(dataFb), ...fallbackAction(dataFb, cal) }
      : prevSummaryText ? { text: prevSummaryText, actionLabel: `Ver ${prevName}`, onAction: cal.prev } : undefined)
    : (emptyPeriod && dataFb ? { text: fbSummary(dataFb), ...fallbackAction(dataFb, cal) } : undefined);

  const deltas = showDeltas ? (
    <div data-testid="run-deltas" className="v2-evo-run-deltas">
      {(d.count.cur + d.count.prev > 0) && (
        <DeltaLine label="Corridas">
          <DeltaVsPrevious current={d.count.cur} previous={d.count.prev} previousLabel={d.label} better="none"
            unit={Math.abs(d.count.cur - d.count.prev) === 1 ? 'corrida' : 'corridas'} />
        </DeltaLine>
      )}
      {(d.km.cur + d.km.prev > 0) && (
        <DeltaLine label="Distância">
          <DeltaVsPrevious current={d.km.cur} previous={d.km.prev} previousLabel={d.label} better="none" decimals={1} unit="km" />
        </DeltaLine>
      )}
      {d.pace && (
        <DeltaLine label="Ritmo médio">
          <DeltaVsPrevious current={d.pace.cur} previous={d.pace.prev} previousLabel={d.label} better="down" unit="s/km" />
        </DeltaLine>
      )}
      {d.weekly && (
        <DeltaLine label="Média por semana">
          <DeltaVsPrevious current={d.weekly.cur} previous={d.weekly.prev} previousLabel={d.label} better="none" decimals={1} unit="km" />
        </DeltaLine>
      )}
    </div>
  ) : null;

  /* ── "A começar": nenhum dia fechado — resumo vazio e o do período anterior. ── */
  const todayKm = view.todayRuns?.km || 0;
  const startedText = view.todayRuns?.count > 0
    ? `Os dias contam quando acabarem. Hoje já registaste ${todayKm > 0 ? `${fmtNumber(todayKm, 1)} km` : corridas(view.todayRuns.count)}.`
    : 'Os dias contam quando acabarem.';
  const prevPeriodSummary = prevFull
    ? `${cap(view.prevLabel.title)} (${view.prevLabel.range}): ${prevFull.count > 0 ? `${corridas(prevFull.count)} · ${fmtNumber(prevFull.km, 1)} km` : 'sem corridas'}`
    : undefined;

  const navigator = <PeriodNav cal={cal} module="corrida" closedDays={closedN} dataStartISO={view.dataStartISO} />;
  // A carga (KPI e barra da semana em curso) é a de hoje e inclui as corridas de hoje (R1,
  // número da Carol): a nota não pode dizer que hoje não entra em nada.
  const today = <TodayExcludedNote period={period} text={`${TODAY_EXCLUDED.replace(/\.$/, '')} do período (${advanced ? 'a carga e os recordes já o incluem' : 'os recordes já o incluem'}); aparece amanhã.`} />;

  /* ── Os blocos de fora do período: ACWR (hoje, 12 semanas), VDOT e recordes (de sempre). ── */
  const vdotCompare = view.vdotCompare
    ? { current: view.vdotCompare.current, previous: view.vdotCompare.previous, previousLabel: view.vdotCompare.previousLabel, currentWhere: view.vdotCompare.currentWhere }
    : null;

  const renderBucket = ({ km, best, inPeriod }) => {
    const label = `≈${km} km`;
    if (!best) {
      return (
        <li key={km} className="v2-evo-run-row">
          <p className="v2-evo-run-k v2-num">{label}</p>
          <p className="v2-evo-run-meta">Sem dados</p>
        </li>
      );
    }
    return (
      <li key={km} className="v2-evo-run-row">
        <div className="min-w-0">
          <p className="v2-evo-run-k v2-num">{label}</p>
          <p className="v2-evo-run-meta">
            {formatDatePT(best.date)}
            {best.source === 'run' && best.runCount > 0 && (
              <> · de {best.runCount} corrida{best.runCount > 1 ? 's' : ''} nesta distância</>
            )}
            {best.source === 'split' && (
              <span className="v2-evo-run-tag">parcial</span>
            )}
            {inPeriod && (
              <span data-testid="recorde-no-periodo" className="v2-evo-run-in">· neste período</span>
            )}
          </p>
        </div>
        <p className="v2-evo-run-pace v2-num">{paceLabel(best.pace)}</p>
      </li>
    );
  };

  const independent = (
    <>
      {/* Método, num detalhe fechado (5.ª crítica, P2). */}
      <details className="v2-metodo v2-evo-run-apart">
        <summary>O que não segue o período</summary>
        <p data-testid="fora-do-periodo" className="v2-evo-run-note">
          {advanced ? 'A carga das últimas 12 semanas, a forma atual e os recordes de sempre' : 'A forma atual e os recordes de sempre'} não seguem o período escolhido. Só a comparação da forma e a marca «neste período» dos recordes o usam.
        </p>
      </details>
      {advanced && <ACWRChart weeklyData={view.weeklyAcwr} acwr={view.acwr} />}

      {view.vdotTrend.length > 0 && (
        <RacePredictionChart
          vdotTrend={view.vdotTrend}
          prediction={view.racePrediction}
          compare={vdotCompare}
          compareNote={view.vdotNote}
        />
      )}

      {/* Recordes: de sempre, dentro e fora do período (R9 + 2026-10-04) */}
      <section className="v2-evo-run-sec" aria-label="Melhor ritmo de sempre">
        <h2 className="v2-evo-run-t">Melhor ritmo de sempre</h2>
        <ul className="v2-evo-run-list">
          {view.records.map(renderBucket)}
        </ul>
        {/* Como se conta, num detalhe fechado (5.ª crítica, P2). R9: o intervalo real de cada
            escalão (bestPace.ts, DISTANCE_RANGES). */}
        <details className="v2-metodo">
          <summary>Como se conta</summary>
          <p data-testid="recordes-de-sempre" className="v2-evo-run-note">
            De sempre, hoje incluído: entre todas as tuas corridas, não só as deste período.
          </p>
          <p data-testid="recordes-intervalos" className="v2-evo-run-note">{BEST_PACE_LEGEND}</p>
        </details>
      </section>
    </>
  );

  /* ── "A começar" (segunda-feira, dia 1): sem gráficos nem médias de 0 dias. ── */
  if (early === 'a_comecar') {
    return (
      <div className="v2-evo-run fade-in">
        <PeriodHeader tab="corrida" options={CORRIDA} cal={cal} navigator="none" />
        <PeriodSummary
          todayNote={today}
          module="corrida"
          navigator={navigator}
          rows={rows}
          averageLabel={averageLabel}
          countLabel={null}
          notes={[notes[notes.length - 1]]}
        />
        <EarlyPeriodState
          state="a_comecar"
          kind={kind}
          module="corrida"
          title={view.firstDay ? 'Os teus registos começam hoje' : undefined}
          text={startedText}
          onViewPrevious={view.prevCoverage === 'none' ? undefined : cal.prev}
          previousSummary={prevPeriodSummary}
          {...(dataFb?.type === 'kind' ? fallbackAction(dataFb, cal) : {})}
        />
        <WalksNote walks={view.walks} />
        {independent}
      </div>
    );
  }

  /* ── Período sem corridas (ou anterior ao 1.º registo): o texto diz-o e o resto
     (carga, VDOT, recordes) não se esconde. ── */
  const wm = view.watch;
  const showWatch = !emptyPeriod && wm.hasAny;

  return (
    <div className="v2-evo-run fade-in">
      <PeriodHeader tab="corrida" options={CORRIDA} cal={cal} navigator="none" />

      <PeriodSummary
        todayNote={today}
        module="corrida"
        navigator={navigator}
        verdict={verdict}
        rows={rows}
        averageLabel={averageLabel}
        countLabel={null}
        previous={previousLine}
        notes={notes}
      >
        {deltas}
      </PeriodSummary>

      {early === 'cedo' && !earlyIsVerdict && !semRepetir && (
        <EarlyPeriodState state="cedo" cal={cal} module="corrida" earlyText={earlyVerdict(cal, earlyOpts).text} />
      )}

      <WalksNote walks={view.walks} />

      {emptyPeriod && semRepetir ? (
        view.lastRunDate ? <p className="text-[13px] text-[var(--text-2)]" data-testid="run-last-date">A última foi a {fmtDatePt(view.lastRunDate)}.</p> : null
      ) : emptyPeriod ? (
        <EmptyModuleState
          tone="run"
          icon={<RunIcon className="w-[22px] h-[22px]" />}
          title={view.beforeData ? 'Antes do teu primeiro registo' : `Sem corridas ${scope}`}
          actionLabel={period.isCurrent ? 'Registar corrida' : undefined}
          onAction={period.isCurrent ? () => setOpenCreationMode('run') : undefined}
        >
          {view.beforeData
            ? `A tua primeira corrida registada é de ${fmtDatePt(view.dataStartISO) || fmtRange(view.dataStartISO, view.dataStartISO)}.`
            : (view.lastRunDate ? `A última foi a ${fmtDatePt(view.lastRunDate)}.` : 'Ainda não registaste corridas antes deste período.')}
        </EmptyModuleState>
      ) : (
        <>
          {/* 7. Distância — o mesmo intervalo dos KPIs (R5): dias fechados do
              período, por dia em Semana/Mês e por semana em Trimestre/Ano. */}
          {chartData && (
            <ChartFrame
              ready={barsReady}
              label={bars.unit === 'day' ? 'Distância por dia' : 'Distância por semana'}
              hint={cal.label?.title}
              value={heroShown ? undefined : fmtNumber(bars.total, 1)}
              unit={heroShown ? undefined : 'km no período'}
              valueColor="var(--v2-ink)"
              delta={heroShown ? undefined : { text: corridas(cur.count), tone: 'neutral' }}
              /* Sem os extremos por baixo: «0 km» e o máximo ficavam sob as datas e liam-se como o
                 eixo do tempo (8.ª crítica). O máximo vai na legenda. */
              legend={[{ label: `${bars.unit === 'day' ? 'Distância diária' : 'Distância semanal'}, máximo ${fmtNumber(bars.max, 1)} km`, color: 'var(--run)' }]}
              height={176}
              explain={{
                title: bars.unit === 'day' ? 'Distância por dia' : 'Distância por semana',
                period: cal.label?.title || null,
                series: [{ label: bars.unit === 'day' ? 'Distância diária' : 'Distância semanal', unit: 'km', values: bars.values, decimals: 1 }],
                note: `Total do período: ${fmtNumber(bars.total, 1)} km em ${corridas(cur.count)}.`,
              }}
              method={bars.unit === 'week' && bars.counts.some((c) => c < 7)
                ? <p data-testid="semanas-parciais" style={{ margin: 0 }}>As semanas com menos de 7 dias estão só parcialmente dentro do período. O total é a soma das barras.</p>
                : undefined}
            >
              <Bar data={chartData} options={chartOptions} updateMode="period" aria-label={`${bars.unit === 'day' ? 'Distância por dia' : 'Distância por semana'}: ${fmtNumber(bars.total, 1)} km em ${corridas(cur.count)}, no máximo ${fmtNumber(bars.max, 1)} km.`} />
            </ChartFrame>
          )}

          {/* Intensidade: só com corridas com zonas que cheguem (R6). R2 (2026-10-05):
              "0 neste período" não é "0 de sempre" — quem já teve zonas lê a última e
              o botão para o período onde há as 3 que chegam. */}
          {!advanced ? null : view.zoneRuns >= MIN_RUNS_FOR_ZONES ? (
            <IntensityDonut
              distribution={view.distribution}
              hint={`${view.zoneRuns} de ${cur.count} corridas com zonas ${scope}`}
            />
          ) : (
            <MinDataNote
              module="corrida"
              text={hrGateText({
                what: 'Distribuição de intensidade',
                needs: `corridas com zonas de frequência cardíaca`,
                none: 'Regista corridas com zonas de frequência cardíaca (do relógio ou da app) para veres a distribuição de intensidade.',
                min: MIN_RUNS_FOR_ZONES,
                have: view.zoneRuns,
                ever: view.zonesEver,
                fb: view.fallbacks?.zones,
                scope,
              })}
              {...fallbackAction(view.fallbacks?.zones, cal)}
            />
          )}

          {!advanced ? null : view.scatter.length >= MIN_RUNS_FOR_EFFICIENCY ? (
            <ScatterTrendChart data={view.scatter} scope={scope} />
          ) : (
            <MinDataNote
              module="corrida"
              text={hrGateText({
                what: 'Eficiência aeróbica',
                needs: 'corridas com frequência cardíaca média',
                none: 'Regista corridas com frequência cardíaca média para veres a eficiência aeróbica.',
                min: MIN_RUNS_FOR_EFFICIENCY,
                have: view.scatter.length,
                ever: view.hrEver,
                fb: view.fallbacks?.efficiency,
                scope,
              })}
              {...fallbackAction(view.fallbacks?.efficiency, cal)}
            />
          )}

          {/* 9. Relógio: cada métrica diz em quantas corridas existe. */}
          {showWatch && (
            <section className="v2-evo-run-sec" data-testid="relogio" aria-label="Desnível, calorias e cadência">
              <div className="v2-evo-run-head">
                <h2 className="v2-evo-run-t">
                  <Mountain size={16} className="v2-evo-run-ic" aria-hidden="true" /> Subida, calorias e cadência
                </h2>
                {/* Minúscula como a pista dos outros cartões ("setembro 2026"). */}
                <p data-testid="relogio-periodo" className="v2-evo-run-hint">
                  {cal.label?.title}
                </p>
              </div>
              {/* 2026-10-04: valor em falta é «—», como no resto da app (era «-»). */}
              <div className="v2-evo-run-three">
                {[
                  { k: 'elev', v: wm.elevation != null ? fmtNumber(wm.elevation, 0) : '—', l: 'Subida total (m)', n: wm.nElevation },
                  { k: 'cal', v: wm.calories != null ? fmtNumber(wm.calories, 0) : '—', l: 'Calorias', n: wm.nCalories },
                  { k: 'cad', v: wm.avgCadence != null ? fmtNumber(wm.avgCadence, 0) : '—', l: 'Cadência (spm)', n: wm.nCadence },
                ].map((m) => (
                  <div key={m.k}>
                    <b className="v2-num">{m.v}</b>
                    <span>{m.l}</span>
                    <small data-testid={`relogio-${m.k}-n`}>
                      {m.n > 0 ? `${m.n} de ${corridas(wm.total)}` : 'sem dados'}
                    </small>
                  </div>
                ))}
              </div>
              {wm.nCadence > 0 && (
                <p data-testid="relogio-cadencia-nota" className="v2-evo-run-note">
                  {wm.cadenceWeighted
                    ? 'Cadência: média ponderada pelo tempo das corridas com dados.'
                    : 'Cadência (média simples): nenhuma das corridas com cadência tem tempo registado.'}
                </p>
              )}
            </section>
          )}
        </>
      )}

      {independent}

    </div>
  );
}
