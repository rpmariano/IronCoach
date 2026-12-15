import React from 'react';
import { useDesignV2 } from '../../utils/designV2';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

/**
 * Utilitário para fundir classes Tailwind
 */
export function cn(...inputs) {
  return twMerge(clsx(inputs));
}

/**
 * Tinta (cor do texto) sobre a cor cheia de cada significado.
 *
 * O handoff é explícito: "o texto sobre a cor cheia é escuro
 * (--race-ink, --coach-ink); o texto sobre a tinta a 16% é a própria cor".
 * O variant="module" pintava-se de `text-white` sobre as cores cheias dos
 * módulos, que são todas claras — medido: 1,59:1 sobre --run (#2ee0ff),
 * 1,88:1 sobre --gym, 2,69:1 sobre --nutrition, 2,83:1 sobre --body,
 * 1,67:1 sobre --race, 1,81:1 sobre --coach. Com a tinta certa: 10,1 · 8,9 ·
 * 6,5 · 6,0 · 11,0 · 8,9:1.
 *
 * A ordem importa: `--mod-corrida-to` tem de cair na regra da corrida antes
 * de qualquer outra, e um gradiente que mencione duas cores fica com a
 * primeira que casar.
 */
const MODULE_INKS = [
  [/--(?:coach|mod-coach|grad-coach)/, 'var(--coach-ink)'],
  [/--(?:race|mod-prova|grad-race)/, 'var(--race-ink)'],
  [/--(?:run|mod-corrida)/, 'var(--run-ink)'],
  [/--(?:gym|mod-ginasio)/, 'var(--gym-ink)'],
  [/--(?:nutrition|mod-nutricao)/, 'var(--nutrition-ink)'],
  [/--(?:body|mod-corpo)/, 'var(--body-ink)'],
  [/--(?:ok|green)\b/, 'var(--ok-ink)'],
  [/--warn/, 'var(--warn-ink)'],
  [/--danger/, 'var(--danger-ink)'],
];

/**
 * Descobre a tinta a usar a partir do valor de `moduleColor`.
 * Aceita `var(--x)`, gradientes e `color-mix(...)`. Um valor que não se
 * reconheça (hex solto, cor nova) fica com --coach-ink: é a omissão segura,
 * porque todas as cores de significado desta app são claras.
 */
export function resolveModuleInk(moduleColor) {
  if (!moduleColor) return 'var(--text-1)';
  const found = MODULE_INKS.find(([re]) => re.test(moduleColor));
  return found ? found[1] : 'var(--coach-ink)';
}

/**
 * Componente Base de Botão
 * Centraliza o design e o feedback tátil da aplicação.
 * 
 * @param {Object} props
 * @param {'primary'|'secondary'|'outline'|'ghost'|'danger'|'danger-ghost'|'danger-outline'|'light'|'light-danger'|'icon'} [props.variant='primary']
 * @param {'sm'|'md'|'lg'|'icon'} [props.size='md']
 * @param {string} [props.moduleColor] - A css variable or valid color for 'module' variant background
 * @param {boolean} [props.isLoading=false]
 * @param {boolean} [props.disabled=false]
 * @param {string} [props.className]
 * @param {React.ReactNode} [props.children]
 * @param {React.ReactNode} [props.icon] - Ícone opcional (ex: Lucide)
 */
// As cores de módulo que, no v2, já não enchem um botão (a prova e a Carol ficam de fora).
const MODULE_FILL_RE = /--(mod-(corrida|ginasio|nutricao|corpo|descanso)|run|gym|nutrition|body)\b/;

