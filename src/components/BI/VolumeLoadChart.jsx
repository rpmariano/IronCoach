import React, { useMemo } from 'react';
import { v2DateTicks } from '../../utils/chartAxisV2';
import { Bar } from 'react-chartjs-2';
import ChartJS from '../../lib/chartSetup';
import MetricInfo from './MetricInfo';
import ChartFrame from './ChartFrame';
import { fmtNumber } from '../../utils/dashboardVerdicts';
import { barGrowAnimation } from '../../utils/introAnimations';
import useReducedMotion from '../../utils/useReducedMotion';
import { chartGrid, chartInk, chartTooltip, chartAccent } from '../../utils/chartTheme';
import { useUiTheme } from '../../utils/uiTheme';

/* Ponto 6 do redesenho:
   - O "Média 4s" era escrito com `ctx.fillText` em cima da tela. A linha
     tracejada fica (é forma), o texto sai e passa a item de legenda em HTML.
   - Os ticks dos dois eixos deixam de escrever; o valor da última semana é
     o número grande e os extremos vão para os cantos, em HTML.
   - A barra estava num gradiente âmbar (#d97706 → #f59e0b) apesar do
     comentário dizer --gym: o âmbar é da prova. Passa ao ardósia do
     ginásio, com as semanas antigas mais apagadas (tintas da cor do
     módulo, como no mock "Dashboard · Ginásio"). */

// A cor do ginásio, lida do tema (--gym) na hora de desenhar.
const gym = (alpha) => chartAccent('--gym', alpha);

/* 2026-10-04: a linha da média de 4 semanas é um plugin CONSTANTE que lê o
   valor das opções na hora de desenhar (`options.plugins.avgLine.value`). O
   react-chartjs-2 só entrega `plugins` ao `new Chart(...)` e nunca os
   atualiza; com o plugin a fechar sobre `avg4w` (useMemo [avg4w]) a linha
   ficava no valor da criação — e no carrossel o canvas já não remonta a cada
   reveal: ao passar de 'mes' para 'semana' a linha ficava desenhada sem
   legenda, e ao contrário nunca aparecia. As opções, essas, chegam ao
   gráfico (setOptions + update). */
const AVG_LINE_PLUGIN = {
  id: 'avgLine',
  afterDraw: (chart, _args, opts) => {
    const avg = opts?.value;
    if (avg == null || !isFinite(avg)) return;
    const { ctx, chartArea, scales } = chart;
    if (!chartArea || !scales?.y) return;
    const yPos = scales.y.getPixelForValue(avg);
    if (yPos > chartArea.bottom || yPos < chartArea.top) return;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(chartArea.left, yPos);
    ctx.lineTo(chartArea.right, yPos);
    ctx.lineWidth = 1;
    ctx.strokeStyle = chartInk(0.45);
    ctx.setLineDash([5, 5]);
    ctx.stroke();
    ctx.restore();
    // Sem rótulo: o "Média 4s" vive na legenda em HTML do ChartFrame.
  },
};
const PLUGINS = [AVG_LINE_PLUGIN];

/* G3/G4 + D5 (2026-10-04): o gráfico passa a semanas de CALENDÁRIO (seg–dom).
   Antes só havia barras das semanas com sessões: o "kg esta semana" era o da
   última semana COM treino (podia ser de há meses, G3), o delta comparava as
   duas últimas semanas com dados, e a "Média 4 semanas" não contava zeros nem
   excluía a semana parcial (G4). Agora:
   - `weeklyData` traz TODAS as semanas, com zeros explícitos;
   - a semana em curso vem `inProgress`: barra só em contorno ("em curso"),
     fora da média e do delta (ainda não acabou — e hoje nunca entra, R2);
   - a semana que começa antes do 1.º registo vem `partial`: aparece, mas não
     entra na média nem no delta (não se sabe o que houve antes);
   - o número grande é a última semana FECHADA, rotulada "semana de 21 set";
   - o delta é contra a semana fechada imediatamente anterior;
   - a média é das 4 últimas semanas fechadas, zeros incluídos.
   O ACWR do ginásio saiu do ecrã (D5, G5): com 2 sessões dava "Perigo". */

