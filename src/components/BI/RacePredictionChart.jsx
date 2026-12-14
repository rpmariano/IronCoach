import React, { useMemo } from 'react';
import { runHex, runRgb } from '../../utils/designV2';
import { Line } from 'react-chartjs-2';
import ChartJS from '../../lib/chartSetup';
import MetricInfo from './MetricInfo';
import ChartFrame from './ChartFrame';
import { useAppStore, sliceReady } from '../../store';
import { fmtNumber } from '../../utils/dashboardVerdicts';
import { LOW_CONFIDENCE } from '@formulas/racePrediction.ts';
import { formatDuration } from '../../utils/run';
import { axisDate } from './crossPeriod';
import { chartGrid, chartTooltip } from '../../utils/chartTheme';

/* Ponto 6 do redesenho:
   - O `predictionPlugin` desenhava uma caixa com texto DENTRO da tela
     (`ctx.fillText` do nome da prova e do tempo previsto). Sai por
     completo: o tempo previsto é agora o número grande do ChartFrame e o
     nome da prova é a etiqueta ao lado. Fica só a linha do VDOT no canvas.
   - Ticks e o `title` do eixo y ("VDOT") saem também.
   - Paleta: a série do VDOT estava em âmbar — o âmbar é da prova, e o VDOT
     é forma de corrida. A série passa ao ciano da corrida (--run); o âmbar
     fica só no número da PREVISÃO, que é mesmo da prova. */

// A cor da corrida: --run na v1, o ouro velho no v2 (utils/designV2.js).

const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/* R2 (2026-10-04): "baseado nos 10 km de 12 set". A previsão é uma
   extrapolação da corrida mais rápida de TODO o histórico; sem dizer qual, o
   número parece sair do ar e o atleta não tem como o contrastar com o do hub.
   Quando a corrida é de outro ano a data leva o ano ("12 set 2024"): sem ele
   lia-se como o 12 de setembro deste ano. Sem data válida diz só a distância;
   sem distância não diz nada (nunca inventa). Uma corrida de 1 km diz-se no
   singular ("numa corrida de 1 km"), não "nos 1 km". */
export function descreverBase(basedOn, hoje = new Date()) {
  const km = Number(basedOn?.distance);
  if (!(km > 0)) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(basedOn?.date ?? ''));
  const mes = m ? Number(m[2]) : 0;
  const diaDoMes = m ? Number(m[3]) : 0;
  const dataValida = mes >= 1 && mes <= 12 && diaDoMes >= 1 && diaDoMes <= 31;
  const dia = dataValida
    ? `${diaDoMes} ${MESES_CURTOS[mes - 1]}${Number(m[1]) !== hoje.getFullYear() ? ` ${m[1]}` : ''}`
    : null;
  const kmTxt = Number.isInteger(km) ? String(km) : fmtNumber(km, 1);
  if (!dia) return `baseado numa corrida de ${kmTxt} km`;
  return km === 1 ? `baseado numa corrida de 1 km de ${dia}` : `baseado nos ${kmTxt} km de ${dia}`;
}

/* Fase 5 (2026-10-04): o tempo previsto no formato do hub — formatDuration
   sobre segundos ARREDONDADOS ("1:35:00", "50:00"), não "1h35:00" com
   Math.floor. A previsão vem fraccionária (VDOT): o floor dava 49:59 onde o
   hub dava 50:00, e o mesmo número lia-se diferente nos dois ecrãs. */
export function formatPredictedTime(seconds) {
  return formatDuration(Math.round(Number(seconds))) || '—';
}

/* `compare` (opcional): o VDOT médio deste período contra o do anterior, com
   pontos que cheguem — { current, previous, previousLabel }. Antes o ▲/▼ era
   a última corrida contra a PRIMEIRA DE SEMPRE, que não diz nada sobre este
   mês. A linha do gráfico é o histórico todo ("de sempre"). */
/* `compareNote` (opcional, 2026-10-05, R5): quando a comparação do VDOT não se faz,
   diz porquê ("A comparação do VDOT é por mês ou mais.", "Para comparar o VDOT preciso
   de 3 treinos de qualidade em cada mês — outubro vai em 1, setembro teve 4."): a
   linha ▲/▼ deixava de aparecer sem nenhuma explicação. */
