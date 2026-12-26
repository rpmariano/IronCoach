import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import './Toast.css';
import { haptic } from '../../utils/haptics';
import { focusUseful } from '../../utils/usefulFocus';

const ToastContext = createContext({
  showToast: (message, type = 'success') => {}
});

export const useToast = () => useContext(ToastContext);

/* Quantos avisos ficam à vista ao mesmo tempo. Cada um ocupa ~52 px (44 de
   altura mínima + 8 de intervalo): num telemóvel de 667 px, uma dúzia enchia
   o ecrã de cima a baixo e empurrava o próprio "Limpar tudo" para fora — a
   saída desaparecia justamente quando passava a ser precisa (2.ª revisão
   pré-deploy). Com a pilha a não sair sozinha, isto acontecia num dia normal:
   são 8 copos de água até à meta, cada um com o seu aviso.

   O que passa deste número não se perde em silêncio — conta-se na linha de
   baixo, e o mais antigo sai quando um dos visíveis for dispensado. */
export const TOASTS_VISIVEIS = 4;

/* Quanto tempo cada aviso fica à vista. O erro (e o aviso/info, que também
   trazem algo a ler) fica o dobro: era o caso que mais doía quando saía
   antes de ser lido. */
export const TOAST_MS = { success: 3000, error: 6000, warning: 6000, info: 6000, coach: 6000 };

/* Um aviso com ação fica mais tempo (2026-10-05): o atleta tem de ler, decidir
   e acertar num botão — 3 s não chegam, e a ação perdia-se a meio do gesto. */
export const TOAST_ACTION_MS = 8000;
/* Ao largar um aviso que parou o tempo, fica pelo menos isto: dá para voltar lá. */
export const RESUME_MIN_MS = 2000;
/* Um aviso que nasce por baixo do rato parado (o «Anulado.» no sítio do «Anular») recebe logo o mouseenter,
   e ninguém o larga: não parava de esperar (11.ª crítica). Só conta o rato que chega depois disto. */
const BORN_UNDER_MS = 300;

/* Os avisos curtos da app — "+250 ml de água", "Guardado", "Não consegui
   registar". São 84 sítios a chamar `showToast`.

   Saem sozinhos (TOAST_MS). Entre 2026-09-21 e 2026-09-22 esperaram pelo
   toque do atleta, junto com as confirmações e os parabéns; o bug #44 pediu
   os avisos curtos de volta ao desenho original — os diálogos (parabéns,
   confirmação de registo) continuam a esperar. Tocar num aviso continua a
   fechá-lo antes do tempo, e "Limpar tudo" aparece se se empilharem. */
