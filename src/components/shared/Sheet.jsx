import React, { useEffect, useRef, useState, useCallback, useId } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { prefersReducedMotion } from '../../utils/coachBubbles';
import { rescueFocusSoon } from '../../utils/usefulFocus';
import '../../styles/v2-partilhadas.css';
import { FieldErrorContext, RevealContext } from './registration/Field';

/* Uma folha é um formulário à parte (18.ª crítica, P2): um «Guardar» falhado no ecrã de baixo (o Perfil)
   fazia as folhas abrirem com os erros todos à vista, pelo contexto que as envolvia. */
const OwnForm = ({ children }) => (
  <FieldErrorContext.Provider value={null}>
    <RevealContext.Provider value={0}>{children}</RevealContext.Provider>
  </FieldErrorContext.Provider>
);

/* Persiana e popup do redesenho 2026-09 (design-system/components/feedback/
   Sheet). Os dois montam-se na mesma coluna max-w-md do header e da nav,
   por cima de tudo (a nav é z-40).
   Escala de camadas da app: 40 nav · 60 scrim · 70 sheet/dialog · 80 modais
   de fluxo · 90 camada de espera das análises (AnalysisState) · 95 «Registo
   Guardado» (RecordConfirmation) · 100 PremiumModal.
   - Sheet: sobe do fundo em 340 ms (cubic-bezier(.16,1,.3,1)), fecha em
     240 ms; scrim (--bg-scrim) em sincronia. Pega de 44px, cabeçalho,
     corpo com scroll. Arrastável para baixo para fechar.
   - Estilo v2 (lote 2, 2026-12-07): classes .v2-sh-* em v2-partilhadas.css, só
     tokens, raio 8, sem vidro nem sombra; em linha só o que muda (posição, opacidade).
   - Dialog: scale .96→1 + opacidade, 220 ms. Confirmações e insights; nunca
     formulários.
   Quem monta controla a existência (`{open && <Sheet …/>}`); o componente
   trata da entrada e, ao fechar, da saída antes de chamar onClose — por
   isso fecha-se sempre por `onClose`, nunca desmontando à bruta. */

/* Os dois montam-se em document.body por portal: `position: fixed` deixa de
   ser relativo ao viewport quando um antepassado tem `backdrop-filter` ou
   `transform` (é o caso dos cartões .module-card-contrast, onde vive o hub
   da prova) — a persiana ficava a abrir 900px abaixo do fundo do ecrã, só
   com o scrim à vista (apanhado 2026-09-13 com as memórias da prova). A
   árvore React não muda, só o nó do DOM. */
const portal = (node) => (typeof document !== 'undefined' ? createPortal(node, document.body) : node);

const OPEN_MS = 340;
const CLOSE_MS = 240;
const DIALOG_MS = 220;

/* A pilha de tudo o que está montado agora — Sheet, Dialog, e os ecrãs
   inteiros que usam useEscapeClose (Mural, Memórias, os registos de um
   medalhão) — pela ordem em que abriram — achado 2026-09-15: duas persianas
   empilhadas (ex.: a lista de registos de um medalhão aberta por cima da
   persiana do medalhão) tinham CADA UMA o seu próprio listener de Escape, e
   a tecla fechava as duas de uma vez. Só a última a abrir (a de cima,
   visualmente) responde — por isso um único mecanismo de pilha, partilhado
   por quem quer que feche com Escape, e não um addEventListener por sítio.
   (2ª ronda, mesmo dia: promover a lista de registos a ecrã inteiro com o
   seu PRÓPRIO listener, fora desta pilha, trouxe o bug de volta — a persiana
   por baixo continuava no topo da pilha e respondia também.) */
const closeStack = [];
// Quem quer saber quando a pilha muda (o «voltar» do telemóvel no primeiro ecrã, appNavigationHistory).
const closeStackListeners = new Set();
const notifyCloseStack = () => { for (const fn of closeStackListeners) fn(closeStack.length); };
/** Chama `fn(quantos)` sempre que algo abre ou fecha na pilha. Devolve a função para deixar de ouvir. */
export function onCloseStackChange(fn) {
  closeStackListeners.add(fn);
  return () => closeStackListeners.delete(fn);
}

/* `escape: false`: só o «voltar» do telemóvel fecha (um formulário aberto por cima do Calendário). */
/* As camadas cujo «voltar» deixa o ecrã onde estava (revisão da navegação, F, e a revisão dela): só o menu do «+»
   e a folha da água, marcadas por `keepScroll`. As outras (a confirmação de guardado, o hub da prova…) não. */