/** O eixo da forma abre pelo menos FORMA_SPAN pontos, com a linha ao centro (8.ª crítica): sem isto
 *  o Chart.js esticava uma variação de décimas ao cartão todo e ela parecia uma queda a pique. */
const FORMA_SPAN = 6;
export function formaRange(values) {
  const v = (values || []).map(Number).filter(Number.isFinite);
  if (!v.length) return {};
  const lo = Math.min(...v);
  const hi = Math.max(...v);
  if (hi - lo >= FORMA_SPAN) return {};
  const mid = (hi + lo) / 2;
  const min = Math.max(0, Math.floor(mid - FORMA_SPAN / 2));
  return { min, max: Math.max(Math.ceil(hi), min + FORMA_SPAN) };
}

export default function RacePredictionChart({ vdotTrend = [], prediction, compare = null, compareNote = null, className = '' }) {
  const formatTime = formatPredictedTime;

  // Um ponto por data, ficando com o melhor VDOT do dia.
  const deduped = useMemo(() => Object.values(
    vdotTrend.reduce((acc, d) => {
      if (!acc[d.date] || d.vdot > acc[d.date].vdot) acc[d.date] = d;
      return acc;
    }, {})
  ).sort((a, b) => a.date.localeCompare(b.date)), [vdotTrend]);
  const ready = useAppStore((s) => sliceReady(s, ['runs', 'races']));

  const vdots = useMemo(() => deduped.map(d => Number(d.vdot)), [deduped]);
  const lastVdot = vdots.length ? vdots[vdots.length - 1] : null;
  const hasTrend = deduped.length >= 2;

  // 2026-10-04: data/options estáveis; sem `animation` própria (default global).
  const data = useMemo(() => ({
    labels: deduped.map((_, i) => i),
    datasets: [
      {
        label: 'Forma atual',
        data: vdots,
        borderColor: runHex(),
        backgroundColor: `rgba(${runRgb()}, 0.15)`,
        fill: true,
        tension: 0.4,
        pointRadius: 0,
        pointHoverRadius: 4,
      }
    ]
  }), [deduped, vdots]);

  const options = useMemo(() => ({
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      tooltip: {
        ...chartTooltip(),
        padding: 10,
        callbacks: {
          title: (items) => deduped[items?.[0]?.dataIndex]?.date || '',
          label: (ctx) => `Forma atual: ${fmtNumber(ctx.raw, 1)} pontos`
        }
      }
    },
    scales: {
      x: { grid: { display: false }, ticks: { display: false }, border: { display: false } },
      // Pedido do Rui (2026-11-01): o VDOT na vertical, com escala; as datas vão nos cantos (axis).
      y: {
        grid: { color: chartGrid() },
        ticks: { display: true, color: runHex(), maxTicksLimit: 4, font: { size: 10 }, padding: 4, callback: (v) => fmtNumber(v, Number.isInteger(v) ? 0 : 1) },
        border: { display: false },
        ...formaRange(vdots),
      }
    }
  }), [deduped, vdots]);

  // O número grande: o tempo previsto quando há prova (âmbar, é da prova);
  // senão o VDOT atual (ciano, é da corrida).
  const value = prediction ? formatTime(prediction.predictedSeconds) : (lastVdot !== null ? fmtNumber(lastVdot, 1) : '—');
  const unit = prediction ? (prediction.raceName || 'prova') : 'pontos de forma';
  const valueColor = prediction ? 'var(--race)' : 'var(--run)';

  const vdotDelta = compare && compare.previousLabel ? Number(compare.current) - Number(compare.previous) : null;

  // A base e a confiança só existem com previsão; o aviso de confiança baixa é
  // o mesmo critério (LOW_CONFIDENCE) e a mesma ressalva do hub da prova.
  const base = prediction ? descreverBase(prediction.basedOn) : null;
  const lowConfidence = !!prediction && (Number(prediction.confidence) || 0) < LOW_CONFIDENCE;

  /* Pedido do Rui (2026-11-01): a legenda tinha «Previsão da prova» a âmbar sem nenhuma série
     âmbar no gráfico — a previsão é o número grande, não uma linha. Sai da legenda; a linha é só o
     VDOT, e diz-se que o valor é o do último treino de qualidade. O eixo x passa a ter as datas do
     primeiro e do último ponto (antes os cantos eram o mínimo e o máximo do VDOT). */
  // Sem a sigla à vista (v1 lite, pedido do Rui): «forma atual», a previsão pelo treino.
  const legend = [{ label: `Forma atual${lastVdot !== null ? ` · último ${fmtNumber(lastVdot, 1)} pontos` : ''}`, color: runHex(), shape: 'line' }];
  const dateAxis = hasTrend ? (() => {
    const first = deduped[0].date;
    const last = deduped[deduped.length - 1].date;
    const withYear = String(first).slice(0, 4) !== String(last).slice(0, 4);
    return { min: axisDate(first, withYear), max: axisDate(last, withYear) };
  })() : undefined;

  return (
    <ChartFrame
      ready={ready}
      className={className}
      label={prediction ? 'Previsão de prova' : 'A tua forma, pelo treino'}
      info={<MetricInfo text="A forma atual é uma estimativa da tua capacidade aeróbica, em pontos, calculada pelos teus treinos de qualidade. Quanto mais alta, mais rápidos os tempos que podes fazer em prova." />}
      value={value}
      unit={unit}
      valueColor={valueColor}
      delta={vdotDelta !== null && Math.abs(vdotDelta) >= 0.1
        ? { text: `Forma média${compare.currentWhere ? ` ${compare.currentWhere}` : ''} ${vdotDelta > 0 ? '▲' : '▼'} ${fmtNumber(Math.abs(vdotDelta), 1)} face a ${compare.previousLabel}`, tone: vdotDelta >= 0 ? 'ok' : 'warn' }
        : undefined}
      hint="de sempre"
      legend={hasTrend ? legend : []}
      axis={dateAxis}
      explain={hasTrend ? {
        title: prediction ? 'Previsão de prova' : 'A tua forma, pelo treino',
        period: dateAxis ? `de sempre, ${dateAxis.min} – ${dateAxis.max}` : 'de sempre',
        series: [{ label: 'VDOT', values: vdots, decimals: 1 }],
        note: prediction
          ? `A previsão para ${prediction.raceName || 'a prova'} é ${formatTime(prediction.predictedSeconds)}${base ? ` (${base})` : ''}. Vem do melhor ritmo, não da linha da forma.`
          : null,
      } : undefined}
      height={hasTrend ? 200 : 0}
      footer={(base || lowConfidence || !hasTrend) ? (
        <>
          {base && <p data-testid="race-prediction-base" style={{ margin: 0 }}>{base.charAt(0).toUpperCase() + base.slice(1)}.</p>}
          {lowConfidence && (
            <p data-testid="race-prediction-confianca" style={{ margin: base ? '4px 0 0' : 0 }}>
              Confiança baixa: a corrida de base é bem mais curta do que a prova, por isso é uma extrapolação. Regista uma mais longa e o número aperta.
            </p>
          )}
          {!hasTrend && (
            <p data-testid="vdot-criterio" style={{ margin: (base || lowConfidence) ? '4px 0 0' : 0 }}>
              {/* R8 (2026-10-05): os dois textos estavam trocados (sem previsão falava da
                  "previsão desta prova", com previsão de "evolução"). Os dois dizem o critério
                  real do VDOT (vdotTrend.ts): treino de qualidade com 3 km ou mais. */}
              Preciso de 2 treinos de qualidade (competição, tempo, intervalos ou esforço 7 ou mais, com 3 km ou mais) para desenhar {prediction ? 'a evolução da tua forma' : 'a tua forma'}.
            </p>
          )}
        </>
      ) : undefined}
      method={((prediction && hasTrend) || compareNote) ? (
        <>
          {/* A previsão (Riegel) sai da corrida com melhor ritmo de sempre; a linha é o VDOT dos
              treinos de qualidade. Sem isto, «VDOT 28» ao lado de «1:49:48» parecia incoerente. */}
          {prediction && hasTrend && (
            <p data-testid="race-prediction-fonte" style={{ margin: 0 }}>
              A previsão vem do teu melhor ritmo, não da linha da forma. Essa mostra os treinos de qualidade.
            </p>
          )}
          {compareNote && (
            <p data-testid="vdot-compare-note" style={{ margin: prediction && hasTrend ? '4px 0 0' : 0 }}>
              {compareNote}
            </p>
          )}
        </>
      ) : undefined}
    >
      {hasTrend ? <Line data={data} options={options} updateMode="period" /> : null}
    </ChartFrame>
  );
}
