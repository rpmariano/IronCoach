import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { applyReturn, isReturning } from './navReturn';
import { useAppNavigationHistory } from './appNavigationHistory';

/* 3.ª revisão da 19.ª (menor): o regresso que ainda procura o botão de origem (até ~1 s) é cancelado
   quando se muda de ecrã nesse tempo; antes, o ecrã novo ficava com o scroll do antigo. */
describe('o regresso pendente cancela-se ao mudar de ecrã', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('mudar de separador enquanto o regresso procura o botão: o scroll antigo não se repõe', () => {
    vi.useFakeTimers();
    const scrollTo = vi.fn();
    vi.stubGlobal('scrollTo', scrollTo);
    const { rerender } = renderHook((p) => useAppNavigationHistory({ setActiveTab: vi.fn(), closeTopScreen: vi.fn(), ...p }), {
      initialProps: { activeTab: 'home', isCreatingOrEditing: false, ready: true, screen: null },
    });
    // Um regresso para um botão que já não existe: fica à procura dele.
    act(() => { applyReturn({ origin: { testId: 'ja-nao-existe' }, scroll: { win: 900, main: 0 } }); });
    act(() => { vi.advanceTimersByTime(200); });
    expect(isReturning()).toBe(true);
    // Nesse tempo, o atleta vai a outro separador.
    rerender({ activeTab: 'calendario', isCreatingOrEditing: false, ready: true, screen: null });
    act(() => { vi.advanceTimersByTime(2000); });
    expect(scrollTo).not.toHaveBeenCalledWith(expect.objectContaining({ top: 900 }));
    expect(isReturning()).toBe(false);
  });
});
