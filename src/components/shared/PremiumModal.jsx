import React, { useState, useRef, useEffect } from 'react';
import { useDesignV2 } from '../../utils/designV2';
import { pushCloseStack, isTopOfCloseStack } from './Sheet';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

/* Ponto 3 do redesenho: cada tema passa à cor do seu significado. O 'gym'
   era âmbar (#a16207 → #eab308) — o âmbar é da prova; o 'warning' era
   laranja e passa ao coral; o 'run' era roxo e o 'nutri' verde (que é o
   --ok), ambos fora do esquema. O subtítulo lê-se sobre a cor cheia, por
   isso é a tinta escura do tom em vez de um branco esbatido.

   O título e o subtítulo ficam em cima da PONTA ESCURA do gradiente (135deg
   começa no canto superior esquerdo, que é onde o texto vive), e a ponta
   escura era uma mistura a 55% com o fundo da app: aí a tinta do tom dava
   2,46:1 (corpo), 2,66 (nutrição), 2,70 (danger), 2,75 (warn), 3,35 (ginásio),
   3,62 (corrida) — nenhum chegava a AA. `deep()` mantém o gradiente na mesma
   matéria e no mesmo sentido, mas pára a 15% do caminho para o fundo: o pior
   caso passa a 4,53:1 e o melhor a 7,52:1. A prova e a Carol continuam com os
   seus gradientes próprios (--grad-race já dava 5,73:1; --grad-coach-legible
   é o --grad-coach travado no degrau que a tinta ainda lê). */
const deep = (c) => `color-mix(in srgb, ${c} 85%, var(--bg-app))`;

// No v2, a cor do ícone de cada tema (o cabeçalho é o painel, sem gradiente).
const V2_ICON = { danger: 'var(--danger)', warning: 'var(--warn)', race: 'var(--race)', coach: 'var(--coach)' };

const THEMES = {
  coach: {
    bg: 'var(--grad-coach-legible)',
    subColor: 'var(--coach-ink)'
  },
  race: {
    bg: 'var(--grad-race)',
    subColor: 'var(--race-ink)'
  },
  run: {
    bg: `linear-gradient(135deg, ${deep('var(--run)')}, var(--run))`,
    subColor: 'var(--run-ink)'
  },
  gym: {
    bg: `linear-gradient(135deg, ${deep('var(--gym)')}, var(--gym))`,
    subColor: 'var(--gym-ink)'
  },
  nutri: {
    bg: `linear-gradient(135deg, ${deep('var(--nutrition)')}, var(--nutrition))`,
    subColor: 'var(--nutrition-ink)'
  },
  body: {
    bg: `linear-gradient(135deg, ${deep('var(--body)')}, var(--body))`,
    subColor: 'var(--body-ink)'
  },
  danger: {
    bg: `linear-gradient(135deg, ${deep('var(--danger)')}, var(--danger))`,
    subColor: 'var(--danger-ink)'
  },
  warning: {
    bg: `linear-gradient(135deg, ${deep('var(--warn)')}, var(--warn))`,
    subColor: 'var(--warn-ink)'
  },
  info: {
    bg: 'var(--grad-coach-legible)',
    subColor: 'var(--coach-ink)'
  },
  neutral: {
    bg: 'linear-gradient(135deg, var(--brand-deep-1), var(--brand-deep-2))',
    subColor: 'var(--text-2)'
  }
};

