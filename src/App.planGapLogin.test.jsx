import React from 'react';
import { render, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/* A oferta da falha de plano (utils/planGap.js) também sai depois de um login novo (o SIGNED_IN a
   partir do ecrã de entrada), não só no arranque com a sessão guardada; o TOKEN_REFRESHED e o
   SIGNED_IN do mesmo utilizador já carregado não a voltam a pedir (revisão de 2026-12-07). */

const mocks = vi.hoisted(() => ({ getSession: vi.fn(), authCallback: null, offer: vi.fn(() => Promise.resolve(null)) }));

vi.mock('./lib/supabase', () => {
  const chain = new Proxy({}, { get: (_t, prop) => (prop === 'then' ? undefined : () => chain) });
  return {
    supabase: {
      auth: {
        lastRefreshFailure: null,
        getSession: (...a) => mocks.getSession(...a),
        onAuthStateChange: (cb) => { mocks.authCallback = cb; return { data: { subscription: { unsubscribe() {} } } }; },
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

vi.mock('./utils/planGap', async (orig) => ({
  ...(await orig()),
  offerPlanGapAfterLoad: (...a) => mocks.offer(...a),
}));

import App from './App';
import { useAppStore } from './store';

describe('App — a oferta da falha de plano depois de um login novo', () => {
  let originalLoad;
  beforeEach(() => {
    localStorage.clear();
    mocks.offer.mockClear();
    mocks.getSession.mockReset();
    originalLoad = useAppStore.getState().loadInitialData;
    useAppStore.setState({ session: null, loadInitialData: async () => {}, proactiveKeyRequested: null });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ build: 'x' }), { status: 200 })));
  });
  afterEach(() => {
    useAppStore.setState({ loadInitialData: originalLoad, session: null });
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it('o SIGNED_IN de um login novo pede a oferta uma vez; o TOKEN_REFRESHED do mesmo utilizador não', async () => {
    mocks.getSession.mockResolvedValue({ data: { session: null }, error: null });
    render(<App />);
    await waitFor(() => expect(mocks.authCallback).toBeTypeOf('function'));
    expect(mocks.offer).not.toHaveBeenCalled();

    const sessao = { user: { id: 'u-novo' }, access_token: 'a' };
    await act(async () => { mocks.authCallback('SIGNED_IN', sessao); });
    expect(mocks.offer).toHaveBeenCalledTimes(1);
    const [loading, { skip }] = mocks.offer.mock.calls[0];
    await expect(loading).resolves.toBeUndefined();
    expect(skip()).toBe(false);
    // Uma notificação tocada vai primeiro.
    useAppStore.setState({ proactiveKeyRequested: 'race_eve:r1' });
    expect(skip()).toBe(true);

    await act(async () => { mocks.authCallback('TOKEN_REFRESHED', sessao); });
    await act(async () => { mocks.authCallback('SIGNED_IN', sessao); });
    expect(mocks.offer).toHaveBeenCalledTimes(1);
  });
});
