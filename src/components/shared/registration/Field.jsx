import React, { createContext, forwardRef, useCallback, useContext, useId, useLayoutEffect, useRef } from 'react';
import { scrollBehavior } from '../../../utils/scrollBehavior';
import '../../../styles/v2-registo-partilhado.css';

/* O campo e o bloco dos registos — o padrão da Nutrição (MealRegistration), extraído para os
   outros registos o usarem em vez de cada um repetir as classes:
   · Field: a etiqueta (por cima, .v2-regsh-lbl) + o controlo, ligados por id;
   · FieldInput / FieldTextarea: a caixa — o poço do v2, contorno, raio 8, o anel de foco do v2;
     alvo de 44 px; o texto quebra (textarea) em vez de gerar scroll lateral; ao focar, o campo
     fica visível por cima do teclado do telemóvel (keepVisible);
   · FieldBlock: o bloco separado — só o filete, para agrupar campos de um mesmo item. */

// 16 px em literal (não `text-base`: nos tokens da app text-base = 13.5 px): abaixo de 16 px o Safari do
// iOS faz zoom ao focar o campo.
// v2 (lote 3): o poço do v2 (--input-bg, --border-control), raio 8, sem sombra; o foco é o anel do v2.
// Dentro de um registo (.reg-form, globals.css) o fundo e o contorno vêm dos tokens do poço, que o
// v2.css também define por tema.
export const FIELD_CLS = 'w-full min-h-[var(--tap)] bg-[var(--input-bg)] border border-[var(--border-control)] rounded-[var(--v2-radius)] px-3 py-2.5 text-[16px] text-[var(--v2-ink)] placeholder-[var(--text-placeholder)] outline-none focus:border-[var(--v2-focus)] disabled:opacity-60 disabled:cursor-not-allowed transition-colors';
// Sem fundo: o bloco vive dentro de um passo (o painel), e um painel dentro de outro não se usa no v2.
export const BLOCK_CLS = 'rounded-[var(--v2-radius)] border border-[var(--v2-rule)] p-3';

/** Põe o campo à vista quando ganha o foco: o teclado do telemóvel demora ~300 ms a abrir e tapa o
 *  que está por baixo. Rola para o centro quando abre, e outra vez se o ecrã visível encolher. */
export function keepVisible(el, { delay = 300 } = {}) {
  if (!el || typeof el.scrollIntoView !== 'function') return;
  const run = () => { if (el.isConnected) el.scrollIntoView({ block: 'center', behavior: scrollBehavior() }); };
  setTimeout(run, delay);
  const vv = typeof window !== 'undefined' ? window.visualViewport : null;
  if (vv?.addEventListener) {
    const onResize = () => { if (document.activeElement === el) run(); };
    vv.addEventListener('resize', onResize, { once: true });
  }
}

/* Um só padrão de erro nos registos (9.ª crítica): quem valida diz o id do campo, e o campo marca-se
   sozinho (aria-invalid, o contorno vermelho) e aponta para a frase. { field, errorId } | null. */
export const FieldErrorContext = createContext(null);
function useFieldError(props) {
  const err = useContext(FieldErrorContext);
  const mine = !!err?.field && err.field === props.id;
  return {
    'aria-invalid': props['aria-invalid'] || mine || undefined,
    'aria-describedby': props['aria-describedby'] || (mine ? err.errorId : undefined),
  };
}

const withKeepVisible = (onFocus) => (e) => {
  keepVisible(e.currentTarget);
  onFocus?.(e);
};

export const FieldInput = forwardRef(function FieldInput({ className = '', onFocus, ...props }, ref) {
  return <input ref={ref} onFocus={withKeepVisible(onFocus)} className={`${FIELD_CLS} ${className}`.trim()} {...props} {...useFieldError(props)} />;
});

/* Bug #96 (2026-11-01, print do Rui): o objetivo vindo do plano ficava numa caixa de 2 linhas com
   scroll interno, cortado a meio, e a letra parecia maior e mais carregada do que a do nome.
   · Cresce com o texto (valor inicial e ao escrever), sem scroll interno, até `maxHeight` px; daí
     em diante, e só aí, faz scroll. Em JS e não `field-sizing: content`, que o Safari do iOS não tem.
   · A mesma altura de linha do campo de uma linha (24 px, não `leading-snug`), e `text-size-adjust`
     a 100%: o Chrome do Android aumenta ("font boosting") blocos de texto longos — o input de uma
     linha nunca, a textarea com uma frase comprida sim. */
export const TEXTAREA_MAX_HEIGHT = 240;

export function fitTextarea(el, maxHeight = TEXTAREA_MAX_HEIGHT) {
  if (!el) return;
  el.style.height = 'auto';
  const full = el.scrollHeight;
  const next = Math.min(full, maxHeight);
  // scrollHeight é 0 sem layout (testes): fica a altura das `rows`.
  if (next > 0) el.style.height = `${next}px`;
  el.style.overflowY = full > maxHeight ? 'auto' : 'hidden';
}

export const FieldTextarea = forwardRef(function FieldTextarea({ className = '', onFocus, onInput, rows = 2, maxHeight = TEXTAREA_MAX_HEIGHT, value, ...props }, ref) {
  const inner = useRef(null);
  const setRef = useCallback((el) => {
    inner.current = el;
    if (typeof ref === 'function') ref(el);
    else if (ref) ref.current = el;
  }, [ref]);
  // O valor inicial (do plano, do Armário) e cada mudança de fora ajustam a altura.
  useLayoutEffect(() => { fitTextarea(inner.current, maxHeight); }, [value, maxHeight]);
  return (
    <textarea
      ref={setRef}
      rows={rows}
      value={value}
      onFocus={withKeepVisible(onFocus)}
      onInput={(e) => { fitTextarea(e.currentTarget, maxHeight); onInput?.(e); }}
      className={`${FIELD_CLS} resize-none leading-6 [-webkit-text-size-adjust:100%] [text-size-adjust:100%] ${className}`.trim()}
      {...props}
      {...useFieldError(props)}
    />
  );
});

/** Etiqueta + controlo. `children` é uma função (id) => controlo, para o par label/id ficar ligado. */
export function Field({ label, hint = null, className = '', children }) {
  const id = useId();
  return (
    <div className={`min-w-0 ${className}`.trim()}>
      <label htmlFor={id} className="v2-regsh-lbl">{label}</label>
      {children(id)}
      {hint && <p className="v2-regsh-hint">{hint}</p>}
    </div>
  );
}

export function FieldBlock({ className = '', children, ...rest }) {
  return <div className={`${BLOCK_CLS} ${className}`.trim()} {...rest}>{children}</div>;
}

export const FieldSelect = forwardRef(function FieldSelect({ className = '', ...props }, ref) {
  return <select ref={ref} className={`${FIELD_CLS} ${className}`.trim()} {...props} {...useFieldError(props)} />;
});

/** Põe o cursor no fim do campo ao focar (bug #100: nas gramas, para apagar os números com o
 *  backspace sem ter de ir ao fim). Só num campo de texto: um <input type="number"> não aceita
 *  setSelectionRange — por isso as gramas são texto com inputMode numérico. Corre depois do toque
 *  (o toque põe o cursor onde se tocou) e de novo no fim do toque. */
export function caretToEnd(el) {
  if (!el) return;
  const run = () => {
    if (document.activeElement !== el) return;
    const n = String(el.value ?? '').length;
    try { el.setSelectionRange(n, n); } catch { /* tipo sem seleção: fica onde está */ }
  };
  setTimeout(run, 0);
  el.addEventListener('pointerup', () => setTimeout(run, 0), { once: true });
}
