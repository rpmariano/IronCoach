import React, { useState, useRef, useEffect, useId } from 'react';
import { rescueFocusSoon } from '../../utils/usefulFocus';
import { pushCloseStack, isTopOfCloseStack } from './Sheet';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

/* O Design v2: o cabeçalho é o painel, sem a faixa em gradiente de cada tema; o título na tinta e o
   ícone na cor do tema (no perigo, o vermelho). Os outros temas, a tinta secundária. */
const THEME_ICON = { danger: 'var(--danger)', warning: 'var(--warn)', race: 'var(--race)', coach: 'var(--coach)' };

export default function PremiumModal({
  isOpen,
  onClose,
  /* Chamado logo que o fecho começa (o Escape, o ✕, arrastar), antes da animação; onClose só no fim dela. */
  onClosing = null,
  title,
  subtitle,
  icon: Icon,
  theme = 'neutral',
  variant = 'bottom-sheet', // 'bottom-sheet' or 'dialog'
  children,
  maxWidth = 'max-w-md',
  enableDrag = true,
  testId,
  /* O «voltar» que a fecha deixa o ecrã onde estava (o reporScroll, como no menu do «+» e na folha da água). */
  keepScrollOnBack = false,
  /* Fica fixo em baixo, fora do que rola, com a área segura do telemóvel (a análise ao guardar: o «Fechar»). */
  footer = null,
}) {
  const [isClosing, setIsClosing] = useState(false);
  // Um id por folha (17.ª crítica, P2): com duas abertas, «modal-title» repetia-se e o nome da de cima
  // podia ser o da de baixo.
  const titleId = `modal-title-${useId().replace(/:/g, '')}`;
  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [renderOpen, setRenderOpen] = useState(isOpen);

  const touchStartY = useRef(0);
  const dragYRef = useRef(0);
  const isDraggingRef = useRef(false);
  const foraDoCorpoRef = useRef(false); // o toque nasceu na pega ou no cabeçalho
  const scrollRef = useRef(null);
  const dragAreaRef = useRef(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  /* Design v2 (2.ª crítica, 2026-11-28), o padrão do FabSheetV2: o Escape fecha pela pilha
     partilhada do Sheet.jsx (closeStack), a mesma das persianas, dos diálogos, do useEscapeClose e
     do voltar do telemóvel (closeTopOverlay): o que está por cima fecha primeiro. Ao abrir o foco
     entra no próprio diálogo (que se anuncia pelo título), e não num botão: num diálogo de eliminar,
     um Enter apagava logo; o Tab fica preso lá dentro enquanto ele está por cima; ao fechar volta a
     quem o abriu. */
  const dismissRef = useRef(null);
  useEffect(() => {
    if (!isOpen) return undefined;
    const box = dragAreaRef.current;
    if (!box) return undefined;
    const back = document.activeElement;
    const requestClose = () => dismissRef.current?.();
    const popClose = pushCloseStack(requestClose, { keepScroll: keepScrollOnBack });
    const SEL = 'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    const focusables = () => [...box.querySelectorAll(SEL)].filter((el) => !el.closest('[hidden]'));
    box.focus?.({ preventScroll: true });
    const onKey = (e) => {
      if (e.key !== 'Tab' || !isTopOfCloseStack(requestClose)) return;
      const list = focusables();
      if (!list.length) { e.preventDefault(); box.focus?.(); return; }
      const firstEl = list[0];
      const lastEl = list[list.length - 1];
      if (e.shiftKey && (document.activeElement === firstEl || !box.contains(document.activeElement))) {
        e.preventDefault();
        lastEl.focus();
      } else if (!e.shiftKey && (document.activeElement === lastEl || !box.contains(document.activeElement))) {
        e.preventDefault();
        firstEl.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      popClose();
      if (back && back !== document.body && document.contains(back)) back.focus?.();
      // Quem o abriu já não existe (o «Registo guardado», depois de o formulário fechar): o título do ecrã.
      rescueFocusSoon();
    };
  }, [isOpen, renderOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  // Handle open state transitions
  useEffect(() => {
    if (isOpen) {
      setRenderOpen(true);
      setIsClosing(false);
      setDragY(0);
      dragYRef.current = 0;
    } else if (renderOpen) {
      setIsClosing(true);
      const timer = setTimeout(() => {
        setRenderOpen(false);
      }, 400);
      return () => clearTimeout(timer);
    }
  }, [isOpen, renderOpen]);

  // Quem chama pode recusar o fecho (alterações por gravar, useCloseGuard): a folha volta ao lugar.
  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;
  const onClosingRef = useRef(onClosing);
  onClosingRef.current = onClosing;
  const handleDismiss = () => {
    if (isClosing) return;
    setIsClosing(true);
    onClosingRef.current?.();
    setTimeout(() => {
      onCloseRef.current?.();
      setTimeout(() => { if (isOpenRef.current) setIsClosing(false); }, 0);
    }, 400); // match animation duration
  };
  dismissRef.current = handleDismiss;

  useEffect(() => {
    if (!renderOpen || variant !== 'bottom-sheet' || !enableDrag) return;

    const el = dragAreaRef.current;
    if (!el) return;

    /* Um toque que começa a meio do texto nunca arrasta a folha (revisão da análise ao guardar, bloqueava): o dedo
       que desce para reler passava o topo e, 60 px depois, a folha ia-se. Só arrasta o toque que começa com o texto
       já no topo, ou fora dele (a pega e o cabeçalho arrastam sempre). */
    /* Revisão de 9f4d4b8b, 5 e 6: a pega e o cabeçalho arrastam sempre, mesmo com o texto rolado (o toque guarda se
       nasceu fora do corpo); uma zona que rola por dentro e não está no topo não deixa arrastar (sobe do alvo até ao
       painel); e um segundo dedo não volta a armar o arrasto. */
    const handleTouchStart = (e) => {
      if (e.touches.length > 1) return;
      const s = scrollRef.current;
      foraDoCorpoRef.current = !!s && !s.contains(e.target) && e.target !== el; // o próprio painel não é a pega
      for (let n = e.target; n && n !== el; n = n.parentElement) {
        if (n.scrollTop > 0) { isDraggingRef.current = false; return; }
      }
      touchStartY.current = e.touches[0].clientY;
      isDraggingRef.current = true;
      setIsDragging(true);
    };

    const handleTouchMove = (e) => {
      if (!isDraggingRef.current) return;
      const currentY = e.touches[0].clientY;
      /* A distância conta desde que o conteúdo chega ao topo, como no Sheet (revisão da análise ao guardar, 1): contava
         desde o início do toque, e voltar a subir no texto com o dedo a descer fechava a folha a quem lia. */
      if (dragYRef.current === 0 && scrollRef.current && ((!foraDoCorpoRef.current && scrollRef.current.scrollTop > 0) || currentY < touchStartY.current)) {
        touchStartY.current = currentY;
        return;
      }
      const deltaY = currentY - touchStartY.current;
      const isAtTop = foraDoCorpoRef.current || !scrollRef.current || scrollRef.current.scrollTop <= 0;

      if (deltaY > 0 && isAtTop) {
        if (e.cancelable) e.preventDefault(); // CANCELA PULL-TO-REFRESH
        dragYRef.current = deltaY;
        setDragY(deltaY);
      } else if (deltaY < 0 && dragYRef.current > 0) {
        if (e.cancelable) e.preventDefault();
        const nextVal = Math.max(0, deltaY);
        dragYRef.current = nextVal;
        setDragY(nextVal);
      }
    };

    const handleTouchEnd = () => {
      if (dragYRef.current > 60) {
        handleDismiss();
      } else {
        setDragY(0);
      }
      dragYRef.current = 0;
      isDraggingRef.current = false;
      setIsDragging(false);
    };

    const handleTouchCancel = () => {
      setDragY(0);
      dragYRef.current = 0;
      isDraggingRef.current = false;
      setIsDragging(false);
    };

    el.addEventListener('touchstart', handleTouchStart, { passive: true });
    el.addEventListener('touchmove', handleTouchMove, { passive: false });
    el.addEventListener('touchend', handleTouchEnd, { passive: true });
    el.addEventListener('touchcancel', handleTouchCancel, { passive: true });

    return () => {
      el.removeEventListener('touchstart', handleTouchStart);
      el.removeEventListener('touchmove', handleTouchMove);
      el.removeEventListener('touchend', handleTouchEnd);
      el.removeEventListener('touchcancel', handleTouchCancel);
    };
  }, [renderOpen, variant, enableDrag]);

  if (!renderOpen) return null;

  const iconColor = THEME_ICON[theme] || 'var(--v2-ink2)';
  const isDialog = variant === 'dialog';
  // O fundo escurece sem desfoque (sem vidro).
  const overlayAnimation = isClosing ? 'opacity-0' : 'opacity-100';
  
  let transformStyle = {};
  if (!isDialog) {
    transformStyle = {
      transform: isClosing ? 'translateY(100%)' : dragY > 0 ? `translateY(${dragY}px)` : 'translateY(0%)',
      transition: isDragging ? 'none' : 'transform 0.4s cubic-bezier(0.32, 0.72, 0, 1)',
    };
  } else {
    transformStyle = {
      transform: isClosing ? 'scale(0.95) translateY(10px)' : 'scale(1) translateY(0)',
      opacity: isClosing ? 0 : 1,
      transition: 'all 0.3s cubic-bezier(0.32, 0.72, 0, 1)'
    };
  }

  // Portal para o body: sem isto, "fixed" ancora-se ao antepassado mais
  // próximo com transform/filter/backdrop-filter (em vez do ecrã) — e com
  // glassmorphism a espalhar backdrop-filter por toda a app, cada vez mais
  // sítios tinham essa propriedade. O sintoma era a persiana abrir presa a
  // meio da página, com a maior parte por baixo da dobra e sem forma de lhe
  // chegar por scroll.
  return createPortal(
    <div data-layer="100" className={`fixed inset-0 z-[100] flex ${isDialog ? 'items-center justify-center p-4' : 'flex-col justify-end'}`}>
      {/* Backdrop */}
      <div 
        className={`fixed inset-0 bg-[var(--bg-scrim)] transition-all duration-400 ease-in-out ${overlayAnimation}`}
        onClick={handleDismiss}
        aria-hidden="true"
      />

      {/* Modal Container */}
      <div 
        ref={dragAreaRef}
        data-testid={testId}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        tabIndex={-1}
        className={`relative z-10 w-full ${maxWidth} flex flex-col overflow-hidden v2-modal ${isDialog ? 'is-dialog max-h-[90vh]' : `is-sheet max-h-[90vh]${footer ? '' : ' v2-pm-safe'}`}`}
        style={transformStyle}
      >
        {/* Grab Handle for Bottom Sheet */}
        {!isDialog && enableDrag && (
          <div 
            title="Toca para fechar persiana" 
            onClick={handleDismiss}
            className="absolute top-2 left-1/2 -translate-x-1/2 w-12 h-1.5 rounded-full bg-[var(--surface-dim)] z-20 cursor-pointer" 
          />
        )}

        {/* Header */}
        <div 
          className={`px-5 ${!isDialog && enableDrag ? 'pt-7' : 'pt-5'} pb-5 flex items-start justify-between relative shrink-0`}
          style={{ background: 'var(--v2-panel)' }}
        >
          {/* O título quebra em linhas e o grupo encolhe (19.ª crítica, P2): com «truncate» num grupo que não
              encolhia, um título comprido cortava-se e empurrava o ✕ para fora do ecrã. */}
          <div className="flex items-center gap-3 pr-2 min-w-0 flex-1" data-testid="premium-modal-head">
            {Icon && (
              <div
                data-testid="premium-modal-icon"
                className="w-10 h-10 shrink-0 rounded-full flex items-center justify-center bg-[var(--surface-chip)] border border-[var(--v2-rule)]"
              >
                <Icon className="w-5 h-5" style={{ color: iconColor }} strokeWidth={2.5} />
              </div>
            )}
            <div className="flex-1 min-w-0 pr-4">
              {title && <h2 id={titleId} className="v2-modal-t break-words" style={{ color: 'var(--v2-ink)' }}>{title}</h2>}
              {subtitle && <p className="text-[12.5px] mt-0.5 leading-snug font-medium" style={{ color: 'var(--v2-ink)', opacity: .82 }}>{subtitle}</p>}
            </div>
          </div>
          <button
            onClick={handleDismiss}
            // O circulo mantem os 32px de desenho; a area tocavel e de 44.
            className="v2-act is-icon shrink-0"
            aria-label="Fechar"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        {/* Content */}
        <div
          ref={scrollRef}
          className="data-form flex-1 overflow-y-auto overscroll-contain bg-[var(--surface-soft)]"
        >
          {children}
        </div>
        {footer && <div className="v2-pm-foot shrink-0" data-testid="premium-modal-footer">{footer}</div>}
      </div>
    </div>,
    document.body
  );
}