const keepsScroll = new WeakSet();
/** A camada de cima pediu para o «voltar» deixar o ecrã onde estava? */
export const topOverlayKeepsScroll = () => keepsScroll.has(closeStack[closeStack.length - 1]);
export function pushCloseStack(requestClose, { escape = true, keepScroll = false } = {}) {
  if (keepScroll) keepsScroll.add(requestClose);
  closeStack.push(requestClose);
  notifyCloseStack();
  const onKey = (e) => {
    if (!escape || e.key !== 'Escape') return;
    if (closeStack[closeStack.length - 1] === requestClose) requestClose();
  };
  window.addEventListener('keydown', onKey);
  return () => {
    window.removeEventListener('keydown', onKey);
    const idx = closeStack.lastIndexOf(requestClose);
    if (idx !== -1) closeStack.splice(idx, 1);
    notifyCloseStack();
  };
}

/** Fecha o que está por cima de tudo (a última persiana, diálogo ou ecrã
 *  inteiro a abrir). Devolve false se não houver nada aberto. O "voltar" do
 *  telemóvel passa por aqui antes de mudar de separador — sem isto, voltar
 *  de "Entrar nas tabelas" saía do Perfil para o Início (bug #43). */
/** É este o que está por cima de tudo? (o PremiumModal do v2 só prende o Tab quando o é) */
export function isTopOfCloseStack(requestClose) {
  return closeStack[closeStack.length - 1] === requestClose;
}

export function closeTopOverlay() {
  const top = closeStack[closeStack.length - 1];
  if (!top) return false;
  top();
  return true;
}

/* Para quem não é Sheet/Dialog mas ainda assim fecha com Escape e pode
   ficar por cima ou por baixo de um dos dois — os ecrãs inteiros
   (RaceMuralSheet, RaceMemoriesSheet, OndeEstasScreen). Sem entrada/
   saída animada: fecha logo, como o botão de recuar do cabeçalho. */
export function useEscapeClose(onClose, active = true, options) {
  // Por ref e só ao montar: um onClose inline novo a cada render voltava a
  // empilhar este ecrã, e ele passava para cima das persianas que abriu —
  // o Escape/voltar fechava o ecrã inteiro em vez da persiana (revisão
  // pré-deploy do bug #43).
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const escape = options?.escape !== false;
  const keepScroll = options?.keepScroll === true;
  useEffect(() => (active ? pushCloseStack(() => onCloseRef.current?.(), { escape, keepScroll }) : undefined), [active, escape, keepScroll]);
}

function useEnterExit(onClose, closeMs, keepScroll = false) {
  const [visible, setVisible] = useState(false);
  const closingRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    const raf = requestAnimationFrame(() => setVisible(true));
    return () => cancelAnimationFrame(raf);
  }, []);
  const requestClose = useCallback(() => {
    if (closingRef.current) return;
    closingRef.current = true;
    setVisible(false);
    const ms = prefersReducedMotion() ? 120 : closeMs;
    setTimeout(() => onCloseRef.current?.(), ms);
  }, [closeMs]);
  useEffect(() => pushCloseStack(requestClose, { keepScroll }), [requestClose, keepScroll]);
  return { visible, requestClose };
}

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
/* De onde cada diálogo aberto veio. Um diálogo que fecha outro (a persiana que abre a seguinte) perde
   o botão de origem com ele: volta-se então à origem do primeiro. */
const openedFrom = new WeakMap();

/* O foco (9.ª crítica), o padrão do PremiumModal: ao abrir entra na caixa, que se anuncia pelo título
   (não num botão: num diálogo de eliminar, um Enter apagava logo), a não ser que um campo lá dentro já
   o tenha pedido; o Tab fica preso enquanto este é o de cima da pilha; ao fechar volta a quem o abriu,
   se ninguém entretanto o levou para outro lado. */
function useDialogFocus(panelRef, requestClose) {
  // Lido no primeiro render: um campo com autoFocus já tem o foco quando os efeitos correm.
  const [opener] = useState(() => (typeof document !== 'undefined' ? document.activeElement : null));
  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return undefined;
    const origins = [opener];
    const parent = opener?.closest?.('[role="dialog"]');
    if (parent) origins.push(...(openedFrom.get(parent) || []));
    openedFrom.set(panel, origins);
    if (!panel.contains(document.activeElement)) panel.focus({ preventScroll: true });
    const onKey = (e) => {
      if (e.key !== 'Tab' || !isTopOfCloseStack(requestClose)) return;
      const list = [...panel.querySelectorAll(FOCUSABLE)].filter((el) => !el.closest('[hidden], [inert]'));
      if (!list.length) { e.preventDefault(); panel.focus(); return; }
      const at = document.activeElement;
      const edge = e.shiftKey ? list[0] : list[list.length - 1];
      if (at !== edge && at !== panel && panel.contains(at)) return;
      if (at === panel && !e.shiftKey) return; // da caixa, o Tab segue para o primeiro
      e.preventDefault();
      (e.shiftKey ? list[list.length - 1] : list[0]).focus();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      const at = document.activeElement;
      if (at && at !== document.body && !panel.contains(at)) return;
      origins.find((el) => el && el !== document.body && document.contains(el))?.focus?.({ preventScroll: true });
      // Quem a abriu já não existe, ou não aceita o foco: o título do ecrã, nunca o body (12.ª crítica, P2).
      if (!document.activeElement || document.activeElement === document.body || panel.contains(document.activeElement)) rescueFocusSoon();
    };
  }, [panelRef, requestClose, opener]);
}

