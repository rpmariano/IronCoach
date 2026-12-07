import React from 'react';
import ChartFrame from './ChartFrame';
import '../../styles/v2-components.css';
import '../../styles/v2-partilhadas.css';

/**
 * EmptyModuleState — o cartão de "sem dados" dos dashboards (ponto 7 do
 * redesenho 6c; auditoria, achados 9 "nenhum estado vazio" e 10 "nenhum
 * estado de espera ou de erro").
 *
 * Replica o cartão do mock "Dashboard · sem dados": tracejado (não é um
 * cartão de conteúdo — é a ausência dele), ícone do módulo num círculo,
 * título, uma frase que explica o que falta, e o convite a registar. O
 * botão leva a cor do módulo e os 44px do piso de toque (ponto 2).
 *
 * Antes disto, um dashboard sem registos no período mostrava gráficos a
 * zero, cartões partidos (o `IntensityDonut` só com o anel vazio) ou, no
 * Corpo, um `return` antecipado que engolia a frase de veredicto e o
 * filtro de período. Passa a ser sempre a mesma peça.
 *
 * Props:
 *   icon        nó — o ícone lucide do módulo (15–22px)
 *   tone        'run' | 'gym' | 'nutrition' | 'body' | 'race' | 'coach'
 *               — a cor do ícone; sem tom, fica na cor da marca
 *   title       string — "Ainda não há dados" (o texto do mock)
 *   children    o texto que diz o que falta
 *   actionLabel string — rótulo do botão ("Registar corrida")
 *   onAction    função — normalmente setOpenCreationMode('run'|...)
 */
export default function EmptyModuleState({
  icon,
  tone,
  title = 'Ainda não há dados',
  children,
  actionLabel,
  onAction,
  className = '',
  style,
  ...rest
}) {
  const color = tone ? `var(--${tone})` : 'var(--brand)';
  /* v2 (4.ª crítica, P2; lote 2, 2026-12-07, só v2): um painel liso de raio 8 sem tracejado, e o botão
     neutro (não cheio com a cor do módulo); a cor do módulo fica só no ícone, como marca pequena. */
  return (
    <div
      data-testid="empty-module-state"
      data-tone={tone || 'brand'}
      className={`v2-sh-empty shrink-0 ${className}`.trim()}
      style={style}
      {...rest}
    >
      {icon && (
        <span aria-hidden="true" className="v2-sh-empty-icon" style={{ color }}>
          {icon}
        </span>
      )}

      <div className="v2-sh-empty-title" style={{ marginTop: icon ? 14 : 0 }}>
        {title}
      </div>

      {children && <p className="v2-sh-empty-text">{children}</p>}

      {actionLabel && onAction && (
        <button type="button" onClick={onAction} className="v2-btn is-quiet v2-sh-empty-action" data-testid="empty-module-action">
          {actionLabel}
        </button>
      )}
    </div>
  );
}

/**
 * A moldura de um gráfico SEM dados: o mesmo `ChartFrame` de sempre, com o
 * número a "—" e a área do gráfico tracejada — como os anéis tracejados do
 * `StatusCard empty` do Início. Substitui os gráficos a zero, que mentiam
 * (uma barra a zero lê-se como "treinaste zero", não como "não sei").
 */
export function EmptyChartFrame({ label, hint, unit, height = 176, footer, ...rest }) {
  return (
    <ChartFrame
      label={label}
      hint={hint}
      value="—"
      unit={unit}
      valueColor="var(--text-4)"
      height={height}
      footer={footer}
      {...rest}
    >
      <div data-testid="empty-plot" aria-hidden="true" className="v2-sh-empty-plot" />
    </ChartFrame>
  );
}
