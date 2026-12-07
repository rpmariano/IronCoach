import React, { useMemo } from 'react';
import { Line } from 'react-chartjs-2';
import ChartJS from '../../lib/chartSetup';
import MetricInfo from './MetricInfo';
import ChartFrame from './ChartFrame';
import { fmtNumber } from '../../utils/dashboardVerdicts';
import { useAppStore, sliceReady } from '../../store';
import { chartGrid, chartTooltip, chartAccent, chartAccentHex } from '../../utils/chartTheme';
import { useUiTheme } from '../../utils/uiTheme';

/* Ponto 6 do redesenho:
   - A legenda do Chart.js (desenhada na tela) e os ticks com callback
     `${v} kg` saem; passam a HTML no ChartFrame.
   - Paleta: era verde esmeralda (#10b981) e rosa-vermelho (#f43f5e) — o
     verde é "dentro do alvo" e não uma série. Passa às cores do mock
     "Dashboard · Corpo": massa gorda no rosa do corpo (--body), massa magra
     no violeta (--nutrition), exatamente como a barra de composição do mock
     ("Gordura 11,5%" rosa, "Músculo 54,8%" violeta). */

// As cores lidas do tema na hora de desenhar (eram #c77dff e #ff5fa8 fixos).
const magra = (alpha = 1) => chartAccent('--nutrition', alpha);
const gorda = (alpha = 1) => chartAccent('--body', alpha);

/* C3 (2026-10-04): só contam as avaliações com gordura medida. A fórmula
   (compositionTrend.ts) já as filtra; o filtro aqui é a rede para quem
   passe dados de outra origem — uma avaliação sem gordura dava "Massa
   gorda 0,0 kg" e "+14,0 kg de massa magra" (era o peso inteiro). Com
   menos de 2 não há evolução para desenhar: diz-se o que falta. */
const MIN_ASSESSMENTS = 2;

/* 2026-10-04 (F5, animação ao ficar visível): a revelação passou a ser do
   ChartFrame (observa a própria área e só monta o canvas com o separador
   assente). Aqui ficam só `data` e `options` ESTÁVEIS — cada referência nova
   faz o react-chartjs-2 chamar chart.update(), e um update a meio da entrada
   (ou fora do ecrã) estraga o movimento. A linha não define `animation`: vale
   o default global (700 ms; `false` com reduced-motion). */
const EMPTY_DATA = { dates: [], fatMassKg: [], leanMassKg: [] };

/* Eixo temporal real (2026-10-04, fase 5 do Corpo — plano §3): o x é o dia
   (dias desde 1970, eixo linear) e não o índice da avaliação. Duas
   avaliações a uma semana e duas a três meses ficavam à mesma distância, e a
   inclinação da área mentia sobre o ritmo. Com `start`/`end` (ISO) o eixo vai
   do 1.º ao último dia do período mostrado. */
const DAY_MS = 86400000;
const dayNumber = (iso) => Math.round(Date.parse(`${String(iso).slice(0, 10)}T00:00:00Z`) / DAY_MS);
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const fmtDay = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  return m ? `${Number(m[3])} ${MESES[Number(m[2]) - 1]} ${m[1]}` : '';
};
// A fatia que o gráfico lê; o Dashboard já a segura pelo separador, isto cobre o uso fora dele.
const SLICES = ['body'];

/* `emptyText` (2026-10-04, revisão do Corpo): o rodapé quando não há
   evolução para desenhar, para quem fala de um período FECHADO — o
   "Ainda não há… neste período" não serve para setembro. */
/* `emptyAction` (2026-10-05, auditoria dos limiares C4): { label, onClick } —
   o botão "Ver trimestre ›" ao lado do rodapé quando não há evolução neste
   período mas há num maior. Dizer só "precisa de 2" deixava o atleta sem saber
   que os dados existem (é a queixa "no Ano já aparecem"). Alvo de 44 px. */