/* A camada de quem a abriu (revisão do «Como se faz», 1; bloqueava): o «?» de um exercício na proposta
   do plano (PremiumModal, z 100) abria a persiana em z 70, por baixo; via-se só a proposta, e tocar no
   fundo fechava a proposta. Aberta de dentro de uma camada marcada com `data-layer`, sobe acima dela. */
function useLayerAbove() {
  const [layer] = useState(() => {
    const at = typeof document !== 'undefined' ? document.activeElement : null;
    const n = Number(at?.closest?.('[data-layer]')?.getAttribute('data-layer'));
    return Number.isFinite(n) && n >= 70 ? n : 0;
  });
  return layer ? { scrim: { zIndex: layer + 1 }, panel: { zIndex: layer + 2 }, attr: layer + 2 } : { scrim: null, panel: null, attr: undefined };
}

/* `footer`: fica fixo em baixo, fora do corpo com scroll («Ver vídeos» do «Como se faz»).
   `fullHeight`: ocupa sempre a altura toda (uma folha aberta por cima de outra não a deixa espreitar, e não salta quando
   o conteúdo muda). `closeRef`: recebe a função que a fecha com a animação, para quem fecha por um botão do corpo. */
export function Sheet({ title, eyebrow, eyebrowTone = 'gym', onClose, children, maxHeight = '80dvh', testId, footer = null, keepScrollOnBack = false, fullHeight = false, closeRef = null }) {
  const layer = useLayerAbove();
  const { visible, requestClose } = useEnterExit(onClose, CLOSE_MS, keepScrollOnBack);
  if (closeRef) closeRef.current = requestClose;
  const panelRef = useRef(null);
  useDialogFocus(panelRef, requestClose);
  const bodyRef = useRef(null);
  const [dragY, setDragY] = useState(0);
  // O nome do diálogo aponta para o título que se vê: com um título em JSX, o aria-label
  // dava «[object Object]».
  const titleId = useId();
  const eyebrowId = useId();
  const dragRef = useRef({ startY: 0, y: 0, active: false });

  // Arrastar para fechar — só quando o corpo está no topo, para não
  // competir com o scroll interno; cancela o pull-to-refresh do browser.
  useEffect(() => {
    const el = panelRef.current;
    if (!el) return;
    /* Só arrasta o toque que começa com o corpo no topo, ou fora dele (a pega e o cabeçalho): o que começa a meio do
       texto e passa o topo não fecha a folha (revisão da análise ao guardar, bloqueava). */
    /* Revisão de 9f4d4b8b, 5 e 6: a pega e o cabeçalho arrastam sempre, mesmo com o corpo rolado (o toque guarda se
       nasceu fora do corpo); uma zona que rola por dentro e não está no topo não deixa arrastar (sobe do alvo até ao
       painel); e um segundo dedo não volta a armar o arrasto. */
    const start = (e) => {
      if (e.touches.length > 1) return;
      const b = bodyRef.current;
      let aMeio = false;
      for (let n = e.target; n && n !== el; n = n.parentElement) if (n.scrollTop > 0) { aMeio = true; break; }
      /* A faixa por cima da pega conta como pega, pela posição do toque (revisão de e0525e9c, 6): o toque nasce no
         próprio painel, e com o texto rolado não arrastava. */
      const y = e.touches[0].clientY;
      const acimaDoCorpo = !!b && y < b.getBoundingClientRect().top;
      dragRef.current = { startY: y, y: 0, active: !aMeio, fora: !!b && ((!b.contains(e.target) && e.target !== el) || acimaDoCorpo) };
    };
    const move = (e) => {
      if (!dragRef.current.active) return;
      const atTop = dragRef.current.fora || !bodyRef.current || bodyRef.current.scrollTop <= 0;
      /* A distância conta desde que o conteúdo chega ao topo (19.ª crítica, P2): contava desde o início do
         toque, e voltar ao topo do conteúdo com o dedo a descer fazia a folha saltar e fechar. */
      if (!atTop || e.touches[0].clientY < dragRef.current.startY) {
        dragRef.current.startY = e.touches[0].clientY;
        return;
      }
      const dy = e.touches[0].clientY - dragRef.current.startY;
      if (dy > 0) {
        if (e.cancelable) e.preventDefault();
        dragRef.current.y = dy;
        setDragY(dy);
      }
    };
    const end = () => {
      const y = dragRef.current.y;
      dragRef.current = { startY: 0, y: 0, active: false };
      if (y > 60) requestClose(); else setDragY(0);
    };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end, { passive: true });
    el.addEventListener('touchcancel', end, { passive: true });
    return () => {
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', end);
    };
  }, [requestClose]);

  const dragging = dragY > 0;
  return portal(
    <>
      <div
        onClick={requestClose}
        aria-hidden="true"
        className="v2-sh-scrim is-sheet fixed inset-0 z-[60]"
        style={{ opacity: visible ? 1 : 0, ...layer.scrim }}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        aria-labelledby={title ? titleId : eyebrow ? eyebrowId : undefined}
        data-testid={testId}
        data-layer={layer.attr}
        className="v2-sh-sheet fixed left-1/2 bottom-0 z-[70] w-full max-w-md flex flex-col"
        style={{
          ...layer.panel,
          maxHeight,
          height: fullHeight ? maxHeight : undefined,
          transform: `translate(-50%, ${visible ? dragY : '100%'}${visible ? 'px' : ''})`,
          transition: dragging ? 'none' : `transform ${visible ? 'var(--dur-sheet-open)' : 'var(--dur-sheet-close)'} var(--ease-out)`,
        }}
      >
        <div className="flex justify-center pb-3"><span aria-hidden="true" className="v2-sh-handle" /></div>
        <div className="v2-sh-head flex items-start justify-between gap-2.5 pb-3">
          <div className="min-w-0">
            {eyebrow && <div id={eyebrowId} className="v2-sh-eyebrow" style={{ color: `var(--${eyebrowTone})` }}>{eyebrow}</div>}
            {title && <div id={titleId} role="heading" aria-level={2} style={{ marginTop: eyebrow ? 5 : 0 }}>{title}</div>}
          </div>
          <button type="button" onClick={requestClose} aria-label="Fechar" className="v2-sh-close shrink-0 flex items-center justify-center" style={{ marginTop: -8 }}>
            <X size={16} />
          </button>
        </div>
        <div ref={bodyRef} className={`v2-sh-body data-form overflow-y-auto no-scrollbar mt-1 min-h-0${fullHeight ? ' flex-1' : ''}`}><OwnForm>{children}</OwnForm></div>
        {footer && <div className="v2-sh-foot shrink-0">{footer}</div>}
      </div>
    </>
  );
}

