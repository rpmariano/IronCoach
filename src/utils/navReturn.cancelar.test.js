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
    // Nesse tempo, o atleta vai a outro separador. (O scroll do ecrã antigo já se repôs, cedo: revisão do
    // bloco B, C. O que conta é o ecrã novo não ficar com ele.)
    scrollTo.mockClear();
    rerender({ activeTab: 'calendario', isCreatingOrEditing: false, ready: true, screen: null });
    act(() => { vi.advanceTimersByTime(2000); });
    expect(scrollTo).not.toHaveBeenCalledWith(expect.objectContaining({ top: 900 }));
    expect(isReturning()).toBe(false);
  });
});

/* 4.ª revisão (menor): com frames lentos, o regresso dava-se por acabado antes dos dois frames com que o
   Layout leva o ecrã novo ao topo, e o ecrã subia. Só acaba depois deles. */
describe('o regresso acaba depois dos frames do Layout', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  it('isReturning fica verdadeiro até passarem dois frames', () => {
    vi.useFakeTimers();
    const frames = [];
    vi.stubGlobal('requestAnimationFrame', (fn) => { frames.push(fn); return frames.length; });
    vi.stubGlobal('scrollTo', () => {});
    const botao = document.createElement('button');
    document.body.appendChild(botao);
    applyReturn({ origin: { el: botao }, scroll: { win: 10, main: 0 } });
    act(() => { vi.advanceTimersByTime(500); });
    // O botão já tem o foco: o regresso fez o seu, mas os frames do Layout ainda não correram.
    expect(document.activeElement).toBe(botao);
    expect(isReturning()).toBe(true);
    const correrFrames = () => { const agora = frames.splice(0); agora.forEach((fn) => fn()); };
    correrFrames();
    expect(isReturning()).toBe(true);
    correrFrames();
    expect(isReturning()).toBe(false);
    botao.remove();
  });
});

/* Revisão do bloco B, C: fechar pelo «voltar» um registo aberto pelo «+» procurava uma linha do menu que já
   não existe, e o scroll só se repunha ~1 s depois; se ele já tinha rolado, o ecrã saltava. */
describe('o scroll repõe-se cedo, e rolar ou tocar cancela o resto', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('sem o botão de origem, o scroll repõe-se logo depois dos frames do Layout', () => {
    vi.useFakeTimers();
    const scrollTo = vi.fn();
    vi.stubGlobal('scrollTo', scrollTo);
    applyReturn({ origin: { testId: 'linha-do-menu' }, scroll: { win: 500, main: 0 } });
    act(() => { vi.advanceTimersByTime(200); });
    expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 500 }));
    act(() => { vi.advanceTimersByTime(2000); });
  });

  it('rolou a meio da procura: o regresso pára e não salta', () => {
    vi.useFakeTimers();
    const scrollTo = vi.fn();
    vi.stubGlobal('scrollTo', scrollTo);
    applyReturn({ origin: { testId: 'linha-do-menu' }, scroll: { win: 500, main: 0 } });
    act(() => { vi.advanceTimersByTime(200); });
    scrollTo.mockClear();
    window.dispatchEvent(new Event('wheel'));
    act(() => { vi.advanceTimersByTime(2000); });
    expect(scrollTo).not.toHaveBeenCalled();
    expect(isReturning()).toBe(false);
  });

  it('tocou antes de o scroll se repor: nada se repõe', () => {
    vi.useFakeTimers();
    const scrollTo = vi.fn();
    vi.stubGlobal('scrollTo', scrollTo);
    applyReturn({ origin: { testId: 'linha-do-menu' }, scroll: { win: 500, main: 0 } });
    act(() => { vi.advanceTimersByTime(50); });
    window.dispatchEvent(new Event('touchstart'));
    act(() => { vi.advanceTimersByTime(2000); });
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('caminho de sempre: com o botão à vista, o foco vai a ele', () => {
    vi.useFakeTimers();
    vi.stubGlobal('scrollTo', () => {});
    const botao = document.createElement('button');
    document.body.appendChild(botao);
    applyReturn({ origin: { el: botao }, scroll: { win: 10, main: 0 } });
    act(() => { vi.advanceTimersByTime(500); });
    expect(document.activeElement).toBe(botao);
    botao.remove();
  });
});
