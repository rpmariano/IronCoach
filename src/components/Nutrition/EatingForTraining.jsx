import React from 'react';
import NutritionChartCard, { StatusIcon, enterStyle, macroColor } from './NutritionChartCard';
import MetricInfo from '../BI/MetricInfo';
import { fmtNumber } from '../../utils/verdicts/shared';
import { plural } from '../BI/period';

import { dayChip, fmtInt, isoParts, MONTHS_SHORT } from './nutritionText';

/**
 * "Comer para treinar" — o bloco do mock-up aprovado (2026-10-04, plano §3):
 * kcal/dia nos dias com e sem treino contra o traço do objetivo, a energia
 * que sobra depois do treino (EA) em média, e os dias de treino com pouca
 * energia (abaixo de 30): na semana e no mês um a um (tocar abre o dia); no
 * trimestre só a contagem.
 *
 * Só dias fechados COM refeições (N4): um dia de treino sem refeições não
 * entra como 0 kcal (dava EA negativa e o falso alarme de RED-S) — fica de
 * fora e diz-se quantos. A massa magra diz de onde vem quando não é medida.
 * O mínimo de dias (7 no mês, 14 no trimestre) decide-o quem chama
 * (MinDataNote no lugar deste cartão).
 */

const INFO = 'Compara o que comes nos dias em que treinas com os de descanso, e quanta energia sobra para o corpo depois de descontar o treino, por kg de massa magra. Abaixo de 30 é onde se começa a perder osso, hormonas e prontidão; 30 a 45 é para vigiar.';

const shortDate = (iso) => {
  const [, m, d] = isoParts(iso);
  return `${d} ${MONTHS_SHORT[m - 1]}`;
};

function eaWord(avg) {
  if (avg < 30) return 'baixa';
  if (avg < 45) return 'a vigiar';
  return 'boa';
}

/* 2026-10-04 (verificação no browser, Nutrição · «Comer para treinar»): o
   arredondamento a inteiro contradizia a classificação — 29,6 lia-se «30 …
   — baixa» com a ajuda a dizer «30 a 45 é para vigiar», e um dia de 29,6
   aparecia como «30» na lista «abaixo de 30». A classificação fica no valor
   real (o mesmo que a fórmula usa para a lista de dias); quando o inteiro
   cruzaria um limite (30 ou 45), mostra-se uma casa decimal («29,6»). */
const EA_LIMITS = [30, 45];
export function fmtEa(v) {
  const n = v == null || v === '' ? NaN : Number(v);
  if (!Number.isFinite(n)) return '—';
  const crosses = EA_LIMITS.some((t) => n < t && Math.round(n) >= t);
  return fmtNumber(n, crosses ? 1 : 0);
}

/* De onde vem a massa magra quando não é medida (N4) — e o peso do gasto da
   corrida quando a avaliação tem massa magra mas não tem peso (revisão de
   2026-10-04: aí contava 70 kg em silêncio). `hasRuns`: só se fala do peso
   da corrida quando há corridas nos dias contados. */
export function leanMassNote(ea, { hasRuns = true } = {}) {
  if (ea.leanMassSource === 'medida') {
    if (!ea.weightFallback || !hasRuns) return null;
    return `A avaliação${ea.leanMassDate ? ` de ${shortDate(ea.leanMassDate)}` : ''} não tem peso: conto com 70 kg para o gasto da corrida.`;
  }
  if (ea.leanMassSource === 'estimada') {
    return `Massa magra estimada a partir do peso e da gordura da avaliação de ${shortDate(ea.leanMassDate)}.`;
  }
  if (ea.leanMassDate && !ea.weightFallback) {
    // 2026-10-04: «Sem gordura medida» lia-se como se nunca houvesse
    // composição medida, mesmo com uma avaliação completa dias antes — o que
    // falta é na avaliação que vale para o período (a última até ao fim dele).
    return `A avaliação de ${shortDate(ea.leanMassDate)} não tem gordura medida: conto com 20% de gordura sobre o peso dela.`;
  }
  return `Sem avaliação com peso: conto com ${fmtNumber(ea.leanMass, 0)} kg de massa magra e 70 kg para o gasto da corrida. Regista uma avaliação para este número ser teu.`;
}

