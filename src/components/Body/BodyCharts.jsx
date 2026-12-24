import React, { useMemo } from 'react';
import { Line } from 'react-chartjs-2';
import '../../lib/chartSetup';
import ChartFrame from '../BI/ChartFrame';
import MetricInfo from '../BI/MetricInfo';
import { fmtNumber } from '../../utils/verdicts/shared';
import { fmtMetric, fmtMetricValue, fmtSigned, fmtDayShort } from '../../utils/body';
import { plural } from '../BI/period';
import { WEIGHT_TREND_MIN_POINTS, WEIGHT_TREND_MIN_SPAN_DAYS } from '@formulas/weightTrend.ts';
import { chartAccent, chartAccentHex, chartGrid, chartInk } from '../../utils/chartTheme';

/**
 * Gráficos do Corpo por período (2026-10-04, fase 5 — plano §3 Corpo, D5).
 *
 * - EIXO TEMPORAL REAL: o x é o dia (número de dias desde 1970, eixo linear),
 *   não o índice da leitura. Antes, duas pesagens a 3 dias e duas a 3 meses
 *   ficavam à mesma distância e a linha parecia um ritmo que não existia. O
 *   eixo vai do 1.º ao último dia do período: vê-se onde caem as leituras.
 * - O gráfico "Peso" duplicado sai (D5): com a métrica Peso escolhida mostra-
 *   se só a tendência (pesagens + linha). As outras métricas têm o seu.
 * - Um só "peso atual": o número grande é a última PESAGEM do período, com
 *   data — nunca o último ponto da EWMA (que é outro número).
 * - Ritmo semanal só com dados que cheguem (weightTrend.ts, C1/C2);
 *   "estável" em texto quando |ritmo| < 0,05 kg/semana; perigo só para PERDA
 *   rápida (assessWeightLossRate, % do peso por nível), nunca para ganho.
 *
 * 2026-10-04, revisão do Corpo:
 * - O ritmo e a linha vêm do histórico até à última pesagem do período (a
 *   vista corta a linha ao período).
 * - 2026-10-05: sem tendência, a linha passa a tracejada ("estimativa") e o
 *   rodapé diz só a regra; o que falta em concreto é do veredicto.
 * - Perigo só com a última pesagem recente (`weight.recent`), como o veredicto.
 * - No período em curso o eixo vai até hoje (`end` = vista.axisEnd).
 *
 * `data`/`options` estáveis (F5): as opções saem de um cache por intervalo e
 * os dados de useMemo — cada referência nova faz chart.update().
 */

const DAY_MS = 86400000;
export const dayNumber = (iso) => Math.round(Date.parse(`${String(iso).slice(0, 10)}T00:00:00Z`) / DAY_MS);

const OPTIONS_CACHE = new Map();
/** Opções de linha com eixo x temporal de `start` a `end` (ISO), estáveis por intervalo. */
/* `yRange` [min, max]: a escala vertical vai exatamente de um ao outro, os mesmos valores dos rótulos ao lado
   (20.ª crítica, P2: com o «grace» e os limites redondos do Chart.js, a escala real era 74,0–75,6 e os rótulos
   diziam 74,2–75,0; o ponto de 74,4 aparecia a meio). A margem de cima e de baixo, para a linha e os pontos
   não ficarem cortados, é do desenho (layout.padding), e não da escala. */
