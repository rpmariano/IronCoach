import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { triggerHaptic, useCarouselHaptics, haptic, HAPTIC_PATTERNS, HAPTICS_KEY, hapticsEnabled, setHapticsEnabled, useHapticsEnabled, useHapticOnOpen } from './haptics';

describe('haptics utility', () => {
  const originalVibrate = window.navigator.vibrate;

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    if (originalVibrate) {
      window.navigator.vibrate = originalVibrate;
    } else {
      delete window.navigator.vibrate;
    }
  });

  it('triggerHaptic calls navigator.vibrate with pattern', () => {
    const vibrateMock = vi.fn().mockReturnValue(true);
    window.navigator.vibrate = vibrateMock;

    triggerHaptic(15);
    expect(vibrateMock).toHaveBeenCalledWith(15);
  });

  it('handles missing navigator.vibrate gracefully without throwing', () => {
    delete window.navigator.vibrate;
    expect(() => triggerHaptic()).not.toThrow();
  });
});

describe('useCarouselHaptics hook', () => {
  it('triggers haptic on scrollTo and updates scroll position', () => {
    const vibrateMock = vi.fn().mockReturnValue(true);
    window.navigator.vibrate = vibrateMock;

    const scrollRef = {
      current: {
        offsetWidth: 300,
        scrollLeft: 0,
        scrollTo: vi.fn(),
      },
    };
    const setCurrentIndex = vi.fn();

    const { result } = renderHook(() => useCarouselHaptics(scrollRef, 3, 0, setCurrentIndex));

    act(() => {
      result.current.scrollTo(1);
    });

    expect(vibrateMock).toHaveBeenCalledWith(10);
    expect(setCurrentIndex).toHaveBeenCalledWith(1);
    expect(scrollRef.current.scrollTo).toHaveBeenCalledWith({ left: 300, behavior: 'smooth' });
  });

  /* 2026-10-05 (A1): o destino do salto usa a largura FRACIONÁRIA. Com o
     offsetWidth arredondado (379) num carrossel de 379,43 px o salto ia para
     1516 em vez de 1517,72 e o separador do fim nunca contava como assente. */
  it('scrollTo usa a largura fracionária (Pixel, 379,43 px)', () => {
    window.navigator.vibrate = vi.fn().mockReturnValue(true);
    const scrollRef = {
      current: {
        offsetWidth: 379,
        getBoundingClientRect: () => ({ width: 379.43 }),
        scrollLeft: 0,
        scrollTo: vi.fn(),
      },
    };
    const { result } = renderHook(() => useCarouselHaptics(scrollRef, 5, 0, vi.fn()));
    act(() => { result.current.scrollTo(4); });
    const { left } = scrollRef.current.scrollTo.mock.calls[0][0];
    expect(left).toBeCloseTo(4 * 379.43, 5);
  });

  it('o índice do deslize também usa a largura fracionária', () => {
    window.navigator.vibrate = vi.fn().mockReturnValue(true);
    // 3,5 páginas de 411,43 px = 1440,0 — com 411 dava 3,504 → 4.
    const scrollRef = {
      current: {
        offsetWidth: 411,
        getBoundingClientRect: () => ({ width: 411.43 }),
        scrollLeft: 1439.9,
      },
    };
    const setCurrentIndex = vi.fn();
    const { result } = renderHook(() => useCarouselHaptics(scrollRef, 5, 0, setCurrentIndex));
    act(() => { result.current.handleScroll(); });
    expect(setCurrentIndex).toHaveBeenCalledWith(3);
  });

  it('triggers haptic on touchmove when index changes', () => {
    const vibrateMock = vi.fn().mockReturnValue(true);
    window.navigator.vibrate = vibrateMock;

    const scrollRef = {
      current: {
        offsetWidth: 300,
        scrollLeft: 300,
      },
    };
    const setCurrentIndex = vi.fn();

    const { result } = renderHook(() => useCarouselHaptics(scrollRef, 3, 0, setCurrentIndex));

    act(() => {
      result.current.handleTouchMove();
    });

    expect(vibrateMock).toHaveBeenCalledWith(10);
    expect(setCurrentIndex).toHaveBeenCalledWith(1);
  });

  it('ignores intermediate onScroll events fired by its own scrollTo animation (regression: clicking a distant tab landed on the wrong one)', () => {
    vi.useFakeTimers();
    const vibrateMock = vi.fn().mockReturnValue(true);
    window.navigator.vibrate = vibrateMock;

    const scrollRef = {
      current: {
        offsetWidth: 300,
        scrollLeft: 0,
        scrollTo: vi.fn(({ left }) => { scrollRef.current.scrollLeft = left; }),
      },
    };
    const setCurrentIndex = vi.fn();

    const { result } = renderHook(() => useCarouselHaptics(scrollRef, 5, 0, setCurrentIndex));

    // Clique num separador distante (índice 0 -> 3), como acontece ao saltar
    // de "Corrida" para "Corpo" no Dashboard.
    act(() => {
      result.current.scrollTo(3);
    });
    expect(setCurrentIndex).toHaveBeenCalledWith(3);
    setCurrentIndex.mockClear();

    // O scroll nativo em curso passa por posições intermédias (1 e 2) e
    // dispara "scroll" para cada uma — estas NÃO podem sobrepor-se ao
    // índice 3 já definido pelo clique.
    act(() => {
      scrollRef.current.scrollLeft = 300; // índice 1
      result.current.handleScroll();
      scrollRef.current.scrollLeft = 600; // índice 2
      result.current.handleScroll();
    });
    expect(setCurrentIndex).not.toHaveBeenCalled();

    // Depois da janela de supressão, um scroll genuíno do utilizador volta a
    // ser respeitado normalmente. A janela cresce com a distância percorrida
    // (550ms + 220ms por separador saltado) — para uma distância de 3 são
    // precisos 1210ms, não os 500ms fixos de antes (era exatamente esse
    // teto curto que causava a regressão descrita no título deste teste).
    act(() => {
      vi.advanceTimersByTime(1210);
    });
    act(() => {
      scrollRef.current.scrollLeft = 300; // índice 1
      result.current.handleScroll();
    });
    expect(setCurrentIndex).toHaveBeenCalledWith(1);

    vi.useRealTimers();
  });

  it('handleTouchMove cancels scroll suppression so a genuine gesture takes over immediately', () => {
    vi.useFakeTimers();
    const vibrateMock = vi.fn().mockReturnValue(true);
    window.navigator.vibrate = vibrateMock;

    const scrollRef = {
      current: {
        offsetWidth: 300,
        scrollLeft: 0,
        scrollTo: vi.fn(({ left }) => { scrollRef.current.scrollLeft = left; }),
      },
    };
    const setCurrentIndex = vi.fn();

    const { result } = renderHook(() => useCarouselHaptics(scrollRef, 5, 0, setCurrentIndex));

    act(() => {
      result.current.scrollTo(3);
    });
    setCurrentIndex.mockClear();

    act(() => {
      scrollRef.current.scrollLeft = 300; // índice 1, ainda dentro da animação
      result.current.handleTouchMove();
    });
    expect(setCurrentIndex).toHaveBeenCalledWith(1);

    vi.useRealTimers();
  });
});