export default function PremiumModal({
  isOpen,
  onClose,
  title,
  subtitle,
  icon: Icon,
  theme = 'neutral',
  variant = 'bottom-sheet', // 'bottom-sheet' or 'dialog'
  children,
  maxWidth = 'max-w-md',
  enableDrag = true,
  testId,
}) {
  const v2 = useDesignV2();
  const [isClosing, setIsClosing] = useState(false);
  const [dragY, setDragY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [renderOpen, setRenderOpen] = useState(isOpen);

  const touchStartY = useRef(0);
  const dragYRef = useRef(0);
  const isDraggingRef = useRef(false);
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
     quem o abriu. Na v1, como sempre. */
  const dismissRef = useRef(null);
  useEffect(() => {
    if (!v2 || !isOpen) return undefined;
    const box = dragAreaRef.current;
    if (!box) return undefined;
    const back = document.activeElement;
    const requestClose = () => dismissRef.current?.();
    const popClose = pushCloseStack(requestClose);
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
    };
  }, [v2, isOpen, renderOpen]); // eslint-disable-line react-hooks/exhaustive-deps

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

  const handleDismiss = () => {
    if (isClosing) return;
    setIsClosing(true);
    setTimeout(() => {
      onCloseRef.current?.();
    }, 400); // match animation duration
  };
  dismissRef.current = handleDismiss;

  useEffect(() => {
    if (!renderOpen || variant !== 'bottom-sheet' || !enableDrag) return;

    const el = dragAreaRef.current;
    if (!el) return;

    const handleTouchStart = (e) => {
      touchStartY.current = e.touches[0].clientY;
      isDraggingRef.current = true;
      setIsDragging(true);
    };

    const handleTouchMove = (e) => {
      if (!isDraggingRef.current) return;
      const currentY = e.touches[0].clientY;
      const deltaY = currentY - touchStartY.current;
      const isAtTop = !scrollRef.current || scrollRef.current.scrollTop <= 0;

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

  const baseTheme = THEMES[theme] || THEMES.neutral;
  /* O Design v2 (utils/designV2.js): sem a faixa em gradiente; o painel, o título na tinta e o ícone
     na cor do tema (no perigo, o vermelho). */
  const activeTheme = v2 ? { bg: 'var(--v2-panel)', subColor: 'var(--v2-ink)', icon: V2_ICON[theme] || 'var(--v2-ink2)' } : baseTheme;
  const isDialog = variant === 'dialog';
  // No v2, o fundo escurece sem desfoque (sem vidro).
  const overlayAnimation = v2
    ? (isClosing ? 'opacity-0' : 'opacity-100')
    : (isClosing ? 'opacity-0 backdrop-blur-none' : 'opacity-100 backdrop-blur-sm');
  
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
    <div className={`fixed inset-0 z-[100] flex ${isDialog ? 'items-center justify-center p-4' : 'flex-col justify-end'}`}>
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
        aria-labelledby={title ? "modal-title" : undefined}
        tabIndex={v2 ? -1 : undefined}
        className={v2
          ? `relative z-10 w-full ${maxWidth} flex flex-col overflow-hidden v2-modal ${isDialog ? 'is-dialog max-h-[90vh]' : 'is-sheet max-h-[90vh] pb-safe'}`
          : `relative z-10 w-full ${maxWidth} bg-[var(--bg-sheet)] backdrop-blur-[20px] border border-[var(--border-glass)] flex flex-col shadow-[inset_0_2px_10px_rgba(255,255,255,0.05),0_30px_60px_rgba(0,0,0,0.4)] overflow-hidden ${
          isDialog ? 'rounded-2xl max-h-[90vh]' : 'rounded-t-[28px] max-h-[90vh] pb-safe'
        }`}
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
          style={{ background: activeTheme.bg }}
        >
          <div className="flex items-center gap-3 pr-2">
            {Icon && (
              <div
                data-testid="premium-modal-icon"
                className={v2
                  ? 'w-10 h-10 shrink-0 rounded-full flex items-center justify-center bg-[var(--surface-chip)] border border-[var(--v2-rule)]'
                  : 'w-10 h-10 shrink-0 rounded-full bg-white/20 flex items-center justify-center backdrop-blur-md border border-white/30 shadow-sm'}
              >
                <Icon className="w-5 h-5" style={{ color: activeTheme.icon || activeTheme.subColor }} strokeWidth={2.5} />
              </div>
            )}
            <div className="flex-1 min-w-0 pr-4">
              {title && <h3 id="modal-title" className="text-base font-bold leading-tight truncate" style={{ color: activeTheme.subColor }}>{title}</h3>}
              {subtitle && <p className="text-[12.5px] mt-0.5 leading-snug font-medium" style={{ color: activeTheme.subColor, opacity: .82 }}>{subtitle}</p>}
            </div>
          </div>
          <button
            onClick={handleDismiss}
            // O circulo mantem os 32px de desenho; a area tocavel e de 44.
            className="tap-44 shrink-0 active:scale-95 transition-transform"
            aria-label="Fechar"
          >
            {/* Era branco sobre um scrim preto a 15% — por cima de um
                cabeçalho claro isso desaparecia. Mesma insignia do ícone do
                título (branco a 20%) e a tinta do tom por cima. */}
            {/* No v2: o botão do painel, por tokens (sem branco translúcido), a tinta secundária. */}
            <span
              className={v2
                ? 'w-8 h-8 rounded-full flex items-center justify-center border border-[var(--v2-rule)] hover:bg-[var(--surface-glass-hover)]'
                : 'w-8 h-8 rounded-full bg-white/20 flex items-center justify-center hover:bg-white/30'}
              style={{ color: v2 ? 'var(--v2-ink2)' : activeTheme.subColor }}
            >
              <X size={18} />
            </span>
          </button>
        </div>

        {/* Content */}
        <div
          ref={scrollRef}
          className="data-form flex-1 overflow-y-auto overscroll-contain bg-[var(--surface-soft)]"
        >
          {children}
        </div>
      </div>
    </div>,
    document.body
  );
}