export function timeAxisOptions(start, end, yRange = null) {
  const fixed = Array.isArray(yRange) && Number.isFinite(yRange[0]) && Number.isFinite(yRange[1]) && yRange[1] > yRange[0];
  const key = `${start}|${end}|${chartGrid()}|${fixed ? yRange.join(',') : ''}`; // o tema muda a grelha: opções novas
  let o = OPTIONS_CACHE.get(key);
  if (o) return o;
  o = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { display: false }, tooltip: { enabled: false } },
    /* E a margem chega aos pontos (revisão do bloco B, E): com min/max fixos, o Chart.js corta os datasets à
       área do gráfico, e um ponto no mínimo ou no máximo ficava cortado a meio. Em cima e em baixo deixa-os
       passar até à margem; dos lados fica como estava (a média móvel pode vir de antes do período). */
    ...(fixed ? {
      layout: { padding: { top: 8, bottom: 8 } },
      datasets: { line: { clip: { top: 8, bottom: 8, left: start ? 0 : 8, right: end ? 0 : 8 } } },
    } : {}),
    scales: {
      y: fixed
        ? { min: yRange[0], max: yRange[1], grid: { color: chartGrid() }, ticks: { display: false }, border: { display: false } }
        : { beginAtZero: false, grace: '5%', grid: { color: chartGrid() }, ticks: { display: false }, border: { display: false } },
      x: {
        type: 'linear',
        min: start ? dayNumber(start) : undefined,
        max: end ? dayNumber(end) : undefined,
        grid: { display: false },
        ticks: { display: false },
        border: { display: false },
      },
    },
  };
  if (OPTIONS_CACHE.size > 40) OPTIONS_CACHE.clear();
  OPTIONS_CACHE.set(key, o);
  return o;
}

const TONE = { good: 'ok', bad: 'warn', neutral: 'neutral' };

/* As cores das métricas pelo tema (Design v2, 2026-12-07): utils/body.js guarda o hex de recurso
   de cada métrica (rosa = --body para o peso e a gordura, violeta = --nutrition para a massa magra);
   o canvas recebe o valor do token no tema ativo, e o HTML (legenda) o var() do token. */
const TOKEN_RE = /^var\((--[\w-]+)\)$/;
const tokenOf = (metric) => TOKEN_RE.exec(String(metric?.color || ''))?.[1] || '--body';
export const metricVar = (metric) => `var(${tokenOf(metric)})`;
export const metricHex = (metric) => chartAccentHex(tokenOf(metric));

/** Gráfico de uma métrica (não o peso) no período. `row` é a linha da vista. */
export function BodyMetricChart({ metric, row, period, prevName, todayISO, end, toToday = false }) {
  const series = row?.series || [];
  const n = series.length;
  const last = n ? series[n - 1] : null;

  // Strings estáveis: só mudam com o tema, e aí o gráfico tem de se redesenhar.
  const stroke = metricHex(metric);
  const fill = chartAccent(tokenOf(metric), 0.15);
  const data = useMemo(() => ({
    datasets: [{
      label: `${metric.label}${metric.unit ? ` (${metric.unit})` : ''}`,
      data: series.map((p) => ({ x: dayNumber(p.date), y: p.value })),
      borderColor: stroke,
      backgroundColor: fill,
      pointBackgroundColor: stroke,
      pointRadius: n > 20 ? 2 : 5,
      pointHoverRadius: 7,
      borderWidth: 2.5,
      tension: 0.25,
      fill: true,
    }],
  }), [series, metric, n, stroke, fill]);

  const vals = series.map((p) => p.value);
  const cmp = row?.cmp;
  let delta;
  if (cmp && cmp.direction !== 'flat') delta = { text: `${fmtSigned(metric, cmp.diff)} vs ${prevName}`, tone: TONE[cmp.tone] || 'neutral' };
  else if (cmp) delta = { text: `= igual a ${prevName}`, tone: 'neutral' };

  const hintParts = [`${n} ${plural(n, 'leitura', 'leituras')}`];
  if (row?.goal != null) hintParts.push(`objetivo ${fmtMetric(metric, row.goal)}`);
  if (toToday) hintParts.push('até hoje');

  let footer;
  if (!n) {
    footer = row?.lastBefore
      ? `Sem leituras desta métrica neste período. A última é de ${fmtDayShort(row.lastBefore.date, todayISO)} (${fmtMetric(metric, row.lastBefore.value)}).`
      : 'Sem leituras desta métrica neste período.';
  } else {
    footer = `Última leitura a ${fmtDayShort(last.date, todayISO)}.`;
  }

  return (
    <ChartFrame
      label={metric.label}
      explain={n ? {
        title: metric.label,
        period: hintParts.join(' · '),
        series: [{ label: metric.label, unit: metric.unit, values: vals }],
      } : undefined}
      hint={hintParts.join(' · ')}
      value={last ? fmtMetricValue(metric, last.value) : '—'}
      unit={metric.unit || undefined}
      valueColor={metricVar(metric)}
      delta={delta}
      // Os valores na vertical e as datas do período em baixo (19.ª crítica, P1: liam-se ao contrário).
      valueAxis={vals.length > 1 ? { min: fmtMetric(metric, Math.min(...vals)), max: fmtMetric(metric, Math.max(...vals)) } : undefined}
      axis={n ? { min: fmtDayShort(period.start, todayISO), max: fmtDayShort(end || period.end, todayISO) } : undefined}
      legend={[{ label: metric.label, color: metricVar(metric), shape: 'line' }]}
      height={n ? 192 : 0}
      footer={footer}
    >
      {n ? <Line data={data} options={timeAxisOptions(period.start, end || period.end, vals.length > 1 ? [Math.min(...vals), Math.max(...vals)] : null)} updateMode="period" /> : null}
    </ChartFrame>
  );
}

