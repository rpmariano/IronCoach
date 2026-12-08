import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';

vi.mock('../../lib/supabase', () => ({
  supabase: { auth: { signInWithPassword: vi.fn(), signUp: vi.fn(), signInWithOAuth: vi.fn() } },
}));

import Auth from './Auth';
import { demoHref, exitDemoHref, DEMO_VARIANTS, isDemoSession } from '../../utils/demoLinks';

/* O modo demo a partir do ecrã de entrada (pedido do Rui, 2026-12-08): só em dev. */
const loc = (search, pathname = '/') => ({ pathname, search });

afterEach(() => vi.unstubAllEnvs());

describe('demoLinks', () => {
  it('a demo e as variantes: só o caminho e os parâmetros dela, o resto do endereço fica de fora', () => {
    expect(demoHref(null, loc('?tab=coach&carol=x'))).toBe('/?demo=true');
    expect(demoHref('provas', loc(''))).toBe('/?demo=true&provas=1');
    expect(demoHref('carga', loc('', '/IronHealth/'))).toBe('/IronHealth/?demo=true&carga=1');
    expect(demoHref('xpto', loc(''))).toBe('/?demo=true');
    expect(DEMO_VARIANTS.map((v) => v.key)).toEqual(['provas', 'carga', 'onboarding']);
  });

  it('sair: só o caminho, sem query nenhuma (nem tutorial=1 nem tab= passam para a sessão real)', () => {
    expect(exitDemoHref(loc('?demo=true'))).toBe('/');
    expect(exitDemoHref(loc('?demo=true&tutorial=1&tab=perfil'))).toBe('/');
    expect(exitDemoHref(loc('?demo=true&onboarding=1&tab=perfil&carol=x', '/IronHealth/'))).toBe('/IronHealth/');
    expect(isDemoSession({ user: { id: 'demo-user' } })).toBe(true);
    expect(isDemoSession({ user: { id: 'u1' } })).toBe(false);
    expect(isDemoSession(null)).toBe(false);
  });
});

describe('Auth: a entrada em modo demo', () => {
  it('em dev: por baixo do login, «Entrar em modo demo» e as três variantes', () => {
    vi.stubEnv('DEV', true);
    const antes = window.location;
    Object.defineProperty(window, 'location', { configurable: true, value: { ...antes, pathname: '/', search: '?tab=coach' } });
    try {
      render(<Auth />);
      const bloco = screen.getByTestId('auth-demo');
      // Depois do login (o formulário e o Google vêm antes).
      expect(screen.getByRole('button', { name: 'Entrar' }).compareDocumentPosition(bloco) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      // Uma ligação com o aspeto do botão secundário, como as variantes são ligações.
      const entrar = screen.getByRole('link', { name: 'Entrar em modo demo' });
      expect(entrar).toHaveClass('v2-btn', 'is-quiet');
      expect(entrar).toHaveAttribute('href', '/?demo=true');
      expect(screen.getByRole('link', { name: 'Com provas corridas' })).toHaveAttribute('href', '/?demo=true&provas=1');
      expect(screen.getByRole('link', { name: 'Carga a pedir cautela' })).toHaveAttribute('href', '/?demo=true&carga=1');
      expect(screen.getByRole('link', { name: 'Primeiro acesso' })).toHaveAttribute('href', '/?demo=true&onboarding=1');
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: antes });
    }
  });

  it('em produção (DEV=false): nem o botão nem as variantes', () => {
    vi.stubEnv('DEV', false);
    render(<Auth />);
    expect(screen.getByRole('button', { name: 'Entrar' })).toBeInTheDocument();
    expect(screen.queryByTestId('auth-demo')).toBeNull();
    expect(screen.queryByRole('link', { name: /modo demo/ })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Primeiro acesso' })).toBeNull();
  });
});
