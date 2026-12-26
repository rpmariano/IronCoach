import React from 'react';
import { describe, it, expect, vi, beforeEach, onTestFinished } from 'vitest';
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react';

/* Apagar a conta com 14 dias para se arrepender (decisão do Rui, 2026-11-30): pedir, cancelar, o
   aviso fixo, o texto da data, os erros das RPC e o 409 do resumo do dia. */

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), invoke: vi.fn() }));
vi.mock('../../lib/supabase', () => ({
  supabase: {
    rpc: (...a) => mocks.rpc(...a),
  },
  invokeEdgeFunctionWithTimeout: (...a) => mocks.invoke(...a),
}));

const { useAppStore } = await import('../../store');
const { ToastProvider } = await import('../shared/ToastProvider');
const { default: AccountDeletionSection } = await import('./AccountDeletionSection');
const { default: AccountDeletionBanner } = await import('../Layout/AccountDeletionBanner');
const { deletionDayISO, deletionDayLabel, pendingDeletionDay } = await import('../../utils/accountDeletion');

const withToast = (ui) => render(<ToastProvider>{ui}</ToastProvider>);

beforeEach(() => {
  mocks.rpc.mockReset();
  useAppStore.setState({ profile: { id: 'u1', deletion_requested_at: null } });
});

describe('a data', () => {
  it('o pedido mais 14 dias, ou o dia que o servidor disse', () => {
    expect(deletionDayISO('2026-11-30T10:00:00')).toBe('2026-12-14');
    expect(deletionDayISO('2026-11-30T10:00:00', '2026-12-15')).toBe('2026-12-15');
    expect(deletionDayLabel('2026-12-14', '2026-11-30')).toBe('14 dez');
    expect(deletionDayLabel('2027-01-03', '2026-12-20')).toBe('3 jan 2027');
    expect(pendingDeletionDay({ deletion_requested_at: null })).toBeNull();
    expect(pendingDeletionDay({ deletion_requested_at: '2026-11-30T10:00:00' })).toBe('2026-12-14');
  });
});

