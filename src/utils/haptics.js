import { useRef, useCallback, useEffect, useSyncExternalStore } from 'react';
import { carouselPageWidth } from './settledTab';

/* A vibração da app (r32, lote 1, 2026-12-08): um só sítio que decide. Quem chama diz o que
   aconteceu, não o padrão:
     select   10 ms         mudar de separador, escolher um dia, um chip, uma opção, um interruptor
     tap      15 ms         ação primária (o «+», enviar à Carol)
     success  [20, 40, 30]  guardado (a confirmação do registo, o toast de sucesso, o check-in)
     warn     [40, 60, 40]  abrir uma confirmação de perigo, o toast de erro
   Não vibra com a preferência «Vibração» desligada (Perfil › Aspeto). Sem escolha guardada, fica
   ligada, a não ser que o sistema peça movimento reduzido. O iPhone não tem navigator.vibrate:
   aí não faz nada, e nunca lança. */

export const HAPTIC_PATTERNS = Object.freeze({
  select: 10,
  tap: 15,
  success: [20, 40, 30],
  warn: [40, 60, 40],
});

export const HAPTICS_KEY = 'ironcoach.haptics';
const HAPTICS_EVENT = 'ironcoach:haptics';

function prefersReducedMotion() {
  try {
    return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches === true;
  } catch {
    return false;
  }
}

/** A vibração está ligada? A escolha guardada manda; sem ela, ligada salvo movimento reduzido. */
export function hapticsEnabled() {
  let stored = null;
  try { stored = window.localStorage?.getItem(HAPTICS_KEY); } catch { /* storage bloqueado */ }
  if (stored === 'on') return true;
  if (stored === 'off') return false;
  return !prefersReducedMotion();
}

export function setHapticsEnabled(on) {
  try { window.localStorage?.setItem(HAPTICS_KEY, on ? 'on' : 'off'); } catch { /* storage bloqueado */ }
  try { window.dispatchEvent(new CustomEvent(HAPTICS_EVENT, { detail: !!on })); } catch { /* sem DOM */ }
}

function subscribeHaptics(cb) {
  if (typeof window === 'undefined') return () => {};
  const onStorage = (e) => { if (e?.key === HAPTICS_KEY) cb(); };
  window.addEventListener(HAPTICS_EVENT, cb);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(HAPTICS_EVENT, cb);
    window.removeEventListener('storage', onStorage);
  };
}

export function useHapticsEnabled() {
  return useSyncExternalStore(subscribeHaptics, hapticsEnabled, () => true);
}

/** O padrão em bruto (a medalha tem os seus). Respeita a preferência; sem vibrate, não faz nada. */
export const triggerHaptic = (pattern = 15) => {
  if (!hapticsEnabled()) return;
  if (typeof window !== 'undefined' && typeof navigator !== 'undefined' && 'vibrate' in navigator && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(pattern);
    } catch {
      // Evita quebras em navegadores que bloqueiem a API
    }
  }
};

/** A vibração por tipo: 'select' | 'tap' | 'success' | 'warn'. Um tipo desconhecido não vibra. */
export function haptic(kind) {
  const pattern = Object.prototype.hasOwnProperty.call(HAPTIC_PATTERNS, kind) ? HAPTIC_PATTERNS[kind] : null;
  if (pattern != null) triggerHaptic(pattern);
}

/** Vibra uma vez quando `open` passa a verdadeiro (as confirmações de perigo ao abrir). */
export function useHapticOnOpen(open, kind = 'warn') {
  useEffect(() => {
    if (open) haptic(kind);
  }, [open, kind]);
}

/* O tique do carrossel, à medida que o cartão ativo muda: o `select` comum (r32, 2026-12-08), para
   todos os carrosséis falarem a mesma língua que a barra de baixo e os seletores. Antes eram 30 ms. */
const carouselTick = () => haptic('select');

/**
 * Custom React hook for adding haptic feedback to carousels.
 * Dispara o feedback tátil (15ms tick) sempre que o cartão ativo muda
 * (via botões, paginação, swipe/touch ou scroll).
 */
