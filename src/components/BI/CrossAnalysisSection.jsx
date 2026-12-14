import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { runHex } from '../../utils/designV2';
import { chartAccentHex } from '../../utils/chartTheme';
import '../../styles/v2-bi.css';
import { ChevronDown, BarChart2 } from 'lucide-react';
import CrossMetricsChart from './CrossMetricsChart';
import { periodRange } from './crossPeriod';
import { relativeRangeCutoffISO } from '@formulas/relativeDateRange.ts';
import AnalysisAlert from './AnalysisAlert';
import { calculateCrossMetrics, getVDOTTrend, calculateWeightTrend } from '../../utils/biEngine';
import { todayISO } from '../../lib/utils';
import { useAppStore, sliceReady } from '../../store';

// O5 (2026-10-04): a pesagem só serve a uma corrida se for do mesmo período —
// ±7 dias. Mais longe, o peso já não é "o dela" e o ponto fica de fora.
const MAX_WEIGHING_GAP_DAYS = 7;
// O6: o alerta só fala com semanas FECHADAS e com RPE registado de verdade.
const MIN_CLOSED_WEEKS_WITH_RPE = 3;
// 2026-10-04 (F5): a abertura é uma transição de 300 ms (grid-rows 0fr -> 1fr).
// Os gráficos só entram DEPOIS dela — a meio, a área ainda mede metade e o
// movimento acontecia a esconder-se. Se o `transitionend` nunca chegar
// (movimento reduzido no CSS, aba em segundo plano), este prazo revela na mesma.
const OPEN_FALLBACK_MS = 450;
// As fatias que cada gráfico lê (a Análise Cruzada vive no Geral, que já as
// segura todas; isto cobre o uso fora dele).
const SLICES_WEIGHT_VDOT = ['runs', 'body'];
const SLICES_GYM_RUN = ['gym', 'runs'];
// O ginásio vs. corrida lê o último mês (calculateCrossMetrics, 'mes'); o peso vs. VDOT, o
// histórico todo. Nenhum segue a semana escolhida no Geral: uma tendência de uma semana são um
// ou dois pontos. Por isso cada cartão diz o período que usa (pedido do Rui, 2026-11-01).
const GYM_RUN_RANGE = 'mes';

// Vírgula decimal pt-PT.
function fmtDec(n, casas = 1) {
  return Number(n).toFixed(casas).replace('.', ',');
}

const MS_DAY = 86400000;
function utcDay(iso) {
  return Date.parse(`${iso}T00:00:00Z`);
}
function daysApart(aISO, bISO) {
  return Math.abs(utcDay(aISO) - utcDay(bISO)) / MS_DAY;
}
// Segunda-feira (ISO) da semana de `iso` — as semanas da série cruzada são
// identificadas pela segunda-feira (crossMetrics.ts).
function mondayOf(iso) {
  const d = new Date(`${iso}T00:00:00Z`);
  const dow = d.getUTCDay();
  d.setUTCDate(d.getUTCDate() + (dow === 0 ? -6 : 1 - dow));
  return d.toISOString().slice(0, 10);
}

/**
 * Pesagem mais próxima de `dateISO`, em DIAS reais (empate: a mais antiga, a
 * primeira da série), no máximo `maxDays`. Sem pesagem nessa janela: null.
 * Antes isto usava localeCompare, que devolve -1/0/1 e não uma distância —
 * e por isso escolhia sempre a 1.ª pesagem de sempre (O5).
 */
export function closestWeighing(points, dateISO, maxDays = MAX_WEIGHING_GAP_DAYS) {
  let best = null;
  let bestGap = Infinity;
  for (const p of points || []) {
    if (!p?.date || !(p.weight > 0)) continue;
    const gap = daysApart(p.date, dateISO);
    if (gap < bestGap) { best = p; bestGap = gap; }
  }
  return best && bestGap <= maxDays ? best : null;
}

