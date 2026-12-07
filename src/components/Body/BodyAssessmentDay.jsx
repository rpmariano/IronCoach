import React, { useId, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  comparisonChoices,
  resolveComparison,
  compareAssessments,
  daysBetweenISO,
  fmtDayShort,
  fmtWeekdayDay,
  fmtDaysCount,
  fmtMetric,
  isoDay,
} from '../../utils/body';
import '../../styles/v2-components.css';
import '../../styles/v2-evo-corpo.css';

/**
 * O "Dia" do Corpo = UMA AVALIAÇÃO (2026-10-04, decisão D1 do plano da
 * Evolução, aprovada com esta alteração).
 *
 * - ‹ › saltam de avaliação em avaliação — não de dia em dia: com uma
 *   pesagem por semana, andar por dias era tocar seis vezes em dias vazios.
 *   ‹ desativa-se na primeira, › na mais recente. Abre na mais recente.
 * - Mostra TODAS as métricas registadas nessa avaliação, cada uma com a
 *   diferença face à avaliação de referência: por omissão a ANTERIOR; o
 *   seletor "Comparar com…" (um <select> nativo — acessível de origem, 44 px)
 *   troca-a por "a primeira", "há ~3 meses" ou qualquer outra anterior.
 * - A cor diz se a mudança é boa: pela direção do objetivo do perfil se houver
 *   (goal_<métrica>), senão pela da métrica (gordura a descer, músculo a
 *   subir); o peso sem objetivo fica neutro. Abaixo do limiar de ruído da
 *   balança é "igual" (BODY_METRICS[].noise). A cor nunca vai sozinha: o
 *   leitor de ecrã ouve "no bom sentido" / "no sentido contrário".
 * - Diz quantos dias separam as duas avaliações ("23 dias entre as duas").
 * - Uma pesagem de hoje é um facto fechado e conta (não há "hoje ainda não
 *   acabou" aqui).
 *
 * Props: assessments (ordem cronológica, de sortAssessments), profile, todayISO.
 */

/* Design v2 (2026-12-07): um só painel plano (.v2-panel), as métricas em linhas com filete e os
   números em .v2-num; a cor da diferença vem do data-tone (v2-evo-corpo.css: --ok / --warn). */

const TONE_WORD = { good: 'no bom sentido', bad: 'no sentido contrário', neutral: '' };
const ARROW = { up: '▲', down: '▼', flat: '=' };

/** "Hoje" / "Ontem" / "qui, 1 out". */
export function assessmentTitle(iso, todayISO) {
  if (iso === todayISO) return 'Hoje';
  if (todayISO && daysBetweenISO(iso, todayISO) === 1) return 'Ontem';
  return fmtWeekdayDay(iso, todayISO);
}

/** Texto de uma opção do "Comparar com…": "12 set (23 dias antes)". */
function optionDate(sorted, i, curISO, todayISO) {
  const d = isoDay(sorted[i]);
  const gap = daysBetweenISO(d, curISO);
  return `${fmtDayShort(d, todayISO)} (${gap === 0 ? 'no mesmo dia' : `${fmtDaysCount(gap)} antes`})`;
}

function DiffText({ row, refDate, todayISO }) {
  const m = row.metric;
  if (row.refValue === null) {
    return (
      <span className="v2-evo-corpo-diff is-none">
        {`sem leitura a ${fmtDayShort(refDate, todayISO)}`}
      </span>
    );
  }
  const { cmp } = row;
  const dir = cmp.direction;
  const abs = Math.abs(cmp.diff);
  const amount = fmtMetric(m, abs);
  const spoken = dir === 'flat'
    ? `igual (diferença dentro do erro da medição)`
    : `${dir === 'up' ? 'subiu' : 'desceu'} ${amount}${TONE_WORD[cmp.tone] ? `, ${TONE_WORD[cmp.tone]}` : ''}`;
  return (
    <span data-testid={`body-day-diff-${m.key}`} data-tone={cmp.tone} data-direction={dir} className="v2-evo-corpo-diff">
      <span aria-hidden="true">{dir === 'flat' ? '= igual' : `${ARROW[dir]} ${amount}`}</span>
      <span className="sr-only">{spoken}</span>
    </span>
  );
}

