import React, { createContext, forwardRef, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { scrollBehavior } from '../../../utils/scrollBehavior';
import { numberFromText, numberTextProblem, textFromNumber, unitFromLabel, writtenUnit } from '../../../utils/numberText';
import { fieldsSummary, labelInSentence } from '../../../utils/fieldsSummary';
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
   sozinho (aria-invalid, o contorno vermelho) e aponta para a frase. { field, errorId, message } | null:
   com `message`, o campo também a mostra por baixo (11.ª crítica: no campo e na barra). */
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

/* «10-5» num <input type="number"> fica à vista, mas o browser entrega '' (badInput): parecia escrito e
   não contava. Diz-se ao sair do campo e ao guardar (11.ª crítica, P2). */
export const BAD_NUMBER_TEXT = numberTextProblem('decimal');
/** A frase do número que não se lê neste campo, ou null se se lê. */
export const unreadableText = (el) => (isUnreadableNumber(el) ? numberTextProblem(el.dataset?.number, el.value, el.dataset?.unit || null) : null);
export const isUnreadableNumber = (el) => (el?.dataset?.number
  ? numberFromText(el.dataset.number, el.value, el.dataset.unit || null) === null
  : el?.type === 'number' && !!el.validity?.badInput);
export const fieldErrorIdOf = (id) => `${id}-erro`;

/* `quiet`: a mesma frase já foi anunciada pela barra. */
export function FieldErrorText({ id, className = 'mt-1.5', quiet = false, children }) {
  if (!children) return null;
  return <p id={id} role={quiet ? undefined : 'alert'} data-testid="field-error" className={`${className} text-[13px] leading-snug`} style={{ color: 'var(--danger)' }}>{children}</p>;
}

/* A regra única de validação (11.ª crítica, P2): `problem` é a frase do valor que não serve, ou null.
   Mostra-se ao sair do campo, some-se enquanto se corrige, e ao guardar vai também para a barra
   (FieldErrorContext). `onProblem`: quem não tem lugar para a frase logo por baixo da caixa (uma
   unidade por cima dela, uma linha de botões) recebe-a e mostra-a onde couber (WithFieldError).
   `data-problem` deixa quem guarda encontrar o primeiro campo errado (badFieldIn). Um campo com erro próprio (passa aria-invalid) fica como está. */
/** O campo cuja frase não cabe logo por baixo da caixa: `children(onProblem)` desenha-o, a frase vai a seguir. */
export function WithFieldError({ id, children }) {
  const [said, setSaid] = useState(null); // { message, quiet }
  const onProblem = useCallback((message, quiet) => setSaid({ message, quiet }), []);
  return <>{children(onProblem)}<FieldErrorText id={fieldErrorIdOf(id)} quiet={said?.quiet}>{said?.message}</FieldErrorText></>;
}

/** Uma linha com vários campos lado a lado: as frases vão para baixo da linha, uma por campo. Dentro dela a
 *  frase era mais uma coluna e encolhia a caixa a 26 px (13.ª crítica, P1). `ids`: os campos, pela ordem;
 *  `children(report)` desenha a linha, e cada campo leva `onProblem={report(id)}`. */
export function FieldRow({ ids, className = '', children }) {
  /* A frase segue a linha, pela posição do campo nela, e não pelo id (revisão dos dados e registos, 5): ao remover
     a parcial anterior, a linha que sobe muda de id (rr-parcial-km-2 → -1) e ficava inválida sem a frase. */
  const [said, setSaid] = useState({});
  const reports = useRef({});
  const report = (id) => {
    const slot = Math.max(ids.indexOf(id), 0);
    reports.current[slot] ||= (message, quiet) => setSaid((prev) => ({ ...prev, [slot]: { message, quiet } }));
    return reports.current[slot];
  };
  return (
    <div className="mb-1.5">
      <div className={className} data-testid="field-row">{children(report)}</div>
      {ids.map((id, slot) => <FieldErrorText key={slot} id={fieldErrorIdOf(id)} className="mt-1" quiet={said[slot]?.quiet}>{said[slot]?.message}</FieldErrorText>)}
    </div>
  );
}

const labelOf = (el) => (el.getAttribute('aria-label') || el.labels?.[0]?.textContent || '').trim();
/** O primeiro campo errado dentro de `root`: { el, field, message, count, summary }, ou null. */
export const isBadField = (el) => isUnreadableNumber(el) || !!el?.dataset?.problem;
export function badFieldIn(root) {
  const all = [...(root?.querySelectorAll?.('input') || [])].filter((i) => !i.readOnly && isBadField(i));
  const [el] = all;
  if (!el) return null;
  const text = unreadableText(el) || el.dataset.problem;
  // Na barra, longe do campo, a frase leva o nome dele: «Escreve um valor entre 30 e 240 bpm» não dizia de quê.
  const nome = labelOf(el);
  const generica = /^(Escreve|Esta data|Escolhe|Indica|-?\d)/.test(text);
  const items = all.map((i) => ({ name: labelInSentence(labelOf(i)) || 'um campo' }));
  return { el, count: all.length, summary: fieldsSummary(items), leaveSummary: fieldsSummary(items, { evenOne: true }), field: el.id || null, message: nome && generica ? `${nome}: ${text.charAt(0).toLowerCase()}${text.slice(1)}` : text };
}

/** Leva o scroll e o foco ao campo em falta, como o failValidation da corrida. */
export function focusMissingField(target) {
  setTimeout(() => {
    const el = typeof target === 'string' ? document.getElementById(target) : target;
    // Dentro de «Mais dados» fechado o campo não recebe o foco: abre-se.
    const fechado = el?.closest?.('details:not([open])');
    if (fechado) fechado.open = true;
    // Ao centro: um campo só «à vista» podia ficar por baixo da barra fixa (11.ª crítica, P1).
    el?.scrollIntoView?.({ block: 'center', behavior: scrollBehavior() });
    el?.focus?.({ preventScroll: true });
    /* O scroll suave podia ser cortado a meio (o teclado a abrir muda a altura, data-keyboard), e o
       campo focado ficava fora do ecrã (18.ª crítica, P2). Acabado o tempo dele, confere-se. */
    setTimeout(() => {
      if (!el?.getBoundingClientRect || document.activeElement !== el) return;
      const r = el.getBoundingClientRect();
      const alto = window.visualViewport?.height || window.innerHeight;
      if (r.top < 0 || r.bottom > alto) el.scrollIntoView?.({ block: 'center', behavior: 'instant' });
    }, 450);
  }, 0);
}

/** A frase do número que não se lê, para o botão inativo da barra (BlockedAction). O browser entrega ''
    nesse campo, e a barra dizia «Falta a distância.» com «10-5» à vista. */
export const UnreadableContext = createContext(null);

/** Conta as tentativas de guardar travadas: a cada uma, todos os campos errados dizem a sua frase, e não
    só o primeiro (11.ª crítica: na avaliação era um erro por tentativa). */
export const RevealContext = createContext(0);

/** Desfazer as alterações sem sair do ecrã (o «Sair sem guardar» do Perfil, revisor p22): a cada mudança, os campos
    de número voltam a mostrar o valor e largam o texto escrito. Um «60,,» que não se lia ficava no campo, com o
    valor já reposto, e prendia o guardar seguinte. */
export const ResetTextsContext = createContext(0);

/** O travão do guardar: `blockBadField()` procura o primeiro campo errado dentro de `rootRef`, leva-lhe o
 *  foco e deixa a frase em `badField` (para a barra); corrigido ou tirado o campo, a frase sai. */
export function useBadFieldGuard() {
  const rootRef = useRef(null);
  const [badField, setBadField] = useState(null);
  const [tries, setTries] = useState(0);
  // Corrigido um campo, a barra passa ao seguinte e à conta nova (12.ª crítica); corrigidos todos, sai.
  const recheck = () => {
    if (!badField) return;
    const now = badFieldIn(rootRef.current);
    if (now?.el !== badField.el || now.count !== badField.count || now.summary !== badField.summary || now.message !== badField.message) setBadField(now);
  };
  useEffect(recheck);
  const [unreadable, setUnreadable] = useState(null);
  const findUnreadable = () => { const f = badFieldIn(rootRef.current); setUnreadable(f && isUnreadableNumber(f.el) ? f.message : null); };
  const blockBadField = () => {
    const found = badFieldIn(rootRef.current);
    setBadField(found);
    if (found) { setTries((n) => n + 1); focusMissingField(found.el); }
    return !!found;
  };
  return {
    rootRef, badField, blockBadField, unreadable, tries,
    // A cada tecla (14.ª crítica, P2): sem sair do campo, a barra dizia «Falta a distância» com «10-5» escrito.
    /* Na fase de bolha, depois do onChange do campo (20.ª crítica, P2): na captura, o estado mudava num lote à
       parte, o ecrã redesenhava o campo com o texto de antes, e o onChange já lia esse: «2 400» dava «2 00»
       (a tecla que passa de legível a ilegível perdia-se). Viu-se no Perfil, que desenha os campos ele mesmo. */
    onInput: () => { recheck(); findUnreadable(); },
    onBlurCapture: findUnreadable,
  };
}

/* O texto dos números que não se leem, por id do campo, para o rascunho (20.ª crítica, P2): «10,5,» ou
   «6o» davam '' e voltavam vazios depois de recarregar. O registo guarda `texts` no rascunho e, ao
   repô-lo, chama `restore`: cada campo sem valor volta a mostrar o seu texto. */
export const DraftTextsContext = createContext(null);
export function useDraftTexts() {
  const [texts, setTexts] = useState({});
  const [seq, setSeq] = useState(0);
  const set = useCallback((id, t) => setTexts((prev) => {
    if ((prev[id] ?? null) === t) return prev;
    const n = { ...prev };
    if (t == null) delete n[id]; else n[id] = t;
    return n;
  }), []);
  const restore = useCallback((obj) => { setTexts(obj && typeof obj === 'object' ? obj : {}); setSeq((s) => s + 1); }, []);
  const clear = useCallback(() => setTexts({}), []);
  const value = useMemo(() => ({ texts, seq, set }), [texts, seq, set]);
  return { value, texts, restore, clear };
}

/* As linhas de uma lista que se removem (as parciais, as zonas de FC): uma chave por linha, e não pelo índice
   (revisão do bloco B, dados e registos, 5). Pelo índice, remover a 1.ª de duas deixava o campo da 2.ª com o texto
   da 1.ª, e a linha nova abria com o texto da que saiu. A chave segue o objeto da linha (editar muda-o no sítio;
   uma leitura ou o rascunho trazem objetos novos, e as linhas montam de novo). */
export function useRowKeys() {
  const ref = useRef({ map: new WeakMap(), n: 0 });
  return useCallback((row) => {
    if (!row || typeof row !== 'object') return String(row);
    const { map } = ref.current;
    if (!map.has(row)) { ref.current.n += 1; map.set(row, `l${ref.current.n}`); }
    return map.get(row);
  }, []);
}

/** O texto por ler das linhas a seguir à removida sobe uma linha com elas, porque o id é pelo índice
 *  (`prefixes`: os ids sem o índice, ex. 'rr-parcial-km-'); a última fica sem texto. */
/** Os textos escritos de uma linha (`at`), para o «Anular» de a tirar. */
export function rowDraftTexts(draftTexts, prefixes, at) {
  return Object.fromEntries(prefixes.map((p) => [p, draftTexts?.texts?.[`${p}${at}`] ?? null]));
}
/** O contrário do shiftDraftTexts (o «Anular» de uma linha tirada): abre o lugar `at` numa lista de `length` linhas e
    põe lá os textos que ela tinha. */
export function insertDraftTexts(draftTexts, prefixes, at, length, textos) {
  const set = draftTexts?.value?.set;
  if (!set) return;
  for (const p of prefixes) {
    for (let j = length; j > at; j -= 1) set(`${p}${j}`, draftTexts.texts?.[`${p}${j - 1}`] ?? null);
    set(`${p}${at}`, textos?.[p] ?? null);
  }
}

export function shiftDraftTexts(draftTexts, prefixes, removed, length) {
  const set = draftTexts?.value?.set;
  if (!set) return;
  for (const p of prefixes) {
    for (let j = removed; j < length - 1; j += 1) set(`${p}${j}`, draftTexts.texts[`${p}${j + 1}`] ?? null);
    set(`${p}${length - 1}`, null);
  }
}

/** Um campo de número em texto (`number`: 'decimal', 'metros' para os inteiros com milhares, ou 'carga' para os quilos e as gramas): vê-se o que se escreveu, com vírgula, e o
 *  `onChange` recebe o número com ponto, ou '' se não se lê, como num <input type="number">. Sem `number`, nada. */
/** `unit`: a unidade do campo («km»); outra escrita no campo não se lê (revisão do 16.º lote, B1). */
export function useNumberText(number, value, onChange, initialText = null, unit = null, draft = null) {
  // `initialText`: o texto escrito, vindo de um rascunho (16.ª crítica, P2): «7a» ou «72,5kg» não é um número
  // e voltava vazio.
  /* E com uma unidade de outro campo («16 kg» na gordura %, 17.ª crítica, P2): a unidade da etiqueta só se
     sabe depois de montar, e o texto lia-se 16 e saía. Um texto escrito sem valor guardado é o que se mostra. */
  const [text, setText] = useState(() => {
    if (initialText == null || initialText === '') return textFromNumber(value, number);
    const semValor = value === null || value === undefined || value === '';
    return numberFromText(number, initialText, unit) === null || semValor ? initialText : textFromNumber(value, number);
  });
  const mine = number ? numberFromText(number, text, unit) : '';
  const outer = value === null || value === undefined ? '' : String(value);
  /* Um texto com unidade e o campo ainda sem a sua (a da etiqueta lê-se depois de montar): fica o texto.
     Só o do rascunho, enquanto nada mudou (revisão da 17.ª): um reset de fora para vazio limpava-se e,
     com «72,5 kg» escrito, ficava. */
  const fromDraftRef = useRef(initialText != null && initialText !== '' && (value === null || value === undefined || value === ''));
  if (outer !== '') fromDraftRef.current = false;
  const same = !number || (fromDraftRef.current && !unit && !!writtenUnit(text) && outer === '') || (mine ? outer !== '' && Number(mine) === Number(outer) : outer === '');
  // O valor mudou por fora (a leitura dos prints, o rascunho): mostra-se esse.
  useEffect(() => { if (!same) setText(textFromNumber(value, number)); }, [same, value, number]);
  const resetSeq = useContext(ResetTextsContext);
  const resetRef = useRef(resetSeq);
  useEffect(() => {
    if (resetRef.current === resetSeq) return;
    resetRef.current = resetSeq;
    fromDraftRef.current = false;
    setText(textFromNumber(value, number));
  }, [resetSeq]); // eslint-disable-line react-hooks/exhaustive-deps
  // O rascunho reposto depois de montar (DraftTextsContext): o campo sem valor mostra o texto que tinha.
  const seqRef = useRef(draft?.seq);
  useEffect(() => {
    if (draft?.seq === seqRef.current) return;
    seqRef.current = draft?.seq;
    const t = draft?.text;
    if (t && (value === null || value === undefined || value === '')) { fromDraftRef.current = true; setText(t); }
  }, [draft?.seq]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!number) return null;
  return {
    type: 'text',
    inputMode: number === 'metros' ? 'numeric' : 'decimal',
    'data-number': number,
    'data-unit': unit || undefined,
    value: same ? text : textFromNumber(value, number),
    onChange: (e) => {
      fromDraftRef.current = false;
      setText(e.target.value);
      const lido = numberFromText(number, e.target.value, unit);
      draft?.onText?.(lido === null && e.target.value.trim() !== '' ? e.target.value : null);
      const target = { id: e.target.id, value: lido ?? '', text: e.target.value };
      onChange?.({ target, currentTarget: target });
    },
  };
}

export const FieldInput = forwardRef(function FieldInput({ className = '', onFocus, onBlur, onInput, problem = null, onProblem, showProblem = false, number: kind, initialText = null, unit: fixedUnit = null, ...rest }, ref) {
  /* Um inteiro (type="number") é texto como os outros (13.ª crítica, P2): o campo do browser recusava «1 200». */
  const { min: _min, max: _max, step: _step, type, ...others } = rest;
  const number = kind || (type === 'number' ? 'metros' : undefined);
  const props = number ? others : rest;
  // A unidade do campo: a passada, ou a da etiqueta («Distância (km)»), lida depois de montar.
  const elRef = useRef(null);
  const [labelUnit, setLabelUnit] = useState(null);
  useLayoutEffect(() => {
    if (!number || fixedUnit) return;
    const el = elRef.current;
    const text = el?.labels?.[0]?.textContent || el?.getAttribute('aria-label') || '';
    setLabelUnit(unitFromLabel(text));
  });
  const setRefs = (el) => { elRef.current = el; if (typeof ref === 'function') ref(el); else if (ref) ref.current = el; };
  const draftTexts = useContext(DraftTextsContext);
  const fieldId = props.id;
  const draft = draftTexts && fieldId ? { seq: draftTexts.seq, text: draftTexts.texts[fieldId], onText: (t) => draftTexts.set(fieldId, t) } : null;
  const numberProps = useNumberText(number, props.value, props.onChange, initialText ?? draft?.text ?? null, fixedUnit || labelUnit, draft);
  const uid = useId();
  const ctx = useContext(FieldErrorContext);
  const fromShell = useFieldError(props);
  const [bad, setBad] = useState(null); // a frase do número que não se lê
  const [left, setLeft] = useState(showProblem ? 'shown' : null); // como apareceu: ao sair ('blur') ou ao guardar ('shown')
  const tries = useContext(RevealContext);
  useEffect(() => { if (tries || showProblem) setLeft('shown'); }, [tries, showProblem]);
  // Desfeitas as alterações (ResetTextsContext), a frase do texto que já não está lá sai também.
  const resetSeq = useContext(ResetTextsContext);
  const resetRef = useRef(resetSeq);
  useEffect(() => {
    if (resetRef.current === resetSeq) return;
    resetRef.current = resetSeq;
    setBad(null); setLeft(showProblem ? 'shown' : null);
  }, [resetSeq]); // eslint-disable-line react-hooks/exhaustive-deps
  const own = 'aria-invalid' in props;
  const said = !own && !!ctx?.message && !!props.id && ctx.field === props.id ? ctx.message : null;
  const message = bad || (left && problem) || said || null;
  const errorId = fieldErrorIdOf(props.id || uid);
  const report = useRef(onProblem);
  report.current = onProblem;
  /* Ao guardar, a barra diz quantos são e o foco vai ao primeiro, que lê a sua frase: os campos não a
     anunciam outra vez (12.ª crítica, P3). */
  const quiet = message === said || left === 'shown';
  useEffect(() => { report.current?.(message, quiet); }, [message, quiet]);
  const input = (
    <input
      ref={setRefs}
      onFocus={withKeepVisible(onFocus)}
      onBlur={(e) => { setBad(unreadableText(e.currentTarget)); setLeft((l) => l || 'blur'); onBlur?.(e); }}
      // onInput e não onChange: de «10-5» para vazio o valor é '' dos dois lados, e o React não avisa.
      onInput={(e) => { setBad(null); setLeft(null); onInput?.(e); }}
      data-problem={problem || undefined}
      className={`${FIELD_CLS} ${className}`.trim()}
      {...props}
      {...numberProps}
      {...fromShell}
      {...(message ? { 'aria-invalid': true, 'aria-describedby': [errorId, props['aria-describedby']].filter(Boolean).join(' ') } : {})}
    />
  );
  return message && !onProblem ? <>{input}<FieldErrorText id={errorId} quiet={quiet}>{message}</FieldErrorText></> : input;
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
export function Field({ label, hint = null, className = '', children, id: fixedId = null }) {
  const autoId = useId();
  // Um id fixo quando um erro tem de apontar para o campo (o nome do exercício, 15.ª crítica).
  const id = fixedId || autoId;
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