/**
 * O rodapé do gráfico de peso sem tendência (2026-10-05, auditoria dos
 * limiares C2): só a REGRA — que pesagens contam e quantas são precisas. O que
 * falta em concreto ("preciso de mais duas até 4 out") é do veredicto; antes
 * as duas frases diziam a mesma falta com palavras diferentes. Diz que as de
 * antes do período contam: é isso que faz a regra caber numa semana.
 */
export function weightRuleText(estimate = null) {
  const regra = `A tendência usa as pesagens das duas semanas até à última, também as de antes do período, e precisa de ${WEIGHT_TREND_MIN_POINTS} espalhadas por pelo menos ${WEIGHT_TREND_MIN_SPAN_DAYS} dias.`;
  return estimate ? `${regra} Até lá, a linha tracejada liga só a primeira à última pesagem do período.` : regra;
}

/** O texto e o tom do ritmo semanal (null sem dados que cheguem). */
export function weightRateDelta(weight, { isCurrent = true } = {}) {
  if (!weight?.sufficient || weight.rate == null) return null;
  if (weight.stable) return { text: 'estável', tone: 'neutral' };
  const r = weight.rate;
  const tooFast = !!weight.loss?.isTooFast; // só existe para PERDA
  return {
    text: `${r > 0 ? '+' : '−'}${fmtNumber(Math.abs(r), 1)} kg/semana`,
    // Num período fechado, ou com a última pesagem velha, é história: aviso,
    // não perigo (o veredicto faz o mesmo).
    tone: tooFast ? (isCurrent && weight.recent !== false ? 'danger' : 'warn') : 'neutral',
  };
}

// Referências estáveis (F5): um `[]` novo a cada render mudava `data` e fazia chart.update().
const NO_POINTS = [];

/**
 * Tendência de peso do período (2026-10-05, revisão):
 * - Com tendência (≥3 pesagens em ≥10 dias, weightTrend `sufficient`): a
 *   linha cheia — EWMA com ≥5 pesagens no total, senão as pesagens ligadas.
 * - Sem tendência, com 2+ pesagens no período: só uma reta TRACEJADA da 1.ª à
 *   última, com a legenda "Estimativa · 2 pesagens". Antes desenhava-se a
 *   linha cheia ao lado de "preciso de três pesagens": o gráfico afirmava
 *   uma direção que o texto dizia não haver.
 * - Uma pesagem: um ponto, sem linha nenhuma.
 */
