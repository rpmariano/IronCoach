import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, within, act } from '@testing-library/react';
import { useAppStore } from '../../store';
import { setDesignV2 } from '../../utils/designV2';
import Layout from './Layout';

vi.mock('../shared/ReportIssueButton', () => ({ default: () => null }));
vi.mock('../shared/BugNotificationsHandler', () => ({ default: () => null }));

/* O menu do «+» no Design v2 (pedido do Rui, 25/11): uma folha de baixo com linhas planas, pela
   ordem pedida; desligado, as pílulas de sempre. */

beforeEach(() => {
  window.localStorage.clear();
  useAppStore.setState({ activeTab: 'home', openCreationMode: null, navGuard: null });
});
afterEach(() => act(() => setDesignV2(false)));

describe('Layout — o menu do «+» no v2', () => {
  it('desligado: o menu de sempre, sem a folha', () => {
    render(<Layout><div /></Layout>);
    fireEvent.click(screen.getByRole('button', { name: 'Registar treino, refeição ou prova' }));
    expect(screen.queryByTestId('fab-sheet-v2')).toBeNull();
    expect(screen.getByText('Registar corrida')).toBeInTheDocument();
  });

  it('ligado: uma folha com as linhas pela ordem pedida, e cada uma abre o seu registo', () => {
    act(() => setDesignV2(true));
    // No v2 o + abre pelo openRegistrationV2 (exclusivo com o hub, 4.ª crítica).
    const openRegistrationV2 = vi.fn();
    useAppStore.setState({ openRegistrationV2 });
    render(<Layout><div /></Layout>);
    fireEvent.click(screen.getByRole('button', { name: 'Registar treino, refeição ou prova' }));
    const sheet = screen.getByTestId('fab-sheet-v2');
    expect(sheet).toHaveAttribute('role', 'dialog');
    const linhas = within(sheet).getAllByRole('button').filter((b) => b.getAttribute('aria-label') !== 'Fechar').map((b) => b.textContent);
    expect(linhas.slice(0, 5)).toEqual(['Registar corrida', 'Registar refeição', 'Registar ginásio', 'Registar avaliação', 'Marcar prova']);
    fireEvent.click(within(sheet).getByText('Registar corrida'));
    expect(openRegistrationV2).toHaveBeenCalledWith('run', null);
    expect(screen.queryByTestId('fab-sheet-v2')).toBeNull();
  });

  it('o ✕ fecha a folha', () => {
    act(() => setDesignV2(true));
    render(<Layout><div /></Layout>);
    fireEvent.click(screen.getByRole('button', { name: 'Registar treino, refeição ou prova' }));
    fireEvent.click(within(screen.getByTestId('fab-sheet-v2')).getByRole('button', { name: 'Fechar' }));
    expect(screen.queryByTestId('fab-sheet-v2')).toBeNull();
  });

  it('o foco: abre na primeira linha, fica preso na folha, o Escape fecha e volta ao «+»', () => {
    act(() => setDesignV2(true));
    render(<Layout><div /></Layout>);
    const mais = screen.getByRole('button', { name: 'Registar treino, refeição ou prova' });
    mais.focus();
    fireEvent.click(mais);
    const sheet = screen.getByTestId('fab-sheet-v2');
    expect(sheet).toHaveAttribute('aria-modal', 'true');
    expect(document.activeElement).toBe(within(sheet).getByTestId('fab-v2-run'));
    // O Tab no fim volta ao princípio (o ✕); o Shift+Tab no princípio vai ao fim.
    const botoes = within(sheet).getAllByRole('button');
    botoes[botoes.length - 1].focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(botoes[0]);
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(botoes[botoes.length - 1]);
    // O Escape fecha, e o foco volta ao «+».
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('fab-sheet-v2')).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Registar treino, refeição ou prova' }));
  });

  // 20.ª crítica, P3: fechar um registo aberto pelo «+» levava o foco ao título escondido «Início».
  it.each([['um registo', 'Registar corrida', () => useAppStore.setState({ openCreationMode: null })], ['a folha da água', 'Registar água', () => useAppStore.setState({ waterSheetOpen: false })]])(
    'fechar %s aberto pelo «+» devolve o foco ao «+»', async (_nome, linha, fechar) => {
      act(() => setDesignV2(true));
      useAppStore.setState({ openRegistrationV2: (mode) => useAppStore.setState({ openCreationMode: mode }), waterSheetOpen: false, featureFlags: { water: true } });
      render(<Layout><div /></Layout>);
      const mais = screen.getByRole('button', { name: 'Registar treino, refeição ou prova' });
      mais.focus();
      fireEvent.click(mais);
      fireEvent.click(within(screen.getByTestId('fab-sheet-v2')).getByText(linha));
      // O registo abre por cima e o foco vai para o título dele; ao fechar, perdia-se.
      document.activeElement.blur();
      act(() => fechar());
      await act(() => new Promise((r) => setTimeout(r, 200)));
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Registar treino, refeição ou prova' }));
    });

  it('o separador da Carol: no v2 o balão do Lucide (20 px), com o nome «Carol»; na v1 a cara dela', () => {
    const { unmount } = render(<Layout><div /></Layout>);
    const v1 = screen.getByRole('button', { name: 'Carol' });
    expect(v1.querySelector('svg.lucide-carol')).not.toBeNull();
    expect(within(v1).queryByTestId('nav-carol-icon-v2')).toBeNull();
    unmount();
    act(() => setDesignV2(true));
    render(<Layout><div /></Layout>);
    const v2 = screen.getByRole('button', { name: 'Carol' });
    const icon = within(v2).getByTestId('nav-carol-icon-v2');
    expect(icon).toHaveClass('lucide-message-circle');
    expect(icon).toHaveAttribute('width', '20');
    expect(v2.querySelector('svg.lucide-carol')).toBeNull();
    expect(v2).toHaveTextContent('Carol');
  });

  it('a data do cabeçalho no v2 cabe numa linha: «qua, 25 nov»', async () => {
    const { shortDatePt } = await import('./Layout');
    expect(shortDatePt(new Date(2026, 10, 25))).toBe('qua, 25 nov');
    act(() => setDesignV2(true));
    render(<Layout><div /></Layout>);
    expect(document.querySelector('header[data-app-header] .v2-app-brand + p').textContent).toBe(shortDatePt(new Date()));
  });
});

