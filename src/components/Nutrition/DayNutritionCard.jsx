import React, { useEffect, useState } from 'react';
import { useFeature } from '../../utils/features';
import { dayLabel } from '../../utils/dayLabel';
import { ChevronLeft, ChevronRight, Check, ArrowDown, ArrowUp, Minus } from 'lucide-react';
import { AnimatedBar, useBarsReveal } from '../BI/period/AnimatedBar';
import { fmtNumber } from '../../utils/verdicts/shared';
import { NUTRI_COLOR, inkMix } from './NutritionChartCard';
import '../../styles/v2-evo-nutricao.css';

/* Um dia de nutrição contra o objetivo DESSE dia (bug #51, 2026-10-02): «se
   quiser saber qual era o objetivo de calorias ou outro macro, no dia de
   ontem, e saber se atingi objetivos, não temos como saber». As setas andam
   de dia em dia; o objetivo de cada dia vem do histórico
   (utils/goalHistory.js), não do perfil de hoje. */

/* As cores dos macros: os acentos dos temas (NUTRI_COLOR), não os neon da v1. */
const COLOR = NUTRI_COLOR;

const STATUS = {
  ok: { label: 'Dentro', Icon: Check, color: 'var(--ok)' },
  abaixo: { label: 'Abaixo', Icon: ArrowDown, color: 'var(--warn)' },
  acima: { label: 'Acima', Icon: ArrowUp, color: 'var(--warn)' },
  sem_registo: { label: 'Sem registo', Icon: Minus, color: 'var(--text-4)' },
};

/* 2026-10-04 (revisão no browser): toLocaleString('pt-PT') não agrupa
   números de 4 algarismos («2400»), e o resto do separador escreve «2 400».
   O formatador comum da app (fmtNumber) dá o mesmo espaço de milhar. */
const fmt = (n) => fmtNumber(Math.round(n), 0);

/** "Hoje", "Ontem", ou "qui, 1 out". */
export function dayTitle(dayISO, todayISO) {
  const ms = Date.parse(`${dayISO}T12:00:00Z`) - Date.parse(`${todayISO}T12:00:00Z`);
  const diff = Math.round(ms / 86400000);
  if (diff === 0) return 'Hoje';
  if (diff === -1) return 'Ontem';
  // Por extenso aqui: o «short» do pt-PT dá «quinta», e não «qui».
  const semana = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'][new Date(`${dayISO}T12:00:00Z`).getUTCDay()];
  return `${semana}, ${dayLabel(dayISO)}`;
}

/* Hoje ainda não acabou (2026-10-04): nem "Abaixo · 52%" nem "N objetivos
   atingidos" — um dia em curso não se julga. Diz-se o que já vai, sem estado. */
const IN_PROGRESS = { label: 'Até agora', Icon: null, color: 'var(--text-4)' };

/* 2026-12-07 (v2): o cartão é uma secção plana (um painel, sem contorno), os números em Barlow
   Condensed, os rótulos em frase, e o veredicto de hoje é a linha «Carol.» do v2 (o VerdictLine
   da v1 ficava escondido pelo v2-evolucao.css, que esconde as frases de veredicto do corpo).
   2026-10-05: o veredicto ("Hoje, até agora…") passa a viver DENTRO do cartão,
   por baixo do navegador de dias, como o PeriodSummary das outras vistas — antes
   ficava solto por cima do seletor Dia/Semana/Mês/Trimestre.
   As barras são AnimatedBar: crescem quando o separador assenta e o cartão está
   à vista, e mudar de dia com ‹ › desliza-as do valor anterior (300 ms). Um dia
   sem registo não tem barra: uma calha vazia ao lado de "Sem registo" não diz nada. */