export const ToastProvider = ({ children }) => {
  const [toasts, setToasts] = useState([]);
  /* id -> { timer, left, since, onExpire, holds }. `left` é o tempo que falta: com o foco, o rato ou o
     dedo em cima de um aviso o tempo para (9.ª crítica), e continua de onde ficou. */
  const timers = useRef(new Map());
  const cameFrom = useRef(null); // quem tinha o foco antes de ele entrar nos avisos

  const dismiss = useCallback((id, { acted = false } = {}) => {
    const entry = timers.current.get(id);
    if (!entry) return;
    clearTimeout(entry.timer);
    timers.current.delete(id);
    const node = document.querySelector(`[data-toast-id="${id}"]`);
    const hadFocus = !!node?.contains(document.activeElement);
    setToasts((prev) => prev.filter((t) => t.id !== id));
    // O aviso leva o botão com ele: o foco volta a quem o tinha, ou ao título do ecrã.
    if (hadFocus) setTimeout(() => { if (document.activeElement === document.body || !document.activeElement) focusUseful(cameFrom.current); }, 0);
    // Acabou sem a ação (o tempo, um toque no texto, «Limpar tudo»): o que esperava por isso segue.
    if (!acted) entry.onExpire?.();
  }, []);

  const start = useCallback((id) => {
    const entry = timers.current.get(id);
    if (!entry || entry.holds.size || entry.timer) return;
    entry.since = Date.now();
    entry.timer = setTimeout(() => dismiss(id), entry.left);
  }, [dismiss]);
  const hold = useCallback((id, why) => {
    const entry = timers.current.get(id);
    if (!entry) return;
    entry.holds.add(why);
    if (!entry.timer) return;
    clearTimeout(entry.timer);
    entry.timer = null;
    entry.left = Math.max(entry.left - (Date.now() - entry.since), RESUME_MIN_MS);
  }, []);
  const release = useCallback((id, why) => {
    const entry = timers.current.get(id);
    if (!entry?.holds.delete(why)) return;
    start(id);
  }, [start]);
  const holdProps = (id) => ({
    'data-toast-id': id,
    onMouseEnter: () => { if (Date.now() - (timers.current.get(id)?.born ?? 0) > BORN_UNDER_MS) hold(id, 'rato'); },
    onMouseLeave: () => release(id, 'rato'),
    onTouchStart: () => hold(id, 'dedo'),
    onTouchEnd: () => release(id, 'dedo'),
    onTouchCancel: () => release(id, 'dedo'),
    onFocus: (e) => {
      if (e.relatedTarget && !e.relatedTarget.closest?.('.toast-container')) cameFrom.current = e.relatedTarget;
      hold(id, 'foco');
    },
    onBlur: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) release(id, 'foco'); },
  });

  /* showToast(mensagem, tipo?, { action: { label, onClick } }?). O tipo
     ('success' por omissão) pode ser omitido quando só há opções:
     showToast(msg, { type: 'coach', action }). 'coach' é o tom da Carol. `haptic`
     ('success', …) faz vibrar: só nos guardados reais. `onExpire` corre quando o aviso acaba sem a
     ação ter sido usada (e nunca se a app fechar antes). Devolve uma função que tira o aviso sem correr
     o `onExpire` (a conta mudou: o que ele esperava já não vale). */
  const showToast = useCallback((message, typeOrOptions = 'success', maybeOptions) => {
    const options = typeof typeOrOptions === 'object' && typeOrOptions !== null ? typeOrOptions : (maybeOptions || {});
    const type = typeof typeOrOptions === 'string' ? typeOrOptions : (options.type || 'success');
    const action = options.action && options.action.label && typeof options.action.onClick === 'function'
      ? options.action
      : null;
    const id = crypto.randomUUID();
    setToasts((prev) => [...prev, { id, message, type, action, sticky: !!options.sticky }]);
    /* A vibração (r32; aviso do hook, 2026-12-08): o tipo 'success' é o tom por omissão de quase
       todos os toasts (depois de apagar, avisos só informativos), por isso não vibra sozinho. Só
       vibra quem pede: showToast(msg, { haptic: 'success' }) nos guardados reais. Um erro avisa
       sempre ('warn'). */
    if (options.haptic) haptic(options.haptic);
    else if (type === 'error') haptic('warn');
    const left = action ? TOAST_ACTION_MS : (TOAST_MS[type] ?? TOAST_MS.success);
    /* `sticky`: não sai com o tempo (só com um toque ou «Limpar tudo»). Para o «Tentar de novo» de um «Anular» que
       falhou e cujos dados só ele repõe (revisão de ffd7d1f0). */
    timers.current.set(id, { timer: null, left, since: 0, born: Date.now(), onExpire: options.onExpire || null, holds: new Set(options.sticky ? ['fixo'] : []) });
    start(id);
    return () => dismiss(id, { acted: true });
  }, [start, dismiss]);

  const clearAll = useCallback(() => {
    [...timers.current.keys()].forEach((id) => dismiss(id));
    focusUseful(cameFrom.current);
  }, [dismiss]);

  // Ao fechar a app não corre nenhum onExpire: o que estava à espera fica por fazer.
  useEffect(() => { const all = timers.current; return () => { all.forEach((e) => clearTimeout(e.timer)); all.clear(); }; }, []);

  /* O fixo fica sempre à vista (revisão de 81ee7ce8): com quatro avisos por cima, saía da pilha e o «Tentar de novo»
     perdia-se. Os outros mostram-se os últimos, no lugar que sobra. */
  const fixos = toasts.filter((t) => t.sticky);
  const ultimos = new Set(toasts.filter((t) => !t.sticky).slice(-Math.max(TOASTS_VISIVEIS - fixos.length, 0)).map((t) => t.id));
  const visiveis = toasts.filter((t) => t.sticky || ultimos.has(t.id));
  /* Empurrado para fora da pilha, o aviso desmonta-se sem o rato «sair» dele: sem isto o tempo ficava
     parado para sempre, e a eliminação que esperava por ele nunca acabava. */
  useEffect(() => {
    toasts.filter((t) => !visiveis.includes(t)).forEach(({ id }) => {
      const entry = timers.current.get(id);
      if (!entry?.holds.size) return;
      entry.holds.clear();
      start(id);
    });
  }, [toasts, start]); // eslint-disable-line react-hooks/exhaustive-deps

  const escondidos = toasts.length - visiveis.length;

  return (
    <ToastContext.Provider value={{ showToast }}>
      {/* Antes de {children} de propósito: o contentor é `position: fixed`,
          por isso a ordem no DOM não mexe com o sítio onde aparece, mas mexe
          com a ordem de tabulação. Depois da app, quem navega por teclado
          tinha de percorrer o ecrã inteiro para chegar a um aviso que já não
          sai sozinho (2.ª revisão pré-deploy). */}
      <div className="toast-container">
        {toasts.length > 2 && (
          /* Acima da pilha, não abaixo: em baixo era o primeiro a sair do
             ecrã quando os avisos se acumulavam. */
          <button
            type="button"
            className="toast-clear-all"
            data-testid="toast-clear-all"
            onClick={clearAll}
          >
            Limpar tudo ({toasts.length})
          </button>
        )}
        {/* A região viva existe desde o primeiro render e é sempre a mesma,
            para os avisos continuarem a ser anunciados. `aria-atomic=false`
            porque `role="status"` o assume verdadeiro: sem isto, cada aviso
            novo — e cada aviso DISPENSADO — mandava o leitor de ecrã reler a
            pilha inteira, o que com os 3 s era invisível e agora não é. */}
        <div className="toast-live" role="status" aria-live="polite" aria-atomic="false">
          {escondidos > 0 && (
            <span className="toast-more" data-testid="toast-more">
              +{escondidos} {escondidos === 1 ? 'aviso mais antigo' : 'avisos mais antigos'}
            </span>
          )}
          {visiveis.map((t) => t.action ? (
            /* Com ação, o aviso já não pode ser um único botão (botão dentro
               de botão é HTML inválido e o leitor de ecrã perde-se): o texto
               dispensa, a ação executa e dispensa. */
            <div key={t.id} className={`toast toast-${t.type} toast-has-action`} data-testid="toast" {...holdProps(t.id)}>
              <button type="button" className="toast-text toast-dismiss" onClick={() => dismiss(t.id)} aria-label={`${t.message}, dispensar`}>
                {t.message}
              </button>
              <button
                type="button"
                className="toast-action"
                data-testid="toast-action"
                onClick={() => { dismiss(t.id, { acted: true }); t.action.onClick(); }}
              >
                {t.action.label}
              </button>
            </div>
          ) : (
            <button
              key={t.id}
              type="button"
              className={`toast toast-${t.type}`}
              data-testid="toast"
              {...holdProps(t.id)}
              onClick={() => dismiss(t.id)}
            >
              <span className="toast-text">{t.message}</span>
              {/* O rótulo vai no ×, não no botão: um aria-label no botão
                  substituía a mensagem no anúncio, e o atleta ouvia
                  "Dispensar aviso:" antes de saber do que se tratava. */}
              <span className="toast-x" aria-label="Dispensar">×</span>
            </button>
          ))}
        </div>
      </div>
      {children}
    </ToastContext.Provider>
  );
};
