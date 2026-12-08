import React from 'react';
import { render, screen, act, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';

/* A linha «O plano» do Início abre o ecrã «O plano» na App inteira (2026-12-08). Pelo modo demo,
   que não precisa de servidor. A demo é dia de prova (a secção de hoje esconde-se), por isso a
   prova de hoje sai do store antes de procurar a linha. */

vi.mock('./lib/supabase', () => {
  const chain = new Proxy({}, { get: (_t, prop) => (prop === 'then' ? undefined : () => chain) });
  return {
    supabase: {
      auth: {
        getSession: () => Promise.resolve({ data: { session: null }, error: null }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
        signInWithPassword: vi.fn(), signUp: vi.fn(), signInWithOAuth: vi.fn(),
      },
      from: () => chain,
      storage: { from: () => chain },
      channel: () => ({ on() { return this; }, subscribe() { return this; } }),
      removeChannel: () => {},
    },
    logAppEvent: vi.fn(),
    sendPendingAppLogs: vi.fn(),
    invokeEdgeFunctionWithTimeout: vi.fn(async () => ({ data: null, error: null })),
  };
});

import App from './App';
import { useAppStore } from './store';
import { todayISO } from './lib/utils';

const waitLong = { timeout: 8000 };

describe('App: a linha «O plano» do Início', () => {
  afterEach(() => {
    act(() => useAppStore.setState({ openCreationMode: null }));
    window.history.replaceState(null, '', '/');
  });

  it('tocar na linha desenha o ecrã «O plano» por cima do Início', async () => {
    localStorage.clear();
    window.history.replaceState(null, '', '/?demo=true');
    render(<App />);
    await waitFor(() => expect(screen.queryByTestId('boot-splash')).toBeNull(), waitLong);
    await screen.findByTestId('home-v2', {}, waitLong);
    const hoje = todayISO();
    act(() => {
      const s = useAppStore.getState();
      useAppStore.setState({ raceEvents: (s.raceEvents || []).filter((r) => String(r.date).slice(0, 10) !== hoje) });
    });
    const linha = await screen.findByTestId('home-v2-plano', {}, waitLong);
    expect(screen.queryByTestId('plano-screen')).toBeNull();
    fireEvent.click(linha);
    const ecra = await screen.findByTestId('plano-screen', {}, waitLong);
    expect(ecra).toHaveTextContent('O plano');
    expect(screen.getByRole('heading', { name: 'O plano' })).toBeInTheDocument();
  }, 20000);
});
