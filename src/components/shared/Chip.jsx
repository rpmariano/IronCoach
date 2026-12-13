import React from 'react';
import { cn } from './Button';
import { haptic } from '../../utils/haptics';

/**
 * Componente Chip
 * Usado para filtros, seleções tipo "rádio" (toggles) e pills.
 * 
 * @param {Object} props
 * @param {boolean} [props.active=false] - Define o estado selecionado
 * @param {'accent'|'gym'|'run'|'nutrition'|'body'|'coach'|'light'} [props.variant='accent'] - A cor a usar quando ativo
 * @param {'full'|'xl'} [props.rounded='full'] - Arredondamento dos cantos (no v2 os dois dão o raio 8)
 */
export function Chip({
  active = false,
  variant = 'accent',
  children,
  className,
  // Sai do ...props para não chegar ao <button>; no v2 os dois valores dão o mesmo raio.
  // eslint-disable-next-line no-unused-vars
  rounded = 'full',
  onClick,
  ...props
}) {
  // v2 (lote 2, 2026-12-07): só tokens, raio 8 (os dois `rounded` dão o raio do v2), sem sombra.
  // Ficam classes do Tailwind (e não uma classe .v2-sh-*) para o `className` de quem usa poder
  // continuar a ajustar o padding e o tamanho por cima.
  const baseClasses = 'inline-flex items-center justify-center font-semibold text-xs px-4 py-2 border transition-colors cursor-pointer tap-44';

  const roundedClass = 'rounded-[var(--v2-radius)]';

  // Estilo por defeito para estado não ativo
  const inactiveClass = 'bg-[var(--surface-chip)] border-[var(--v2-rule)] text-[var(--v2-ink2)] hover:bg-[var(--surface-glass-hover)] hover:text-[var(--v2-ink)]';

  // Ativo: a tinta da cor (fundo e borda --tint-*-bg/-bd) e o texto na tinta do tema. Na própria cor,
  // sobre a tinta dela, ficava entre 3,9 e 4,2:1 (8.ª crítica; o mínimo é 4,5 nos três temas).
  const activeVariants = {
    // 'accent' é o nome histórico da variante por omissão; a cor é a da Carol.
    accent: 'bg-[var(--tint-coach-bg)] text-[var(--v2-ink)] border-[var(--tint-coach-bd)]',
    gym: 'bg-[var(--tint-gym-bg)] text-[var(--v2-ink)] border-[var(--tint-gym-bd)]',
    run: 'bg-[var(--tint-run-bg)] text-[var(--v2-ink)] border-[var(--tint-run-bd)]',
    nutrition: 'bg-[var(--tint-nutrition-bg)] text-[var(--v2-ink)] border-[var(--tint-nutrition-bd)]',
    body: 'bg-[var(--tint-body-bg)] text-[var(--v2-ink)] border-[var(--tint-body-bd)]',
    coach: 'bg-[var(--tint-coach-bg)] text-[var(--v2-ink)] border-[var(--tint-coach-bd)]',
    light: 'bg-[var(--surface-strong)] text-[var(--v2-ink)] border-transparent'
  };

  return (
    <button
      className={cn(baseClasses, roundedClass, active ? activeVariants[variant] : inactiveClass, className)}
      onClick={onClick ? (e) => { haptic('select'); onClick(e); } : undefined}
      {...props}
    >
      {children}
    </button>
  );
}

export default Chip;