describe('Perfil · Apagar a conta', () => {
  // Revisão de 3d4bf6bc: sem o perfil lido não se sabe se há pedido; o cancelar fica à vista, e funciona.
  it('sem o perfil lido, o cancelar aparece ao lado do apagar, chama a RPC e não cria perfil', async () => {
    useAppStore.setState({ profile: null });
    mocks.rpc.mockResolvedValueOnce({ data: null, error: null });
    withToast(<AccountDeletionSection />);
    expect(screen.getByRole('button', { name: 'Apagar a conta' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar e manter a conta' }));
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('cancel_account_deletion'));
    expect(useAppStore.getState().profile).toBeNull();
  });

  it('um perfil sem id não ganha campos ao cancelar', async () => {
    useAppStore.setState({ profile: { coach_intervention_status: 'needed' } });
    mocks.rpc.mockResolvedValueOnce({ data: null, error: null });
    withToast(<AccountDeletionSection />);
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar e manter a conta' }));
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('cancel_account_deletion'));
    await act(async () => {});
    expect(useAppStore.getState().profile).toEqual({ coach_intervention_status: 'needed' });
  });

  it('o contrário: com o perfil lido e sem pedido, não há cancelar', () => {
    withToast(<AccountDeletionSection />);
    expect(screen.queryByRole('button', { name: 'Cancelar e manter a conta' })).toBeNull();
  });

  it('o botão abre a confirmação com o que se apaga, a data e que se pode cancelar; sem travessões', () => {
    withToast(<AccountDeletionSection />);
    fireEvent.click(screen.getByRole('button', { name: 'Apagar a conta' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('os registos, as fotos, a conversa com a Carol e as provas');
    expect(dialog).toHaveTextContent(/ao fim de 14 dias, a \d{1,2} [a-z]{3}/);
    expect(dialog).toHaveTextContent('entra na app e cancela');
    expect(dialog.textContent).not.toMatch(/—/);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('confirmar chama a RPC e passa ao estado pendente, com a data', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: '2026-12-14', error: null });
    withToast(<AccountDeletionSection />);
    fireEvent.click(screen.getByRole('button', { name: 'Apagar a conta' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Apagar a conta' }).at(-1));
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('request_account_deletion'));
    expect(await screen.findByTestId('account-deletion-pending')).toHaveTextContent('A tua conta vai ser apagada a 14 dez');
    expect(useAppStore.getState().profile.deletion_requested_at).toBeTruthy();
    expect(within(screen.getByTestId('account-deletion')).queryByRole('button', { name: /^Apagar a conta$/ })).toBeNull();
  });

  it('um erro da RPC: o aviso claro e nada muda', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: 'boom' } });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    withToast(<AccountDeletionSection />);
    fireEvent.click(screen.getByRole('button', { name: 'Apagar a conta' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Apagar a conta' }).at(-1));
    expect(await screen.findByText('Não consegui pedir para apagar a conta. Tenta outra vez daqui a pouco.')).toBeInTheDocument();
    expect(useAppStore.getState().profile.deletion_requested_at).toBeNull();
  });

  it('com o pedido feito: «Cancelar e manter a conta» chama a RPC e volta o botão', async () => {
    useAppStore.setState({ profile: { id: 'u1', deletion_requested_at: '2026-11-30T10:00:00' } });
    mocks.rpc.mockResolvedValueOnce({ data: null, error: null });
    withToast(<AccountDeletionSection />);
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar e manter a conta' }));
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledWith('cancel_account_deletion'));
    expect(await screen.findByRole('button', { name: 'Apagar a conta' })).toBeInTheDocument();
    expect(useAppStore.getState().profile.deletion_requested_at).toBeNull();
  });
});

describe('o aviso fixo no topo', () => {
  it('sem pedido, nada', () => {
    withToast(<AccountDeletionBanner />);
    expect(screen.queryByTestId('account-deletion-banner')).toBeNull();
  });

  it('com pedido: «A tua conta vai ser apagada a 14 dez.»; cancelar chama a RPC e o aviso sai', async () => {
    // Em 2026: a partir de 2027 o dia leva o ano («14 dez 2026»).
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-01T12:00:00Z'));
    onTestFinished(() => vi.useRealTimers());
    useAppStore.setState({ profile: { id: 'u1', deletion_requested_at: '2026-11-30T10:00:00' } });
    mocks.rpc.mockResolvedValueOnce({ data: null, error: null });
    withToast(<AccountDeletionBanner />);
    expect(screen.getByTestId('account-deletion-banner')).toHaveTextContent('A tua conta vai ser apagada a 14 dez.');
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar e manter a conta' }));
    await waitFor(() => expect(screen.queryByTestId('account-deletion-banner')).toBeNull());
  });

  it('a altura do aviso volta a medir-se quando muda de tamanho (ResizeObserver); sai com ele', () => {
    const obs = [];
    const RO = globalThis.ResizeObserver;
    globalThis.ResizeObserver = class { constructor(cb) { this.cb = cb; obs.push(this); } observe() {} disconnect() { this.off = true; } };
    try {
      useAppStore.setState({ profile: { id: 'u1', deletion_requested_at: '2026-11-30T10:00:00' } });
      const { unmount } = withToast(<AccountDeletionBanner />);
      const el = screen.getByTestId('account-deletion-banner');
      expect(obs).toHaveLength(1);
      Object.defineProperty(el, 'offsetHeight', { configurable: true, value: 88 });
      act(() => obs[0].cb());
      expect(document.documentElement.style.getPropertyValue('--deletion-banner-h')).toBe('88px');
      unmount();
      expect(obs[0].off).toBe(true);
      expect(document.documentElement.style.getPropertyValue('--deletion-banner-h')).toBe('');
    } finally {
      globalThis.ResizeObserver = RO;
    }
  });

  it('um erro ao cancelar: o aviso claro, e o aviso do topo fica', async () => {
    useAppStore.setState({ profile: { id: 'u1', deletion_requested_at: '2026-11-30T10:00:00' } });
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: 'boom' } });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    withToast(<AccountDeletionBanner />);
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar e manter a conta' }));
    expect(await screen.findByText('Não consegui cancelar o pedido. Tenta outra vez daqui a pouco.')).toBeInTheDocument();
    expect(screen.getByTestId('account-deletion-banner')).toBeInTheDocument();
  });
});

describe('o resumo do dia com o pedido para apagar a conta (409)', () => {
  it('sem resumo nem erro; o perfil passa a pendente e a linha aparece', async () => {
    const { default: CarolDeletionLine } = await import('../shared/CarolDeletionLine');
    mocks.invoke.mockResolvedValueOnce({ data: null, error: 'Conta a apagar.', isDeletionPending: true, code: 'account_deletion_pending', status: 409 });
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await useAppStore.getState().loadDailySummary({ force: true });
    expect(res).toBeNull();
    expect(mocks.invoke).toHaveBeenCalledWith('coach-daily-summary', { body: { force: true } });
    expect(useAppStore.getState().profile.deletion_requested_at).toBeTruthy();
    expect(spy).not.toHaveBeenCalledWith('Error loading daily summary:', expect.anything());
    withToast(<CarolDeletionLine />);
    expect(screen.getByTestId('carol-deletion-line')).toHaveTextContent('Cancela para voltares a falar com a Carol.');
  });
});