export default function BodyAssessmentDay({ assessments = [], profile, todayISO }) {
  const sorted = assessments;
  const total = sorted.length;
  const selectId = useId();
  // null = a mais recente (abre sempre aí — D1); um id fixa a escolhida.
  const [selectedId, setSelectedId] = useState(null);
  const [mode, setMode] = useState('prev');

  const found = selectedId == null ? -1 : sorted.findIndex((a) => String(a.id) === String(selectedId));
  const index = found >= 0 ? found : total - 1;
  const cur = sorted[index];
  const curISO = isoDay(cur);

  const choices = useMemo(() => comparisonChoices(sorted, index), [sorted, index]);
  const refIndex = useMemo(() => resolveComparison(sorted, index, mode), [sorted, index, mode]);
  const ref = refIndex === null ? null : sorted[refIndex];
  const refISO = ref ? isoDay(ref) : null;
  const rows = useMemo(() => compareAssessments(cur, ref, profile), [cur, ref, profile]);

  if (!cur) return null;

  const go = (i) => setSelectedId(sorted[i]?.id ?? null);
  const canPrev = index > 0;
  const canNext = index < total - 1;
  // O que o <select> mostra: um modo que deixou de existir aqui (um id que já
  // não é anterior, "há ~3 meses" sem avaliação perto) mostra "A anterior" —
  // que é também a referência que resolveComparison usa nesse caso.
  const modeValue = (mode.startsWith('id:') && !choices.earlier.some((i) => `id:${sorted[i].id}` === mode))
    || (mode === 'quarter' && choices.quarter === null)
    || (mode === 'first' && choices.first === null)
    ? 'prev'
    : mode;
  const gap = refISO ? daysBetweenISO(refISO, curISO) : null;
  const anyFlat = rows.some((r) => r.cmp?.direction === 'flat');
  const anyColor = rows.some((r) => r.cmp && r.cmp.tone !== 'neutral');

  return (
    <section aria-label="Avaliação" data-testid="body-day" className="v2-panel v2-evo-corpo-day">
      <div className="v2-evo-corpo-day-head">
        <button
          type="button"
          className="v2-evo-corpo-arrow"
          aria-label="Avaliação anterior"
          aria-disabled={!canPrev}
          disabled={!canPrev}
          onClick={canPrev ? () => go(index - 1) : undefined}
        >
          <ChevronLeft size={20} aria-hidden="true" />
        </button>
        <div aria-live="polite" className="v2-evo-corpo-when">
          <div className="v2-evo-corpo-title" data-testid="body-day-title">
            {assessmentTitle(curISO, todayISO)}
          </div>
          <div className="v2-evo-corpo-pos">
            {`Avaliação ${index + 1} de ${total}${index === total - 1 ? ' · a mais recente' : ''}`}
          </div>
        </div>
        <button
          type="button"
          className="v2-evo-corpo-arrow"
          aria-label="Avaliação seguinte"
          aria-disabled={!canNext}
          disabled={!canNext}
          onClick={canNext ? () => go(index + 1) : undefined}
        >
          <ChevronRight size={20} aria-hidden="true" />
        </button>
      </div>

      {ref ? (
        <div className="v2-evo-corpo-cmp">
          <label htmlFor={selectId} className="v2-evo-corpo-cmp-l">
            {/* "Comparar com…" (D1); as reticências não entram no nome lido. */}
            Comparar com<span aria-hidden="true">…</span>
          </label>
          <span className="v2-evo-corpo-select">
            <select
              id={selectId}
              value={modeValue}
              onChange={(e) => setMode(e.target.value)}
              data-testid="body-day-compare"
            >
              <option value="prev">{`A anterior · ${optionDate(sorted, choices.previous, curISO, todayISO)}`}</option>
              {choices.quarter !== null && (
                <option value="quarter">{`Há ~3 meses · ${optionDate(sorted, choices.quarter, curISO, todayISO)}`}</option>
              )}
              {choices.first !== null && (
                <option value="first">{`A primeira · ${optionDate(sorted, choices.first, curISO, todayISO)}`}</option>
              )}
              <optgroup label="Todas as anteriores">
                {choices.earlier.map((i) => (
                  <option key={String(sorted[i].id ?? i)} value={`id:${sorted[i].id}`}>
                    {optionDate(sorted, i, curISO, todayISO)}
                  </option>
                ))}
              </optgroup>
            </select>
          </span>
          <p data-testid="body-day-gap" className="v2-evo-corpo-gap">
            {gap === 0
              ? `${fmtDayShort(refISO, todayISO)} e ${fmtDayShort(curISO, todayISO)} · no mesmo dia`
              : `${fmtDayShort(refISO, todayISO)} → ${fmtDayShort(curISO, todayISO)} · ${fmtDaysCount(gap)} entre as duas`}
          </p>
        </div>
      ) : (
        <p data-testid="body-day-first" className="v2-evo-corpo-first">
          Esta é a primeira avaliação registada. Ainda não há outra anterior para comparar.
        </p>
      )}

      <ul className="v2-evo-corpo-rows">
        {rows.map((r) => {
          const m = r.metric;
          const aria = [
            `${m.label}: ${fmtMetric(m, r.value)}`,
            r.goal != null ? `objetivo ${fmtMetric(m, r.goal)}` : null,
          ].filter(Boolean).join(', ');
          return (
            <li key={m.key} data-testid={`body-day-row-${m.key}`} className="v2-evo-corpo-row">
              <span className="v2-evo-corpo-row-l">
                <span className="sr-only">{`${aria}; `}</span>
                <span aria-hidden="true" className="v2-evo-corpo-row-name">{m.label}</span>
                {r.goal != null && (
                  <span aria-hidden="true" className="v2-evo-corpo-row-goal">
                    {`objetivo ${fmtMetric(m, r.goal)}`}
                  </span>
                )}
              </span>
              <span className="v2-evo-corpo-row-r">
                <span aria-hidden="true" className="v2-num v2-evo-corpo-row-v" data-testid={`body-day-value-${m.key}`}>
                  {fmtMetric(m, r.value)}
                </span>
                {ref && <DiffText row={r} refDate={refISO} todayISO={todayISO} />}
              </span>
            </li>
          );
        })}
      </ul>

      {ref && (anyColor || anyFlat) && (
        <p className="v2-evo-corpo-legend">
          {[
            anyColor ? 'A verde, no bom sentido (o do teu objetivo, ou o da métrica); a coral, no sentido contrário.' : null,
            anyFlat ? 'Diferenças abaixo do erro da balança contam como iguais.' : null,
          ].filter(Boolean).join(' ')}
        </p>
      )}
    </section>
  );
}