export function WeightTrendChart({ weight, period, todayISO, end, toToday = false }) {
  const trend = weight?.trend;
  const points = weight?.points || NO_POINTS;
  const sufficient = !!weight?.sufficient;
  const ewma = sufficient && !!trend?.isEWMASmoothing;
  const estimate = sufficient ? null : weight?.estimate || null;
  const line = sufficient ? (weight?.line || trend?.movingAverage || NO_POINTS) : NO_POINTS;

  // As cores do canvas pelo tema (o canvas não resolve var()): --body e a tinta a 40%.
  const pink = chartAccentHex('--body');
  const dots = chartInk(0.4);
  const data = useMemo(() => {
    const lineData = estimate
      ? [estimate.first, estimate.last].map((p) => ({ x: dayNumber(p.date), y: p.weight }))
      : line.map((p) => ({ x: dayNumber(p.date), y: p.weight }));
    return {
      datasets: [
        {
          label: estimate ? 'Estimativa' : ewma ? 'Tendência (EWMA)' : 'Evolução',
          data: lineData,
          borderColor: pink,
          borderWidth: estimate ? 2 : 3,
          borderDash: estimate ? [6, 5] : undefined,
          pointRadius: 0,
          tension: estimate ? 0 : 0.4,
          fill: false,
        },
        {
          label: 'Pesagens',
          data: points.map((p) => ({ x: dayNumber(p.date), y: p.weight })),
          borderColor: 'transparent',
          backgroundColor: dots,
          pointBackgroundColor: dots,
          pointRadius: 4,
          borderWidth: 0,
          tension: 0,
          fill: false,
          showLine: false,
        },
      ],
    };
  }, [line, points, ewma, estimate, pink, dots]);

  const raw = points.map((p) => p.weight);
  // A escala e os rótulos: tudo o que se desenha, os pontos e a linha (a média móvel pode vir de antes do período).
  const plotted = [...raw, ...data.datasets[0].data.map((p) => p.y)].filter(Number.isFinite);
  const yLo = plotted.length ? Math.min(...plotted) : null;
  const yHi = plotted.length ? Math.max(...plotted) : null;
  const latest = weight?.latest;
  const delta = weightRateDelta(weight, { isCurrent: period.isCurrent });

  let info;
  if (ewma) {
    info = 'O peso flutua todos os dias com a água, o sal e o glicogénio (vês isso nos pontos soltos). A linha é uma média móvel que ignora esse ruído e mostra a tendência. O número grande é a tua última pesagem.';
  } else if (sufficient) {
    /* C3 (2026-10-05): "a partir de 5 pesagens" lia-se como 5 NESTE período;
       a média móvel conta as pesagens de sempre. */
    info = 'As tuas pesagens neste período, espaçadas pelas datas reais e ligadas por uma linha. A média móvel, que tira o ruído de dia para dia, aparece quando tiveres 5 pesagens no total.';
  } else {
    info = `As tuas pesagens neste período, espaçadas pelas datas reais. Sem ${WEIGHT_TREND_MIN_POINTS} pesagens em pelo menos ${WEIGHT_TREND_MIN_SPAN_DAYS} dias não há tendência${estimate ? ': a linha tracejada é só uma estimativa entre a primeira e a última' : ''}.`;
  }

  const legend = [];
  if (estimate) legend.push({ label: `Estimativa · ${estimate.n} ${plural(estimate.n, 'pesagem', 'pesagens')}`, color: 'var(--body)', shape: 'dash' });
  else if (line.length) legend.push({ label: ewma ? 'Tendência' : 'Evolução', color: 'var(--body)', shape: 'line' });
  legend.push({ label: 'Pesagens', color: dots });

  return (
    <ChartFrame
      label={ewma ? 'Tendência de peso' : 'Evolução de peso'}
      explain={raw.length ? {
        title: ewma ? 'Tendência de peso' : 'Evolução de peso',
        period: `${raw.length} ${plural(raw.length, 'pesagem', 'pesagens')}`,
        series: [{ label: 'Peso', unit: 'kg', values: raw, decimals: 1 }],
      } : undefined}
      info={<MetricInfo text={info} />}
      hint={`${raw.length} ${plural(raw.length, 'pesagem', 'pesagens')}${latest ? ` · última a ${fmtDayShort(latest.date, todayISO)}` : ''}${toToday ? ' · até hoje' : ''}`}
      value={latest ? fmtNumber(latest.weight, 1) : '—'}
      unit="kg"
      valueColor="var(--body)"
      delta={delta || undefined}
      footer={sufficient ? undefined : weightRuleText(estimate)}
      valueAxis={raw.length > 1
        ? { min: `${fmtNumber(yLo, 1)} kg`, max: `${fmtNumber(yHi, 1)} kg` }
        : undefined}
      axis={raw.length ? { min: fmtDayShort(period.start, todayISO), max: fmtDayShort(end || period.end, todayISO) } : undefined}
      legend={legend}
      height={192}
    >
      <Line data={data} options={timeAxisOptions(period.start, end || period.end, raw.length > 1 ? [yLo, yHi] : null)} updateMode="period" />
    </ChartFrame>
  );
}