export function Dialog({ title, tone = 'coach', onClose, children, actions, header, testId }) {
  const { visible, requestClose } = useEnterExit(onClose, DIALOG_MS);
  const panelRef = useRef(null);
  useDialogFocus(panelRef, requestClose);
  return portal(
    <>
      <div
        onClick={requestClose}
        aria-hidden="true"
        className="v2-sh-scrim is-dialog fixed inset-0 z-[60]"
        style={{ opacity: visible ? 1 : 0 }}
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        aria-label={typeof title === 'string' ? title : undefined}
        data-testid={testId}
        className={`v2-sh-dialog${tone === 'coach' ? ' is-coach' : ''} fixed z-[70] left-1/2 top-1/2 w-[calc(100%-32px)] max-w-[calc(28rem-32px)] flex flex-col gap-3.5`}
        style={{
          transform: `translate(-50%, -50%) scale(${visible ? 1 : 0.96})`,
          opacity: visible ? 1 : 0,
        }}
      >
        {(header || title) && (
          <div className="flex items-center justify-between gap-2.5">
            <div className="min-w-0 flex-1">{header || <div role="heading" aria-level={2} className="v2-sh-dialog-title">{title}</div>}</div>
            <button type="button" onClick={requestClose} aria-label="Fechar" className="v2-sh-close shrink-0 flex items-center justify-center">
              <X size={15} />
            </button>
          </div>
        )}
        <div className="v2-sh-body data-form overflow-y-auto no-scrollbar min-h-0 flex flex-col gap-3.5"><OwnForm>{children}</OwnForm></div>
        {actions && <div className="flex gap-2 mt-1">{actions}</div>}
      </div>
    </>
  );
}