/**
 * Design v2: a classe do papel de cada variante (o mapa «de → para» do r32, lote 3).
 *   primary              → .v2-btn
 *   secondary, light,
 *   outline              → .v2-btn.is-quiet
 *   danger               → .v2-btn.is-danger
 *   light-danger,
 *   danger-ghost,
 *   danger-outline       → .v2-btn.is-danger-quiet
 *   ghost                → .v2-act (ação de texto)
 *   module               → a cor do módulo, sem gradiente: a prova é .is-race, a Carol .is-coach;
 *                          corrida, ginásio, nutrição e corpo ficam discretos (.is-quiet) com o ícone
 *                          na cor do módulo; outra cor qualquer fica o primário.
 * Devolve { cls, iconColor? }.
 */
export function v2ButtonRole(variant, moduleColor) {
  switch (variant) {
    case 'secondary':
    case 'light':
    case 'outline':
      return { cls: 'v2-btn is-quiet' };
    case 'danger':
      return { cls: 'v2-btn is-danger' };
    case 'light-danger':
    case 'danger-ghost':
    case 'danger-outline':
      return { cls: 'v2-btn is-danger-quiet' };
    case 'ghost':
      return { cls: 'v2-act' };
    case 'module': {
      const c = typeof moduleColor === 'string' ? moduleColor : '';
      if (/--(?:race|mod-prova|grad-race)/.test(c)) return { cls: 'v2-btn is-race' };
      if (/--(?:coach|mod-coach|grad-coach)/.test(c)) return { cls: 'v2-btn is-coach' };
      if (MODULE_FILL_RE.test(c)) return { cls: 'v2-btn is-quiet', iconColor: c };
      return { cls: 'v2-btn' };
    }
    default:
      return { cls: 'v2-btn' };
  }
}

