import React from 'react';
import '../../styles/v2-bi.css';

/* O mosaico de um KPI no Design v2: o painel do tema, o número grande em .v2-num, o rótulo por
   baixo e a variação numa linha. Sem vidro, sombra nem a fita de cor por cima: a cor do módulo
   fica num ponto ao lado do rótulo. */
const STATUS_COLOR = {
  safe: 'var(--ok)',
  caution: 'var(--warn)',
  danger: 'var(--danger)',
};

export default function KPICard({
  label,
  value,
  unit,
  delta,
  status = 'neutral',
  icon: Icon,
  moduleColor,
  className = '',
}) {
  const isPositive = delta > 0;
  const isNegative = delta < 0;

  // Quando o chamador passa um `status` real (ex.: compliance de macros),
  // a cor do delta segue esse estado em vez do sinal bruto — "comer 150%
  // do alvo calórico" não é uma seta verde só porque o número é positivo.
  // Sem `status` explícito (ex.: peso, BF%), mantém o critério antigo:
  // sinal do delta é que decide a cor.
  const deltaColor = status !== 'neutral'
    ? (STATUS_COLOR[status] || 'var(--v2-ink2)')
    : (isPositive ? 'var(--ok)' : isNegative ? 'var(--danger)' : 'var(--v2-ink2)');

  return (
    <div className={`v2-bi-kpi ${className}`.trim()} data-testid="kpi-card">
      <div className="v2-bi-kpi-top">
        <span className="v2-bi-kpi-l">
          {moduleColor && <i className="v2-dot" style={{ background: moduleColor }} aria-hidden="true" />}
          {label}
        </span>
        {Icon && <Icon size={16} className="v2-bi-kpi-ic" aria-hidden="true" />}
      </div>
      <div className="v2-bi-kpi-n">
        <b className="v2-num">{value}</b>
        {unit && <span>{unit}</span>}
      </div>
      {(delta !== undefined || status !== 'neutral') && (
        <div className="v2-bi-kpi-foot">
          {delta !== undefined && (
            <span className="v2-num" style={{ color: deltaColor }}>
              {isPositive && '▲ '}
              {isNegative && '▼ '}
              {!isPositive && !isNegative && '= '}
              {Math.abs(delta)}%
            </span>
          )}
          {STATUS_COLOR[status] && <i className="v2-dot" style={{ background: STATUS_COLOR[status] }} aria-hidden="true" />}
        </div>
      )}
    </div>
  );
}
