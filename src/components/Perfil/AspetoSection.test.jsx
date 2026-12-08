import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';

const update = vi.fn();
const eq = vi.fn();
vi.mock('../../lib/supabase', () => ({
  supabase: { from: vi.fn(() => ({ update: (...a) => { update(...a); return { eq: (...b) => eq(...b) }; } })) },
}));

const { useAppStore } = await import('../../store');
const { default: AspetoSection, ASPETO_SAVE_ERROR } = await import('./AspetoSection');
const { UI_THEME_KEY } = await import('../../utils/uiTheme');
const { HAPTICS_KEY, haptic } = await import('../../utils/haptics');

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute('data-ui-theme');
  update.mockClear();
  eq.mockReset();
  act(() => useAppStore.setState({ session: { user: { id: 'u1' } }, profile: { id: 'u1', ui_theme: 'ardosia' } }));
});

describe('Perfil › Aspeto', () => {
  it('três temas, cada um com amostra e nome; a Ardósia escolhida por omissão', () => {
    render(<AspetoSection />);
    expect(screen.getByRole('heading', { name: 'Aspeto' })).toBeTruthy();
    const radios = screen.getAllByRole('radio');
    expect(radios.map((r) => r.textContent)).toEqual(['Ardósia', 'Cinza', 'Claro']);
    expect(screen.getByRole('radio', { name: 'Ardósia' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByTestId('perfil-aspeto-claro').querySelector('.v2-aspeto-amostra')).toBeTruthy();
  });

  it('tocar aplica logo, guarda no telemóvel e na conta', async () => {
    eq.mockResolvedValue({ error: null });
    render(<AspetoSection />);
    fireEvent.click(screen.getByRole('radio', { name: 'Claro' }));
    expect(document.documentElement.getAttribute('data-ui-theme')).toBe('claro');
    expect(localStorage.getItem(UI_THEME_KEY)).toBe('claro');
    expect(update).toHaveBeenCalledWith({ ui_theme: 'claro' });
    expect(eq).toHaveBeenCalledWith('id', 'u1');
    await waitFor(() => expect(useAppStore.getState().profile.ui_theme).toBe('claro'));
    expect(screen.getByRole('radio', { name: 'Claro' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.queryByTestId('perfil-aspeto-erro')).toBeNull();
  });

  it('se a conta não gravar, diz-se que não ficou guardado; tocar outra vez no mesmo tema volta a tentar', async () => {
    eq.mockResolvedValueOnce({ error: { message: 'falhou' } });
    render(<AspetoSection />);
    fireEvent.click(screen.getByRole('radio', { name: 'Cinza' }));
    expect(await screen.findByText(ASPETO_SAVE_ERROR)).toBeTruthy();
    expect(ASPETO_SAVE_ERROR).toBe('Não consegui guardar. Tenta outra vez.');
    expect(document.documentElement.getAttribute('data-ui-theme')).toBe('cinza');
    eq.mockResolvedValueOnce({ error: null });
    fireEvent.click(screen.getByRole('radio', { name: 'Cinza' }));
    expect(update).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(screen.queryByTestId('perfil-aspeto-erro')).toBeNull());
    await waitFor(() => expect(useAppStore.getState().profile.ui_theme).toBe('cinza'));
  });

  it('as setas mudam de tema (grupo de rádio)', async () => {
    eq.mockResolvedValue({ error: null });
    render(<AspetoSection />);
    const ard = screen.getByRole('radio', { name: 'Ardósia' });
    ard.focus();
    fireEvent.keyDown(ard, { key: 'ArrowRight' });
    expect(document.documentElement.getAttribute('data-ui-theme')).toBe('cinza');
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('radio', { name: 'Cinza' })));
  });

  it('em demo não toca na base de dados', () => {
    act(() => useAppStore.setState({ session: { user: { id: 'demo-user' } } }));
    render(<AspetoSection />);
    fireEvent.click(screen.getByRole('radio', { name: 'Claro' }));
    expect(update).not.toHaveBeenCalled();
    expect(document.documentElement.getAttribute('data-ui-theme')).toBe('claro');
  });
});

describe('Perfil › Aspeto › Vibração (r32, lote 1)', () => {
  const withReduced = (on) => {
    window.matchMedia = vi.fn().mockImplementation((q) => ({ matches: on && /reduce/.test(q), media: q, addEventListener() {}, removeEventListener() {} }));
  };
  afterEach(() => { delete window.matchMedia; delete window.navigator.vibrate; });

  it('o interruptor «Vibração» ligado por omissão; desligar grava no telemóvel e a vibração para', () => {
    const vibrate = vi.fn();
    window.navigator.vibrate = vibrate;
    render(<AspetoSection />);
    const sw = screen.getByRole('switch', { name: /Vibração/ });
    expect(screen.getByTestId('perfil-vibracao')).toHaveClass('v2-pfs-switch');
    expect(sw).toBeChecked();
    fireEvent.click(sw);
    expect(sw).not.toBeChecked();
    expect(localStorage.getItem(HAPTICS_KEY)).toBe('off');
    haptic('tap');
    expect(vibrate).not.toHaveBeenCalled();
    // Ligar outra vez vibra uma vez, de amostra.
    fireEvent.click(sw);
    expect(sw).toBeChecked();
    expect(localStorage.getItem(HAPTICS_KEY)).toBe('on');
    expect(vibrate).toHaveBeenCalledWith(10);
    // Não toca na conta: é do dispositivo, como o tema guardado.
    expect(update).not.toHaveBeenCalled();
  });

  it('com movimento reduzido no sistema, vem desligada', () => {
    withReduced(true);
    render(<AspetoSection />);
    expect(screen.getByRole('switch', { name: /Vibração/ })).not.toBeChecked();
  });
});