export function Button({
  children,
  className,
  variant = 'primary',
  size = 'md',
  moduleColor,
  isLoading = false,
  disabled = false,
  // A gravar, o botão fica com o foco (aria-disabled, não disabled): desativado, o foco caía no body
  // (16.ª crítica, P2). Quem o usa trava o segundo toque.
  keepFocusWhileLoading = false,
  icon,
  style,
  ...props
}) {
  // O Design v2: o botão destrutivo em vermelho liso (.v2-btn-danger em v2.css: a tinta --danger-ink
  // sobre --danger, os dois do tema, AA nos três).
  const v2 = useDesignV2();
  // Base classes (layout, transitions, and touch feedback)
  const baseClasses = 'inline-flex items-center justify-center font-bold transition-all active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none disabled:active:scale-100';

  // Variants (Colors & Styles)
  const variants = {
    // --accent é claro (ver globals.css: é um alias de --coach). Texto claro
    // por cima dava 2,06:1; a tinta (--accent-on) dá 8,91:1. O hover escurece
    // o fundo para --accent-dark, que já é escuro — daí a tinta clara no hover.
    primary: 'bg-[var(--accent)] text-[var(--accent-on)] hover:bg-[var(--accent-dark)] hover:text-[var(--text-1)] shadow-sm',
    secondary: 'bg-[var(--surface-strong)] text-[var(--text-2)] hover:bg-[var(--surface-glass-hover)]',
    outline: 'border-2 border-[var(--border-glass-strong)] text-[var(--text-3)] hover:bg-[var(--surface-strong)] hover:text-[var(--text-1)]',
    ghost: 'bg-transparent text-[var(--text-3)] hover:text-[var(--text-2)] hover:bg-[var(--surface-glass)]',
    danger: 'bg-[var(--tint-danger-bg)] text-[var(--danger)] hover:bg-[var(--tint-danger-bg-hover)]',
    'danger-ghost': 'bg-transparent text-[var(--danger)] hover:bg-[var(--tint-danger-bg)]',
    'danger-outline': 'border border-[var(--tint-danger-bd)] text-[var(--danger)] hover:bg-[var(--tint-danger-bg)]',
    light: 'bg-[var(--surface-faint)] hover:bg-[var(--surface-soft)] text-[var(--text-2)] font-semibold border border-[var(--border-glass)]',
    // bg-red-50/border-red-200 eram cores do tema claro original — só o
    // "light" (bg-white/border-slate-200) tem um override global para dark
    // mode (globals.css), por isso este "light-danger" ficava sempre um
    // bloco rosa-claro opaco ao lado do "Editar" já adaptado. Direto em
    // rgba (não depende de nenhum override) e no mesmo espírito translúcido
    // do "danger", mas com borda para pesar visualmente como o "light" ao lado.
    'light-danger': 'bg-[var(--tint-danger-bg)] hover:bg-[var(--tint-danger-bg-hover)] text-[var(--danger)] font-bold border border-[var(--tint-danger-bd)]',
    // A cor do texto é a tinta do módulo, resolvida a partir do moduleColor
    // (resolveModuleInk, acima) e aplicada por style — não dá para a pôr numa
    // classe estática porque depende do valor recebido.
    module: 'shadow-sm', // bg e color são setados via style
    icon: 'bg-[var(--surface-strong)] text-[var(--text-3)] hover:bg-[var(--surface-glass-hover)] hover:text-[var(--text-1)] rounded-full'
  };

  // Sizes
  const sizes = {
    sm: 'text-xs px-3 py-1.5 rounded-xl tap-44 gap-1.5', // ensures 44px touch target if needed
    md: 'text-sm px-4 py-3 rounded-2xl tap-h-44 gap-2',
    lg: 'text-base px-6 py-3.5 rounded-3xl tap-h-44 gap-2',
    // 44px (--tap), nao 40 - piso de toque do ponto 2 do handoff.
    icon: 'w-11 h-11 rounded-full flex-shrink-0'
  };

  /* Design v2 (P2 da 2.ª crítica, 2026-11-26): as cores dos módulos (corrida, ginásio, nutrição,
     corpo) deixam de encher botões; o botão fica discreto (o painel, o filete, a tinta) e a cor do
     módulo fica só no ícone. A Carol, a prova e a tinta neutra continuam como estão. */
  const moduleQuiet = v2 && variant === 'module' && typeof moduleColor === 'string' && MODULE_FILL_RE.test(moduleColor);

  /* Design v2, o conjunto fechado (r32, lote 3, 2026-12-08): o Button devolve a classe do papel e
     deixa de ter cores, raios e sombras próprios. A caixa (largura, margens) continua a vir de quem
     chama, por utilitários; o v2-components.css põe a caixa da .v2-btn numa camada abaixo deles. */
  if (v2 && variant !== 'icon' && size !== 'icon') {
    const papel = v2ButtonRole(variant, moduleColor);
    const iconColor = papel.iconColor;
    return (
      <button
        className={cn(papel.cls, papel.cls.startsWith('v2-btn') && size === 'sm' && 'is-sm', 'is-ic is-auto', 'mt-0', className)}
        disabled={disabled || (isLoading && !keepFocusWhileLoading)}
        style={style}
        {...props}
      >
        {isLoading ? (
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent shrink-0" />
        ) : icon ? (
          <span className="shrink-0 inline-flex" style={iconColor ? { color: iconColor } : undefined}>{icon}</span>
        ) : null}
        {children}
      </button>
    );
  }
  // Suporte para variante 'module' com cor injetada
  const inlineStyle = moduleQuiet
    ? style
    : variant === 'module'
    ? { color: resolveModuleInk(moduleColor), ...(moduleColor ? { background: moduleColor } : null), ...style }
    : style;

  return (
    <button
      className={cn(baseClasses, v2 && variant === 'danger' ? 'v2-btn-danger' : moduleQuiet ? 'v2-btn-module' : variants[variant], sizes[size], className)}
      disabled={disabled || (isLoading && !keepFocusWhileLoading)}
      style={inlineStyle}
      {...props}
    >
      {isLoading ? (
        <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent shrink-0" />
      ) : icon ? (
        <span className={cn("shrink-0", children ? '' : '')} style={moduleQuiet ? { color: moduleColor } : undefined}>{icon}</span>
      ) : null}
      {children}
    </button>
  );
}

export default Button;