export default function StackedAreaChart({ data = EMPTY_DATA, className = '', start = null, end = null, hint: hintProp, emptyText = null, emptyAction = null }) {
  const ready = useAppStore((st) => sliceReady(st, SLICES));

  // Uma só passagem, só quando `data` muda (o compositionData do Corpo já é memoizado).
  const { dates, lean, fat } = useMemo(() => {
    const rawDates = data.dates || [];
    const rawLean = data.leanMassKg || [];
    const rawFat = data.fatMassKg || [];
    const valid = rawDates
      .map((d, i) => ({ d, l: Number(rawLean[i]), f: Number(rawFat[i]) }))
      .filter(p => isFinite(p.l) && isFinite(p.f) && p.f > 0 && p.l > 0);
    return { dates: valid.map(p => p.d), lean: valid.map(p => p.l), fat: valid.map(p => p.f) };
  }, [data]);
  const n = dates.length;
  const canDraw = n >= MIN_ASSESSMENTS;

  const lastLean = lean.length ? Number(lean[lean.length - 1]) : 0;
  const lastFat = fat.length ? Number(fat[fat.length - 1]) : 0;
  const total = lastLean + lastFat;

  const firstLean = lean.length ? Number(lean[0]) : 0;
  const leanDelta = lean.length >= 2 ? lastLean - firstLean : null;

  // As cores saem do tema: ao trocar de tema, o gráfico refaz-se.
  const uiTheme = useUiTheme();
  const chartData = useMemo(() => ({
    // Pontos {x: dia, y} — o eixo x não escreve nada (as datas estão no tooltip).
    datasets: [
      {
        label: 'Massa magra',
        data: lean.map((y, i) => ({ x: dayNumber(dates[i]), y })),
        borderColor: magra(),
        backgroundColor: magra(0.18),
        pointBackgroundColor: magra(),
        pointBorderColor: chartAccentHex('--v2-panel'),
        pointRadius: 3,
        pointHoverRadius: 6,
        fill: 'origin',
        tension: 0.2,
      },
      {
        label: 'Massa gorda',
        data: fat.map((y, i) => ({ x: dayNumber(dates[i]), y })),
        borderColor: gorda(),
        backgroundColor: gorda(0.18),
        pointBackgroundColor: gorda(),
        pointBorderColor: chartAccentHex('--v2-panel'),
        pointRadius: 3,
        pointHoverRadius: 6,
        fill: '-1',
        tension: 0.2,
      }
    ]
  }), [dates, lean, fat, uiTheme]);

  const options = useMemo(() => ({
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      tooltip: {
        ...chartTooltip(),
        padding: 12,
        mode: 'index',
        intersect: false,
        callbacks: {
          title: (items) => fmtDay(dates[items?.[0]?.dataIndex]),
          label: (context) => ` ${context.dataset.label}: ${fmtNumber(context.raw?.y, 1)} kg`,
          footer: (items) => `Total: ${fmtNumber(items.reduce((s, i) => s + Number(i.raw?.y || 0), 0), 1)} kg`
        }
      }
    },
    scales: {
      x: {
        type: 'linear',
        min: start ? dayNumber(start) : undefined,
        max: end ? dayNumber(end) : undefined,
        grid: { display: false },
        ticks: { display: false },
        border: { display: false },
      },
      y: {
        stacked: true,
        beginAtZero: true,
        grid: { color: chartGrid() },
        ticks: { display: false },
        border: { display: false },
      }
    },
    interaction: { mode: 'nearest', axis: 'x', intersect: false }
  }), [dates, start, end, uiTheme]);

  return (
    <ChartFrame
      ready={ready}
      className={className}
      label="Composição corporal"
      info={<MetricInfo text="O peso na balança engana. Este gráfico permite-te ver de que é realmente feito o teu corpo. Se a linha global descer mas a área violeta se mantiver igual, excelente: perdeste peso queimando apenas massa gorda enquanto seguraste a massa magra!" />}
      hint={hintProp ?? (n > 0 ? `${n} ${n === 1 ? 'avaliação' : 'avaliações'}` : undefined)}
      value={total > 0 ? fmtNumber(total, 1) : '—'}
      unit="kg"
      explain={n ? {
        title: 'Composição corporal',
        period: `${n} ${n === 1 ? 'avaliação' : 'avaliações'}`,
        series: [
          { label: 'Massa magra', unit: 'kg', values: lean, decimals: 1 },
          { label: 'Massa gorda', unit: 'kg', values: fat, decimals: 1 },
        ],
      } : undefined}
      delta={canDraw && leanDelta !== null && Math.abs(leanDelta) >= 0.1
        ? { text: `${leanDelta > 0 ? '+' : '−'}${fmtNumber(Math.abs(leanDelta), 1)} kg de massa magra`, tone: leanDelta >= 0 ? 'ok' : 'warn' }
        : undefined}
      legend={n > 0 ? [
        { label: `Massa magra ${fmtNumber(lastLean, 1)} kg`, color: 'var(--nutrition)' },
        { label: `Massa gorda ${fmtNumber(lastFat, 1)} kg`, color: 'var(--body)' },
      ] : []}
      height={canDraw ? 200 : 0}
      footer={canDraw
        ? undefined
        : (
          <>
            {emptyText
              ? emptyText
              : n === 1
                ? 'Preciso de 2 avaliações com gordura medida para mostrar a evolução. Tens 1.'
                : 'Ainda não há avaliações com gordura medida neste período.'}
            {emptyAction?.label && typeof emptyAction.onClick === 'function' && (
              <>
                {' '}
                <button
                  type="button"
                  onClick={emptyAction.onClick}
                  data-testid="composition-wider"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    minHeight: 'var(--tap)',
                    margin: '-14px 0',
                    padding: 0,
                    border: 0,
                    background: 'transparent',
                    color: 'var(--body)',
                    fontSize: 'inherit',
                    fontWeight: 700,
                  }}
                >
                  {emptyAction.label}
                  <span aria-hidden="true">&nbsp;›</span>
                </button>
              </>
            )}
          </>
        )}
    >
      {canDraw ? <Line data={chartData} options={options} updateMode="period" /> : null}
    </ChartFrame>
  );
}