function Row({ label, kcal, goal, motion, index }) {
  const scale = goal > 0 ? goal * 1.1 : Math.max(1, kcal || 1);
  const width = kcal != null ? Math.min(100, (kcal / scale) * 100) : 0;
  return (
    <div style={{ marginTop: 12 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
        <span className="v2-evo-nutri-rowl">{label}</span>
        {kcal != null ? (
          <span className="v2-evo-nutri-rowv">
            {fmtInt(kcal)} <small>kcal/dia</small>
          </span>
        ) : (
          <span className="v2-evo-nutri-rowl" style={{ fontWeight: 500 }}>sem dias</span>
        )}
      </div>
      <div aria-hidden="true" style={{ position: 'relative', height: 8, marginTop: 6, borderRadius: 99, background: 'var(--border-hairline)' }}>
        {kcal != null && (
          <span
            style={{
              position: 'absolute', left: 0, top: 0, bottom: 0, width: `${width}%`, borderRadius: 99, background: macroColor('calories'),
              // Mudar de período: a barra muda de largura em 300 ms (D4), não reentra.
              transition: motion?.active ? 'width 300ms var(--ease-out)' : undefined,
              ...enterStyle(motion, index, 2, 'growX'),
            }}
          />
        )}
        {goal > 0 && <span style={{ position: 'absolute', left: `${(100 / 1.1).toFixed(1)}%`, top: -3, width: 2, height: 14, borderRadius: 1, background: 'var(--text-2)' }} />}
      </div>
    </div>
  );
}

export default function EatingForTraining({ view, onViewDay }) {
  const { eating, ea, kind } = view;
  const withT = eating.withTraining;
  const withoutT = eating.withoutTraining;
  const goal = eating.goalKcal || 0;
  const low = ea.lowTrainingDays || [];
  const hint = kind === 'semana' ? view.label.range : view.label.title;
  const hasRuns = (view.days || []).some((d) => d.state === 'closed' && d.training?.runs > 0);
  const leanNote = ea.nDays > 0 ? leanMassNote(ea, { hasRuns }) : null;

  return (
    <NutritionChartCard
      testId="eating-for-training"
      label="Comer para treinar"
      explain={{
        title: 'Comer para treinar',
        period: hint,
        series: [],
        note: [
          withT.avgKcal != null ? `Dias de treino: ${fmtInt(withT.avgKcal)} kcal/dia em média (${withT.nDays} dias).` : null,
          withoutT.avgKcal != null ? `Dias sem treino: ${fmtInt(withoutT.avgKcal)} kcal/dia (${withoutT.nDays} dias).` : null,
          ea.average != null ? `Disponibilidade energética média: ${fmtEa(ea.average)} kcal/kg de massa magra em ${ea.nDays} dias.` : null,
          low.length ? `${low.length} ${low.length === 1 ? 'dia de treino' : 'dias de treino'} abaixo de 30 kcal/kg.` : null,
        ].filter(Boolean).join(' '),
      }}
      info={<MetricInfo text={INFO} />}
      hint={hint}
      value={withT.avgKcal != null ? fmtInt(withT.avgKcal) : null}
      unit={withT.avgKcal != null ? 'kcal/dia nos dias de treino' : 'Sem dias de treino com refeições'}
    >
      {(motion) => (
        <>
          <div style={{ marginTop: -6 }}>
            <Row label={`Com treino · ${withT.nDays} ${plural(withT.nDays, 'dia', 'dias')}`} kcal={withT.avgKcal} goal={goal} motion={motion} index={0} />
            <Row label={`Sem treino · ${withoutT.nDays} ${plural(withoutT.nDays, 'dia', 'dias')}`} kcal={withoutT.avgKcal} goal={goal} motion={motion} index={1} />
            {goal > 0 && (
              <p className="v2-evo-nutri-small" style={{ marginTop: 8 }}>
                Traço vertical: objetivo de {fmtInt(goal)} kcal
              </p>
            )}
            {eating.lessOnTraining && (
              <p data-testid="eating-less-on-training" className="v2-evo-nutri-p is-strong">
                Comeste menos nos dias de treino do que nos de descanso.
              </p>
            )}
          </div>
          <div className="v2-evo-nutri-sep">
            {ea.nDays > 0 && ea.average != null ? (
              <p data-testid="eating-ea" className="v2-evo-nutri-p" style={{ marginTop: 0, color: 'var(--text-1)' }}>
                Energia que sobra depois do treino: {fmtEa(ea.average)} kcal por kg de massa magra, em média: {eaWord(ea.average)}.
              </p>
            ) : (
              <p className="v2-evo-nutri-p" style={{ marginTop: 0 }}>
                Sem dias com refeições para calcular a energia que sobra depois do treino.
              </p>
            )}
            {kind === 'trimestre' || kind === 'ano' ? (
              <p data-testid="eating-low-count" className="v2-evo-nutri-p">
                {low.length > 0
                  ? `Em ${low.length} ${plural(low.length, 'dia de treino', 'dias de treino')} sobrou pouca energia (abaixo de 30). Vê-os semana a semana no Mês.`
                  : 'Nenhum dia de treino ficou abaixo de 30.'}
              </p>
            ) : ea.nDays > 0 && (
              low.length > 0 ? (
                <>
                  <p className="v2-evo-nutri-sub">
                    Dias de treino com pouca energia (abaixo de 30)
                  </p>
                  <div data-testid="eating-low-days" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
                    {low.map((d) => (
                      <button
                        key={d.date}
                        type="button"
                        onClick={() => onViewDay?.(d.date)}
                        aria-label={`${dayChip(d.date)}: ${fmtEa(d.ea)} kcal por kg de massa magra, ver o dia`}
                        className="v2-evo-nutri-chip"
                      >
                        <StatusIcon status="below" />
                        <span style={{ fontWeight: 600 }}>{dayChip(d.date)}</span>
                        <span className="v2-num" style={{ color: 'var(--text-3)', fontWeight: 700 }}>{fmtEa(d.ea)}</span>
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                <p data-testid="eating-low-count" className="v2-evo-nutri-p">
                  Nenhum dia de treino ficou abaixo de 30.
                </p>
              )
            )}
            {(leanNote || ea.trainingDaysWithoutMeals > 0) && (
              <details className="v2-metodo" data-testid="eating-method">
                <summary>Como se conta</summary>
                {leanNote && (
                  <p data-testid="eating-lean-mass" className="v2-evo-nutri-small">
                    {leanNote}
                  </p>
                )}
                {ea.trainingDaysWithoutMeals > 0 && (
                  <p className="v2-evo-nutri-small">
                    {ea.trainingDaysWithoutMeals} {plural(ea.trainingDaysWithoutMeals, 'dia de treino sem refeições registadas não entra', 'dias de treino sem refeições registadas não entram')}.
                  </p>
                )}
              </details>
            )}
          </div>
        </>
      )}
    </NutritionChartCard>
  );
}