describe('haptic(): os quatro tipos e a preferência «Vibração» (r32, lote 1)', () => {
  let vibrate;
  const setReduced = (on) => {
    window.matchMedia = vi.fn().mockImplementation((q) => ({ matches: on && /reduce/.test(q), media: q, addEventListener() {}, removeEventListener() {} }));
  };
  beforeEach(() => {
    localStorage.removeItem(HAPTICS_KEY);
    vibrate = vi.fn().mockReturnValue(true);
    window.navigator.vibrate = vibrate;
    delete window.matchMedia;
  });
  afterEach(() => {
    localStorage.removeItem(HAPTICS_KEY);
    delete window.navigator.vibrate;
    delete window.matchMedia;
  });

  it('cada tipo tem o seu padrão', () => {
    expect(HAPTIC_PATTERNS).toEqual({ select: 10, tap: 15, success: [20, 40, 30], warn: [40, 60, 40] });
    for (const kind of ['select', 'tap', 'success', 'warn']) {
      haptic(kind);
      expect(vibrate).toHaveBeenLastCalledWith(HAPTIC_PATTERNS[kind]);
    }
    expect(vibrate).toHaveBeenCalledTimes(4);
  });

  it('um tipo desconhecido não vibra', () => {
    haptic('trovao');
    haptic('constructor');
    expect(vibrate).not.toHaveBeenCalled();
  });

  it('desligada não vibra, nem pelo triggerHaptic em bruto (a medalha)', () => {
    setHapticsEnabled(false);
    expect(localStorage.getItem(HAPTICS_KEY)).toBe('off');
    expect(hapticsEnabled()).toBe(false);
    haptic('success');
    triggerHaptic([40, 30, 60]);
    expect(vibrate).not.toHaveBeenCalled();
    setHapticsEnabled(true);
    haptic('tap');
    expect(vibrate).toHaveBeenCalledWith(15);
  });

  it('sem escolha guardada: ligada, a não ser que o sistema peça movimento reduzido', () => {
    expect(hapticsEnabled()).toBe(true);
    setReduced(true);
    expect(hapticsEnabled()).toBe(false);
    haptic('select');
    expect(vibrate).not.toHaveBeenCalled();
    // A escolha explícita ganha ao sistema.
    setHapticsEnabled(true);
    haptic('select');
    expect(vibrate).toHaveBeenCalledWith(10);
  });

  it('sem navigator.vibrate (iPhone) não faz nada e não lança', () => {
    delete window.navigator.vibrate;
    expect(() => { for (const k of ['select', 'tap', 'success', 'warn']) haptic(k); }).not.toThrow();
  });

  it('um vibrate que lança não parte a app', () => {
    window.navigator.vibrate = vi.fn(() => { throw new Error('bloqueado'); });
    expect(() => haptic('warn')).not.toThrow();
  });

  it('useHapticsEnabled acompanha a mudança', () => {
    const { result } = renderHook(() => useHapticsEnabled());
    expect(result.current).toBe(true);
    act(() => setHapticsEnabled(false));
    expect(result.current).toBe(false);
  });

  it('useHapticOnOpen vibra uma vez ao abrir, não ao fechar', () => {
    const { rerender } = renderHook(({ open }) => useHapticOnOpen(open, 'warn'), { initialProps: { open: false } });
    expect(vibrate).not.toHaveBeenCalled();
    rerender({ open: true });
    rerender({ open: true });
    expect(vibrate).toHaveBeenCalledTimes(1);
    expect(vibrate).toHaveBeenCalledWith([40, 60, 40]);
    rerender({ open: false });
    expect(vibrate).toHaveBeenCalledTimes(1);
  });
});
