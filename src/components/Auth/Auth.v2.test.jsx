import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('../../lib/supabase', () => ({
  supabase: { auth: { signInWithPassword: vi.fn(), signUp: vi.fn(), signInWithOAuth: vi.fn() } },
}));

import Auth from './Auth';
import OfflineBootScreen from './OfflineBootScreen';

/* O lote 2 da migração v2: a entrada e o ecrã sem rede passam às peças do v2 (.v2-arr-*, .v2-btn). */
describe('Auth no Design v2', () => {
  it('um painel plano, o nome da app e os botões do v2', () => {
    render(<Auth />);
    expect(screen.getByTestId('auth-screen')).toHaveClass('v2-arr-auth');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('IronCoach');
    expect(screen.getByRole('button', { name: 'Entrar' })).toHaveClass('v2-btn');
    expect(screen.getByRole('button', { name: 'Entrar com Google' })).toHaveClass('v2-btn', 'is-quiet');
    expect(screen.getByLabelText('Email')).toHaveClass('v2-arr-input');
    expect(screen.getByLabelText('Palavra-passe')).toHaveClass('v2-arr-input');
  });

  it('o «ou» não é forçado a maiúsculas e a troca de modo continua a funcionar', () => {
    render(<Auth />);
    expect(screen.getByText('ou')).not.toHaveClass('uppercase');
    fireEvent.click(screen.getByRole('button', { name: /Criar conta/ }));
    expect(screen.getByText('Cria a tua conta')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Criar conta' })).toHaveClass('v2-btn');
  });

  it('sem email: o aviso de erro no v2', () => {
    render(<Auth />);
    fireEvent.submit(document.querySelector('form'));
    const alerta = screen.getByRole('alert');
    expect(alerta).toHaveTextContent('Preenche o email e a palavra-passe.');
    expect(alerta).toHaveClass('v2-arr-msg', 'is-danger');
  });
});

describe('OfflineBootScreen no Design v2', () => {
  it('a frase de cada causa e o botão de tentar outra vez', () => {
    const onRetry = vi.fn();
    const { rerender } = render(<OfflineBootScreen onRetry={onRetry} />);
    const ecra = screen.getByTestId('boot-offline');
    expect(ecra).toHaveClass('v2-arr-off');
    expect(ecra).toHaveAttribute('data-reason', 'network');
    expect(screen.getByRole('status')).toHaveTextContent('Sem ligação à internet');
    fireEvent.click(screen.getByRole('button', { name: 'Tentar agora' }));
    expect(onRetry).toHaveBeenCalledTimes(1);

    rerender(<OfflineBootScreen onRetry={onRetry} reason="server" />);
    expect(screen.getByRole('status')).toHaveTextContent('O servidor não está a responder');
    rerender(<OfflineBootScreen onRetry={onRetry} reason="slow" />);
    expect(screen.getByRole('status')).toHaveTextContent('A ligação está lenta');
    rerender(<OfflineBootScreen onRetry={onRetry} retrying />);
    expect(screen.getByRole('status')).toHaveTextContent('A ligar…');
    expect(screen.getByRole('button', { name: 'A tentar…' })).toBeDisabled();
  });

  it('vive no seu ficheiro: App.jsx só o importa', () => {
    const app = readFileSync(resolve(__dirname, '../../App.jsx'), 'utf8');
    expect(app).toMatch(/import OfflineBootScreen from '\.\/components\/Auth\/OfflineBootScreen'/);
    expect(app).not.toMatch(/function OfflineBootScreen/);
  });
});

/* As regras v2 no CSS do arranque: só tokens, raio 8, sem sombras, gradientes, vidro nem maiúsculas. */
describe('v2-arranque.css', () => {
  const css = readFileSync(resolve(__dirname, '../../styles/v2-arranque.css'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '');

  it('sem cores fixas', () => {
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/rgba?\(/);
  });

  it('sem sombras, gradientes, desfoque nem maiúsculas forçadas', () => {
    expect(css).not.toMatch(/box-shadow:(?!\s*none)/);
    expect(css).not.toMatch(/gradient\(/);
    expect(css).not.toMatch(/backdrop-filter|blur\(/);
    expect(css).not.toMatch(/text-transform|letter-spacing/);
  });

  it('só classes .v2-arr-*', () => {
    const seletores = css.match(/(^|\})\s*([^{}@]+)\{/g) || [];
    for (const s of seletores) {
      const sel = s.replace(/^\}?\s*/, '').replace(/\{$/, '');
      if (/^(from|to|\d+%)/.test(sel.trim())) continue;
      for (const parte of sel.split(',')) expect(parte).toMatch(/\.v2-arr/);
    }
  });
});