export default function DayNutritionCard({
  dayISO, todayISO, rows, estimated = false, plan = null, verdict = null, onPrev, onNext,
}) {
  const bars = useBarsReveal();
  // A água tem interruptor (v1 lite): desligada, a linha dela sai.
  const waterOn = useFeature('water');
  const isToday = dayISO >= todayISO;
  // A água desligada não conta (17.ª crítica, P2): dizia «0 de 5» com quatro linhas à vista.
  const shown = rows.filter((r) => waterOn || r.key !== 'water');
  const hits = shown.filter((r) => r.status === 'ok').length;
  const recorded = shown.some((r) => r.status !== 'sem_registo');
  return (
    <section data-testid="day-nutrition-card" className="v2-evo-nutri-card v2-evo-nutri-day">
      <div className="v2-evo-nutri-daynav">
        <button type="button" onClick={onPrev} aria-label="Dia anterior" className="v2-evo-nutri-arrow">
          <ChevronLeft size={20} aria-hidden="true" />
        </button>
        <div className="text-center min-w-0">
          <p data-testid="day-nutrition-title" className="v2-evo-nutri-daytitle">{dayTitle(dayISO, todayISO)}</p>
          <p className="v2-evo-nutri-daysub">
            {isToday
              ? (recorded ? 'Ainda em curso, só conta quando acabar' : 'Ainda sem registos hoje')
              : (recorded ? `${hits} de ${shown.length} objetivos atingidos` : 'Sem registos neste dia')}
          </p>
        </div>
        <button type="button" onClick={onNext} disabled={isToday} aria-label="Dia seguinte" className="v2-evo-nutri-arrow">
          <ChevronRight size={20} aria-hidden="true" />
        </button>
      </div>

      {verdict?.text && (
        <div className="v2-say" data-testid="day-nutrition-say" data-tone={verdict.tone}>
          <i aria-hidden="true" />
          <p><span className="v2-who">Carol.</span> {verdict.text}</p>
        </div>
      )}

      <ul ref={bars.ref} className="v2-evo-nutri-rows" aria-label="Objetivos do dia">
        {shown.map((r, i) => {
          // Em hoje, só o que já vai ("Até agora · 52%"); sem registo continua a dizê-lo.
          const s = isToday && r.status !== 'sem_registo' ? IN_PROGRESS : STATUS[r.status];
          const pct = r.target > 0 ? Math.min(1, r.value / r.target) : 0;
          return (
            <li key={r.key} data-testid={`day-row-${r.key}`} data-status={r.status}>
              <div className="flex items-baseline justify-between gap-2">
                <span className="v2-evo-nutri-rowl">{r.label}</span>
                <span className="v2-evo-nutri-rowv">
                  {fmt(r.value)} <small>/ {fmt(r.target)} {r.unit}</small>
                </span>
              </div>
              <div className="flex items-center justify-end gap-2 mt-1.5">
                {r.status !== 'sem_registo' && (
                  <AnimatedBar testId="day-row-bar" pct={pct * 100} color={COLOR[r.key]} index={i} bars={bars} track={inkMix(10)} />
                )}
                {/* min-w em vez de largura fixa (2026-10-04): «Até agora · 25%» partia em duas linhas nos 92 px. */}
                <span className="v2-evo-nutri-rowst inline-flex items-center gap-1 shrink-0 min-w-[92px] justify-end" style={{ color: s.color }}>
                  {s.Icon && <s.Icon size={12} aria-hidden="true" />}
                  {s.label}{r.status !== 'sem_registo' && r.pct != null ? ` · ${r.pct}%` : ''}
                </span>
              </div>
            </li>
          );
        })}
      </ul>

      {plan && (
        <p data-testid="day-nutrition-plan" className="v2-evo-nutri-small" style={{ marginTop: 4, paddingTop: 10, borderTop: '1px solid var(--border-faint)' }}>
          O plano da Carol sugeria ~{fmt(plan.kcal)} kcal
          {plan.protein != null && plan.carbs != null && plan.fat != null ? ` · proteína ${plan.protein} g · hidratos ${plan.carbs} g · gordura ${plan.fat} g` : ''}.
        </p>
      )}
      {estimated && (
        <p data-testid="day-nutrition-estimated" className="v2-evo-nutri-small" style={{ marginTop: 8 }}>
          Objetivos aproximados: antes de 3 de outubro a app não guardava a mudança dos objetivos, por isso estes são os mais próximos que se conhecem.
        </p>
      )}
    </section>
  );
}
