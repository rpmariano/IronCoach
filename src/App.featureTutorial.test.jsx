import React from 'react';
import { render, screen, act, waitFor, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/* O tutorial com interruptor («v1 lite», revisão pré-deploy): o primeiro acesso decide-o UMA vez
   (os interruptores podem chegar depois, e o arranque não pode saltar a meio para o tutorial), e um
   ?tutorial=1 com o tutorial desligado não o deixa pedido. Pelo modo demo do primeiro acesso
   (?demo=true&onboarding=1), que não precisa de servidor. */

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
import { FEATURE_BASE } from './store/featureFlagsSlice';

const waitLong = { timeout: 8000 };
const setUrl = (search) => window.history.replaceState(null, '', `/${search}`);

describe('App — o tutorial com interruptor (v1 lite)', () => {
  beforeEach(() => {
    localStorage.clear();
    useAppStore.setState({ session: null, tutorialOpen: false, onboardingOpen: false });
  });
  afterEach(() => {
    useAppStore.setState({ featureFlags: { ...FEATURE_BASE }, tutorialOpen: false });
    setUrl('');
  });

  it('desligado no primeiro acesso: o arranque; ligar depois não salta para o tutorial a meio', async () => {
    useAppStore.setState({ featureFlags: { ...FEATURE_BASE, tutorial: false } });
    setUrl('?demo=true&onboarding=1');
    render(<App />);
    expect(await screen.findByTestId('onboarding', {}, waitLong)).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Passos do tutorial' })).toBeNull();
    // Os interruptores chegam depois, com o tutorial ligado: a decisão já está tomada.
    act(() => { useAppStore.setState({ featureFlags: { ...FEATURE_BASE, tutorial: true } }); });
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(screen.queryByRole('navigation', { name: 'Passos do tutorial' })).toBeNull();
    expect(screen.getByTestId('onboarding')).toBeInTheDocument();
  });

  it('ligado no primeiro acesso: o tutorial primeiro', async () => {
    useAppStore.setState({ featureFlags: { ...FEATURE_BASE, tutorial: true } });
    setUrl('?demo=true&onboarding=1');
    render(<App />);
    expect(await screen.findByRole('navigation', { name: 'Passos do tutorial' }, waitLong)).toBeInTheDocument();
  });

  it('?tutorial=1 com o tutorial desligado: não fica pedido', async () => {
    useAppStore.setState({ featureFlags: { ...FEATURE_BASE, tutorial: false } });
    setUrl('?demo=true&tutorial=1');
    render(<App />);
    await waitFor(() => expect(screen.queryByTestId('boot-splash')).toBeNull(), waitLong);
    expect(useAppStore.getState().tutorialOpen).toBe(false);
    expect(screen.queryByRole('navigation', { name: 'Passos do tutorial' })).toBeNull();
  });

  /* Revisão de ed155713: aberto, o primeiro acesso não fecha sozinho. Um pedido preso que acabava por falhar tirava
     o needsOnboarding, e o arranque sumia a meio e aparecia o Início. */
  it('aberto o primeiro acesso, uma lista que falha depois não o fecha a meio', async () => {
    useAppStore.setState({ featureFlags: { ...FEATURE_BASE, tutorial: false } });
    setUrl('?demo=true&onboarding=1');
    render(<App />);
    expect(await screen.findByTestId('onboarding', {}, waitLong)).toBeInTheDocument();
    act(() => { useAppStore.setState({ failedSlices: { training: true } }); });
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(screen.getByTestId('onboarding')).toBeInTheDocument();
    act(() => { useAppStore.setState({ failedSlices: {} }); });
  });

  /* Revisão de a97946d6: acabado noutro aparelho, o perfil relido diz `onboarding_done`, e o arranque fechava no
     publicado; ficava aberto e o «Já uso a app noutro dispositivo» gravava valores velhos por cima. */
  it('aberto o primeiro acesso, o perfil relido com o arranque feito fecha-o', async () => {
    useAppStore.setState({ featureFlags: { ...FEATURE_BASE, tutorial: false } });
    setUrl('?demo=true&onboarding=1');
    render(<App />);
    expect(await screen.findByTestId('onboarding', {}, waitLong)).toBeInTheDocument();
    act(() => { useAppStore.setState((s) => ({ profile: { ...s.profile, onboarding_done: true } })); });
    await waitFor(() => expect(screen.queryByTestId('onboarding')).toBeNull());
  });
  it('outra sessão (sair e voltar a entrar) larga o primeiro acesso', async () => {
    useAppStore.setState({ featureFlags: { ...FEATURE_BASE, tutorial: false } });
    setUrl('?demo=true&onboarding=1');
    render(<App />);
    expect(await screen.findByTestId('onboarding', {}, waitLong)).toBeInTheDocument();
    const { session, profile } = useAppStore.getState();
    act(() => { useAppStore.setState({ session: null }); });
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    act(() => { useAppStore.setState({ session, profile: { ...profile, onboarding_done: true } }); });
    await waitFor(() => expect(screen.queryByTestId('onboarding')).toBeNull());
  });

  /* Revisão de 41a1b0f7: uma tentativa falhada marcava a gravação como «daqui», e acabado noutro aparelho o arranque
     ficava aberto e a tentativa seguinte gravava os valores velhos por cima. */
  it('uma tentativa falhada, e depois o arranque feito noutro aparelho: fecha', async () => {
    useAppStore.setState({ featureFlags: { ...FEATURE_BASE, tutorial: false } });
    setUrl('?demo=true&onboarding=1');
    render(<App />);
    expect(await screen.findByTestId('onboarding', {}, waitLong)).toBeInTheDocument();
    const falhar = vi.fn(async () => false);
    act(() => { useAppStore.setState({ markOnboardingDone: falhar }); });
    fireEvent.click(screen.getByRole('button', { name: /^Já uso a app/ }));
    await waitFor(() => expect(falhar).toHaveBeenCalled());
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(screen.getByTestId('onboarding')).toBeInTheDocument();
    act(() => { useAppStore.setState((s) => ({ profile: { ...s.profile, onboarding_done: true } })); });
    await waitFor(() => expect(screen.queryByTestId('onboarding')).toBeNull());
  });
});