/** O que o gráfico diz de um conjunto de semanas — exportado para os testes. */
export function weeklyVolumeSummary(weeklyData = []) {
  const weeks = Array.isArray(weeklyData) ? weeklyData : [];
  /* 2026-10-05: `cut` = semana de um período passado que o fim do período
     corta ao meio; não é uma semana fechada dentro do período, por isso fica
     de fora do número grande, do delta e da média (como a em curso). */
  const closed = weeks.filter((w) => !w.inProgress && !w.cut);
  const last = closed.length ? closed[closed.length - 1] : null;
  const prev = closed.length > 1 ? closed[closed.length - 2] : null;
  // Só semanas observadas por inteiro entram na média e na comparação.
  const eligible = closed.filter((w) => !w.partial);
  const lastEligible = eligible.length ? eligible[eligible.length - 1] : null;
  const delta = last && prev && lastEligible === last && !prev.partial
    && Math.abs(Number(last.volumeLoad || 0) - Number(prev.volumeLoad || 0)) >= 1
    ? { diff: Number(last.volumeLoad || 0) - Number(prev.volumeLoad || 0), prevLabel: prev.weekLabel }
    : null;
  const avg4w = eligible.length >= 4
    ? eligible.slice(-4).reduce((s, w) => s + Number(w.volumeLoad || 0), 0) / 4
    : null;
  return {
    last,
    delta,
    avg4w,
    hasInProgress: weeks.some((w) => w.inProgress),
    hasCut: weeks.some((w) => w.cut),
    hasZeroWeek: closed.some((w) => !(Number(w.volumeLoad) > 0)),
  };
}