export function useCarouselHaptics(scrollRef, itemCount, currentIndex, setCurrentIndex) {
  const activeIndexRef = useRef(currentIndex);
  activeIndexRef.current = currentIndex;

  // Enquanto uma animação de scroll disparada por nós (scrollTo, ex.: clique
  // num separador) está em curso, o próprio scroll nativo passa por índices
  // intermédios (ex.: 0 -> 1 -> 2 -> 3) e dispara eventos "scroll" para cada
  // um deles. Sem esta guarda, handleScroll interpretava essas posições
  // intermédias como a nova seleção do utilizador e sobrepunha-se ao índice
  // final já definido de forma síncrona pelo próprio scrollTo — na prática,
  // clicar num separador distante (não adjacente) podia acabar por "voltar"
  // ao separador errado. O swipe manual nunca passa por aqui porque só move
  // um índice de cada vez, por isso o problema só era visível ao clicar.
  const programmaticScrollRef = useRef(false);
  const programmaticScrollTimeoutRef = useRef(null);
  const programmaticScrollEndCleanupRef = useRef(null);

  const changeCard = useCallback((newIndex) => {
    if (newIndex >= 0 && newIndex < itemCount && newIndex !== activeIndexRef.current) {
      activeIndexRef.current = newIndex;
      setCurrentIndex(newIndex);
      carouselTick();
      return true;
    }
    return false;
  }, [itemCount, setCurrentIndex]);

  // 2026-10-05 (A1): a largura da página é a FRACIONÁRIA (carouselPageWidth).
  // Com `offsetWidth` (arredondado) num Pixel de 411,43 px o índice e o
  // destino do scrollTo erravam 0,43 px por página — o snap corrigia-os e o
  // separador do fim nunca contava como assente.
  const handleScroll = useCallback(() => {
    if (programmaticScrollRef.current) return;
    const width = carouselPageWidth(scrollRef.current);
    if (width > 0) {
      const idx = Math.round(scrollRef.current.scrollLeft / width);
      changeCard(idx);
    }
  }, [scrollRef, changeCard]);

  const handleTouchMove = useCallback(() => {
    // Um toque real do utilizador significa que ele está a assumir o
    // controlo do carrossel — cancela de imediato a supressão de scroll
    // programático para que o gesto responda sem atraso.
    programmaticScrollRef.current = false;
    const width = carouselPageWidth(scrollRef.current);
    if (width > 0) {
      const idx = Math.round(scrollRef.current.scrollLeft / width);
      changeCard(idx);
    }
  }, [scrollRef, changeCard]);

  const scrollTo = useCallback((idx, instant = false) => {
    const targetIdx = Math.max(0, Math.min(itemCount - 1, idx));
    const distance = Math.abs(targetIdx - activeIndexRef.current);
    if (targetIdx !== activeIndexRef.current) {
      changeCard(targetIdx);
    } else {
      carouselTick();
    }
    if (scrollRef.current) {
      const el = scrollRef.current;
      programmaticScrollRef.current = true;
      if (programmaticScrollTimeoutRef.current) clearTimeout(programmaticScrollTimeoutRef.current);
      if (programmaticScrollEndCleanupRef.current) {
        programmaticScrollEndCleanupRef.current();
        programmaticScrollEndCleanupRef.current = null;
      }

      const clearGuard = () => { programmaticScrollRef.current = false; };

      // scrollend (quando suportado) é o sinal exato de que a animação
      // nativa acabou — mais preciso do que um temporizador fixo.
      if ('onscrollend' in el) {
        const onScrollEnd = () => { clearGuard(); el.removeEventListener('scrollend', onScrollEnd); };
        el.addEventListener('scrollend', onScrollEnd);
        programmaticScrollEndCleanupRef.current = () => el.removeEventListener('scrollend', onScrollEnd);
      }

      // Rede de segurança para quando scrollend não existe (ou nunca dispara,
      // ex.: alvo igual à posição atual): a duração real do scroll suave
      // nativo cresce com a distância percorrida — saltar 2+ separadores
      // (ex.: de um do meio para o da ponta) podia ultrapassar folgadamente
      // os 500ms fixos de antes, a guarda caía a meio da animação e o
      // próximo evento de scroll, apanhado numa posição intermédia, era lido
      // como a escolha do utilizador — o separador "saltava" para o destino
      // e logo a seguir "voltava" para o vizinho.
      programmaticScrollTimeoutRef.current = setTimeout(clearGuard, instant ? 60 : 550 + distance * 220);

      const left = targetIdx * carouselPageWidth(el);
      if (typeof el.scrollTo === 'function') {
        el.scrollTo({ left, behavior: instant ? 'instant' : 'smooth' });
      } else {
        el.scrollLeft = left;
      }
    }
  }, [scrollRef, itemCount, changeCard]);

  return { handleScroll, handleTouchMove, scrollTo, changeCard };
}