export default function CrossAnalysisSection({ runs, gymSessions, meals, bodyAssessments }) {
  const [open, setOpen] = useState(false);
  // `opened`: aberta E a transição acabou — é o `ready` dos gráficos. Fechar
  // baixa-o já; reabrir volta a esperar pelo fim da transição.
  const [opened, setOpened] = useState(false);
  const markOpened = useCallback(() => setOpened(true), []);
  useEffect(() => {
    if (!open) { setOpened(false); return undefined; }
    const timer = setTimeout(markOpened, OPEN_FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [open, markOpened]);
  const weightVdotReady = useAppStore((st) => sliceReady(st, SLICES_WEIGHT_VDOT));
  const gymRunReady = useAppStore((st) => sliceReady(st, SLICES_GYM_RUN));

  const crossData = useMemo(() =>
    calculateCrossMetrics(runs || [], gymSessions || [], meals || [], bodyAssessments || [], GYM_RUN_RANGE),
    [runs, gymSessions, meals, bodyAssessments]
  );

  const vdotTrend = useMemo(() => getVDOTTrend(runs || []), [runs]);
  const weightTrend = useMemo(() => calculateWeightTrend(bodyAssessments || []), [bodyAssessments]);

  // Build VDOT vs Weight data for PerformanceCompass chart.
  // O5 (2026-10-04): pesagens REAIS (rawPoints, não a série suavizada), a
  // pesagem mais próxima em dias e a ≤7 dias; sem pesagem nessa janela o
  // ponto fica de fora em vez de herdar um peso de há meses.
  const vdotVsWeightData = useMemo(() => {
    const weighings = weightTrend?.rawPoints?.length ? weightTrend.rawPoints : weightTrend?.movingAverage;
    if (!vdotTrend?.length || !weighings?.length) return [];
    return vdotTrend.map(v => {
      const w = closestWeighing(weighings, v.date);
      return { date: v.date, left: w?.weight || null, right: v.vdot };
    }).filter(d => d.left && d.right);
  }, [vdotTrend, weightTrend]);

  // O6 (2026-10-04): semanas com RPE registado de verdade. Sem nenhum RPE (ou
  // sem ginásio com carga) o gráfico não aparece — um RPE assumido a 5 e um
  // 0 nas semanas sem corrida davam "Boa Gestão… Continua assim!" a quem nunca
  // registou esforço.
  const gymRunSeries = useMemo(() => crossData.gymLoadVsRunRPE || [], [crossData]);
  const weeksWithRpe = useMemo(() => gymRunSeries.filter(d => d.runRPE != null), [gymRunSeries]);
  const hasRpe = weeksWithRpe.length > 0;
  const hasGymLoad = gymRunSeries.some(d => d.gymVolume > 0);
  // A semana em curso ainda não acabou: não conta para o alerta.
  const closedWeeksWithRpe = useMemo(() => {
    const currentMonday = mondayOf(todayISO());
    return weeksWithRpe.filter(d => d.date < currentMonday);
  }, [weeksWithRpe]);

  // Auto-analysis for Gym vs Run.
  // Revisão 2026-10-04: "faltam semanas" e "há semanas mas nada a assinalar"
  // são coisas diferentes. Antes ambos davam null e caíam no texto "Só tenho
  // N semanas…" — com 3 semanas e RPE moderado dizia-se "só tenho 3, com 3
  // digo-te", uma contradição. Agora: sem semanas que cheguem → { enough:false };
  // com semanas e sem veredicto → nota factual neutra (neutral), nunca "continua
  // assim" nem "interferência" sem sinal.
  const gymRunAnalysis = useMemo(() => {
    // Só com ≥3 semanas fechadas com RPE real (O6): menos que isso não é
    // padrão, é ruído — e não se diz "continua assim" sobre ruído.
    if (closedWeeksWithRpe.length < MIN_CLOSED_WEEKS_WITH_RPE) return { enough: false };
    const recent = closedWeeksWithRpe.slice(-4);
    const avgGym = recent.reduce((s, d) => s + (d.gymVolume || 0), 0) / recent.length;
    const avgRPE = recent.reduce((s, d) => s + (d.runRPE || 0), 0) / recent.length;
    if (avgGym > 5000 && avgRPE > 7) {
      return { enough: true, verdict: { title: 'Interferência do ginásio na corrida', desc: 'O volume de ginásio elevado das últimas semanas coincide com um esforço percebido alto nas corridas. Reduz o volume de força antes das sessões de corrida de qualidade.', severity: 'warning' } };
    } else if (avgGym > 0 && avgRPE < 6) {
      return { enough: true, verdict: { title: 'Boa gestão da carga cruzada', desc: 'O teu volume de ginásio e o esforço nas corridas estão bem equilibrados. Continua assim!', severity: 'success' } };
    }
    const n = recent.length;
    const semanas = `${n} ${n === 1 ? 'semana completa' : 'semanas completas'}`;
    const neutral = avgGym === 0
      ? `Nas últimas ${semanas} com o esforço registado não houve treino de ginásio com carga, por isso não há cruzamento a fazer.`
      : `Nas últimas ${semanas} com o esforço registado, a média das corridas foi ${fmtDec(avgRPE, 1)} em 10 e o ginásio ${fmtDec(Math.round(avgGym), 0).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0')} kg por semana, sem sinal claro de interferência.`;
    return { enough: true, neutral };
  }, [closedWeeksWithRpe]);

  // O período de cada cartão. O do peso vs. VDOT são as datas do primeiro e do último ponto (todo o
  // histórico com pares); o do ginásio vs. corrida é o mês até hoje (o corte é exclusivo).
  const weightVdotPeriod = vdotVsWeightData.length
    ? `Todo o histórico · ${periodRange(vdotVsWeightData[0].date, vdotVsWeightData[vdotVsWeightData.length - 1].date)}`
    : null;
  const gymRunPeriod = useMemo(() => {
    const today = todayISO();
    const cutoff = relativeRangeCutoffISO(today, GYM_RUN_RANGE);
    if (!cutoff) return null;
    const from = new Date(`${cutoff}T00:00:00Z`);
    from.setUTCDate(from.getUTCDate() + 1);
    return `Último mês · ${periodRange(from.toISOString().slice(0, 10), today)}`;
  }, []);

  // As séries entregues ao gráfico são memoizadas: uma referência nova a cada
  // render do Geral fazia chart.update() (e repetia o movimento sem motivo).
  const weightSeries = useMemo(() => ({
    label: 'Peso (kg)',
    data: vdotVsWeightData.map(d => ({ x: d.date, y: d.left })),
    color: chartAccentHex('--body'), // a cor do corpo, lida do tema
    unit: 'kg'
  }), [vdotVsWeightData]);
  const vdotSeries = useMemo(() => ({
    label: 'VDOT',
    data: vdotVsWeightData.map(d => ({ x: d.date, y: d.right })),
    color: runHex(), // --run (o ouro velho no v2)
    unit: ''
  }), [vdotVsWeightData]);
  const gymVolumeSeries = useMemo(() => ({
    label: 'Volume de ginásio (kg)',
    // Uma semana com RPE mas sem ginásio é um buraco, não um 0: a curva caía a pique até ao chão
    // e voltava (2026-11-01).
    data: gymRunSeries.map(d => ({ x: d.date, y: d.gymVolume > 0 ? d.gymVolume : null })),
    color: chartAccentHex('--gym'), // a cor do ginásio, lida do tema (nunca o âmbar da prova)
    unit: 'kg',
    // Quilos levantados por semana: sem casas decimais («6 000 kg», não «6 000,0 kg»).
    decimals: 0,
  }), [gymRunSeries]);
  const runRpeSeries = useMemo(() => ({
    label: 'Esforço na corrida (1 a 10)',
    data: gymRunSeries.map(d => ({ x: d.date, y: d.runRPE })),
    color: runHex(), // --run (o ouro velho no v2)
    unit: 'em 10'
  }), [gymRunSeries]);

  return (
    <section className="v2-bi-cross" data-testid="cross-analysis">
      {/* Abre e fecha a secção: um painel só, sem cartões lá dentro. */}
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        aria-expanded={open}
        className="v2-bi-cross-toggle"
      >
        <span className="v2-bi-cross-head">
          <BarChart2 className="v2-bi-cross-ic" size={16} aria-hidden="true" />
          <span className="v2-bi-cross-t">Análise cruzada</span>
          <span className="v2-bi-cross-s">Relações entre áreas</span>
        </span>
        <ChevronDown
          size={18}
          aria-hidden="true"
          className={`v2-bi-cross-chev${open ? ' is-open' : ''}`}
        />
      </button>

      {/* Expandable content */}
      <div
        className={`grid transition-all duration-300 ease-in-out ${open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}
        onTransitionEnd={(e) => {
          // Só a da própria grelha (as dos filhos borbulham até aqui).
          if (e.target === e.currentTarget && open) markOpened();
        }}
      >
        <div className="overflow-hidden">
          <div className="v2-bi-cross-body">
            <p className="v2-bi-note" data-testid="cross-period-note">
              Estas análises não seguem a semana escolhida em cima: precisam de várias semanas. Cada uma diz o período que usa.
            </p>

            {/* Weight vs VDOT */}
            {vdotVsWeightData.length > 0 ? (
              <>
                <CrossMetricsChart
                  title="Eficiência aeróbica e peso"
                  helpText="Mostra se perder peso está a melhorar o teu VDOT (capacidade aeróbica). Uma descida de peso com VDOT a subir é o sinal ideal de recomposição corporal eficaz para o corredor."
                  leftData={weightSeries}
                  rightData={vdotSeries}
                  period={weightVdotPeriod}
                  ready={opened && weightVdotReady}
                />
              </>
            ) : (
              <p className="v2-bi-note v2-bi-cross-empty">Preciso de corridas com tempo e de uma pesagem a, no máximo, 7 dias de cada uma para cruzar o peso e o VDOT.</p>
            )}

            {/* Gym vs Run RPE */}
            {hasRpe && hasGymLoad ? (
              <>
                <CrossMetricsChart
                  title="Impacto do ginásio na corrida"
                  helpText="Cruza o volume de ginásio (kg levantados) com o esforço que deste às corridas da mesma semana, de 1 a 10. As semanas sem esforço registado ficam em branco. Um esforço alto nas semanas de muito ginásio pode indicar fadiga central acumulada."
                  leftData={gymVolumeSeries}
                  rightData={runRpeSeries}
                  period={gymRunPeriod}
                  ready={opened && gymRunReady}
                />
                {gymRunAnalysis.verdict ? (
                  <AnalysisAlert title={gymRunAnalysis.verdict.title} desc={gymRunAnalysis.verdict.desc} severity={gymRunAnalysis.verdict.severity} />
                ) : gymRunAnalysis.enough ? (
                  <p className="v2-bi-note" data-testid="cross-rpe-neutral">
                    {gymRunAnalysis.neutral}
                  </p>
                ) : (
                  <p className="v2-bi-note" data-testid="cross-rpe-calibrating">
                    {closedWeeksWithRpe.length === 0
                      ? 'Ainda não tenho nenhuma semana completa com o esforço registado.'
                      : `Só tenho ${closedWeeksWithRpe.length} ${closedWeeksWithRpe.length === 1 ? 'semana completa' : 'semanas completas'} com o esforço registado.`}
                    {' '}Com {MIN_CLOSED_WEEKS_WITH_RPE} digo-te como o ginásio pesa nas corridas.
                  </p>
                )}
              </>
            ) : (
              <div className="v2-bi-cross-empty" data-testid="cross-rpe-empty">
                <p className="v2-bi-note">
                  {!hasRpe && !hasGymLoad
                    ? 'Para cruzar ginásio e corrida preciso, nos últimos 30 dias, de treinos de ginásio com carga e do esforço das corridas. Regista-o, de 1 a 10, ao fechar cada corrida.'
                    : !hasRpe
                      ? 'Tenho treinos de ginásio, mas nenhuma corrida nos últimos 30 dias com o esforço registado. Regista-o, de 1 a 10, ao fechar cada corrida para ver o impacto.'
                      : 'Tenho o esforço das corridas, mas nenhum treino de ginásio com carga nos últimos 30 dias. Regista a carga dos treinos de força para ver o impacto.'}
                </p>
              </div>
            )}

          </div>
        </div>
      </div>
    </section>
  );
}