export default function VolumeLoadChart({ weeklyData = [], hint, ready, className = '' }) {
  /* 2026-10-04 (F5, plano §2.1): data, plugin e options estáveis — cada
     referência nova faz o react-chartjs-2 chamar chart.update(), que a meio de
     uma entrada a reaproveita e perde o escalonamento. A revelação (quando o
     gráfico aparece no ecrã) é da ChartFrame; aqui só se diz COMO as barras
     crescem. */
  const reduced = useReducedMotion();
  const values = useMemo(() => weeklyData.map(d => Number(d.volumeLoad || 0)), [weeklyData]);
  const maxVal = values.length ? Math.max(...values) : 0;
  const { last, delta: weekDelta, avg4w, hasInProgress, hasCut, hasZeroWeek } = useMemo(
    () => weeklyVolumeSummary(weeklyData),
    [weeklyData],
  );

  // As cores saem do tema: ao trocar de tema, o gráfico refaz-se.
  const uiTheme = useUiTheme();
  const data = useMemo(() => {
    /* 2026-10-05: as semanas fechadas têm todas a mesma tinta — o degradê "as
       antigas mais apagadas" fazia parecer que as semanas de um trimestre
       passado eram menos reais. Só a semana em curso e a cortada pelo fim do
       período (que não são factos fechados) ficam em contorno. */
    const open = (d) => d.inProgress || d.cut;
    return {
      labels: weeklyData.map(d => d.weekLabel),
      datasets: [
        {
          label: 'Peso levantado',
          data: values,
          backgroundColor: weeklyData.map((d) => (open(d)
            ? gym(0.12)
            : gym(0.85))),
          borderColor: weeklyData.map(() => gym(0.9)),
          borderWidth: weeklyData.map((d) => (open(d) ? 1.5 : 0)),
          borderSkipped: false,
          borderRadius: 6,
        },
      ],
    };
  }, [weeklyData, values, uiTheme]);

  const n = weeklyData.length;
  const options = useMemo(() => ({
    responsive: true,
    /* Ponto 9, animação 4: as barras crescem da base, da esquerda para a
       direita. Quando entra em cena é a ChartFrame que decide (stop → reset →
       update); com reduced-motion é `false` e o gráfico aparece logo. */
    animation: barGrowAnimation({ reduced, count: n }),
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      tooltip: {
        ...chartTooltip(),
        padding: 10,
        callbacks: {
          title: (items) => {
            const w = weeklyData[items?.[0]?.dataIndex];
            if (!w) return '';
            return `Semana de ${w.weekLabel}${w.inProgress ? ' · em curso' : w.cut ? ' · cortada no fim do período' : w.partial ? ' · início dos registos' : ''}`;
          },
          label: (ctx) => ` ${fmtNumber(ctx.raw, 0)} kg`,
        },
      },
      // Lido pelo AVG_LINE_PLUGIN a cada desenho (null = sem linha).
      avgLine: { value: avg4w },
    },
    scales: {
      // No v2, o eixo das datas curtas (utils/chartAxisV2.js); na v1, sem eixo, como sempre.
      x: { grid: { display: false }, ticks: v2DateTicks() || { display: false }, border: { display: false } },
      /* De 0 ao máximo, os valores dos rótulos ao lado (20.ª crítica, P2): o Chart.js arredondava o topo para
         cima, e a barra mais alta ficava abaixo do rótulo dela. */
      y: {
        grid: { color: chartGrid() },
        beginAtZero: true,
        ...(maxVal > 0 ? { min: 0, max: maxVal } : {}),
        ticks: { display: false },
        border: { display: false },
      }
    }
  }), [reduced, n, avg4w, weeklyData, uiTheme, maxVal]);

  const delta = weekDelta
    ? {
        text: `${weekDelta.diff > 0 ? '▲' : '▼'} ${fmtNumber(Math.abs(weekDelta.diff), 0)} kg face a ${weekDelta.prevLabel}`,
        tone: weekDelta.diff > 0 ? 'ok' : 'warn',
      }
    : undefined;

  const legend = [{ label: 'Peso levantado por semana', color: 'var(--gym)' }];
  if (hasInProgress) legend.push({ label: 'Semana em curso (fora da média)', color: 'color-mix(in srgb, var(--gym) 45%, transparent)' });
  if (hasCut) legend.push({ label: 'Semana cortada pelo fim do período (fora da média)', color: 'color-mix(in srgb, var(--gym) 45%, transparent)' });
  if (avg4w !== null) legend.push({ label: `Média 4 semanas completas · ${fmtNumber(avg4w, 0)} kg`, color: chartInk(0.45), shape: 'dash' });

  const notes = [];
  if (hasZeroWeek) notes.push('As semanas sem treino contam 0 kg.');
  if (hasInProgress) notes.push('A semana em curso (só os dias completos) fica fora da média e da comparação.');

  if (hasCut) notes.push('A última semana continua depois do fim do período: só conta até lá e fica fora da média e da comparação.');

  return (
    <ChartFrame
      className={className}
      label="Peso levantado por semana"
      info={<MetricInfo text="O peso levantado é o total de séries × repetições × carga de todos os exercícios da semana (seg–dom). Serve para ver se treinas mais ou menos de uma semana para a outra, não para comparar exercícios: agachamento e curl contam ambos em kg. Para a evolução de cada exercício, vê a Progressão por exercício." />}
      hint={hint}
      ready={ready}
      value={last ? fmtNumber(last.volumeLoad, 0) : '—'}
      unit={last ? `kg · semana de ${last.weekLabel}` : 'ainda sem semana completa'}
      valueColor="var(--text-1)"
      delta={delta}
      // Os valores na vertical (19.ª crítica, P1); as semanas já estão no eixo do gráfico (v2), ou em baixo.
      valueAxis={maxVal > 0 ? { min: '0 kg', max: `${fmtNumber(maxVal, 0)} kg` } : undefined}
      axis={!v2DateTicks() && weeklyData.length > 1 ? { min: weeklyData[0].weekLabel, max: weeklyData[weeklyData.length - 1].weekLabel } : undefined}
      explain={values.length ? {
        title: 'Peso levantado por semana',
        period: hint || `semanas de ${weeklyData[0].weekLabel} a ${weeklyData[weeklyData.length - 1].weekLabel}`,
        series: [{ label: 'Peso levantado', unit: 'kg', values, decimals: 0 }],
      } : undefined}
      legend={legend}
      height={208}
      footer={notes.length ? <p data-testid="volume-notas" style={{ margin: 0 }}>{notes.join(' ')}</p> : undefined}
    >
      <Bar data={data} options={options} plugins={PLUGINS} updateMode="period" />
    </ChartFrame>
  );
}
