import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

/* #120/#119 (v2): o registo de ginásio começa pelo print, como a Nova corrida, e uma leitura que
   falha diz-se em PT, com «Tentar outra vez». O v1 fica como estava. */

vi.mock('../../utils/firstRecord', () => ({ firstRecordMoment: () => null }));
const mocks = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: (table) => {
      if (table === 'athlete_exercises') {
        const chain = { select: () => chain, eq: () => chain, order: () => chain, limit: () => Promise.resolve({ data: [], error: null }) };
        return chain;
      }
      return {};
    },
  },
  invokeEdgeFunctionWithTimeout: (...args) => mocks.invoke(...args),
}));
vi.mock('../../lib/image', () => ({
  compressImage: () => Promise.resolve({ dataUrl: 'data:image/jpeg;base64,AAA', base64: 'AAA' }),
}));

const { useAppStore } = await import('../../store');
const { default: GymRegistration } = await import('./GymRegistration');
const { setDesignV2 } = await import('../../utils/designV2');

const selectPhoto = async () => {
  const input = document.querySelector('input[type="file"]');
  await fireEvent.change(input, { target: { files: [new File(['x'], 't.jpg', { type: 'image/jpeg' })] } });
  await screen.findByAltText('Print 1');
};
const stepTitles = () => [...document.querySelectorAll('h2, h3')].map((h) => h.textContent.trim());

beforeEach(() => {
  window.localStorage.clear();
  mocks.invoke.mockReset();
  useAppStore.setState({ profile: { id: 'user-1' }, session: null, gymSessions: [], coachPlans: [], coachPlanItems: [], exerciseLocker: [] });
});
afterEach(() => act(() => setDesignV2(false)));

describe('Ginásio v2 — começa pelo print (#120)', () => {
  it('a criar, só os prints e «Preencher à mão»; tocar abre o formulário com os prints à cabeça', () => {
    act(() => setDesignV2(true));
    render(<GymRegistration onClose={() => {}} />);
    expect(screen.getByText('Prints da sessão')).toBeInTheDocument();
    expect(screen.queryByText('Que treino foi')).toBeNull();
    expect(screen.queryByText('Exercícios')).toBeNull();
    // Sem prints, o «Analisar» da barra não grava um treino vazio.
    expect(screen.getByRole('button', { name: /Analisar treino/ })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Preencher à mão' }));
    expect(screen.queryByRole('button', { name: 'Preencher à mão' })).toBeNull();
    const t = stepTitles().join(' | ');
    expect(t.indexOf('Prints da sessão')).toBeGreaterThanOrEqual(0);
    expect(t.indexOf('Prints da sessão')).toBeLessThan(t.indexOf('Que treino foi'));
    expect(t.indexOf('Que treino foi')).toBeLessThan(t.indexOf('Exercícios'));
  });

  it('ler os prints com sucesso abre o formulário preenchido', async () => {
    act(() => setDesignV2(true));
    render(<GymRegistration onClose={() => {}} />);
    await selectPhoto();
    mocks.invoke.mockResolvedValueOnce({ data: { readable: true, preview: { session_name: 'Pernas' } }, error: null });
    fireEvent.click(screen.getByRole('button', { name: 'Ler os prints e preencher' }));
    await screen.findByText('Que treino foi');
    expect(screen.getByDisplayValue('Pernas')).toBeInTheDocument();
  });

  it('com um rascunho, abre logo o formulário (a app recarregou a meio do treino)', () => {
    window.localStorage.setItem('ironcoach:treino-rascunho:nova', JSON.stringify({ kind: 'forca', name: 'Pernas', exercises: [] }));
    act(() => setDesignV2(true));
    render(<GymRegistration onClose={() => {}} />);
    expect(screen.getByText('Que treino foi')).toBeInTheDocument();
  });

  it('no v1, a ordem de sempre: os prints são o passo 3', () => {
    render(<GymRegistration onClose={() => {}} />);
    const t = stepTitles().join(' | ');
    expect(screen.queryByRole('button', { name: 'Preencher à mão' })).toBeNull();
    expect(t.indexOf('Exercícios')).toBeLessThan(t.indexOf('Prints da sessão'));
  });
});

describe('Uma leitura que falha, em PT e com «Tentar outra vez» (#119)', () => {
  it('a rede a falhar nunca mostra «Edge Function»; «Tentar outra vez» volta a ler', async () => {
    render(<GymRegistration onClose={() => {}} />);
    await selectPhoto();
    mocks.invoke.mockResolvedValueOnce({ data: null, error: 'Failed to send a request to the Edge Function', isNetwork: true });
    fireEvent.click(screen.getByRole('button', { name: 'Ler os prints e preencher' }));
    expect(await screen.findByText(/^A ligação falhou\./)).toBeInTheDocument();
    expect(screen.queryByText(/Edge Function/)).toBeNull();

    mocks.invoke.mockResolvedValueOnce({ data: { readable: true, preview: { session_name: 'Pernas' } }, error: null });
    fireEvent.click(screen.getByRole('button', { name: 'Tentar outra vez' }));
    await waitFor(() => expect(mocks.invoke).toHaveBeenCalledTimes(2));
    expect(mocks.invoke.mock.calls[1][1].body.mode).toBe('preview');
  });

  it('o erro técnico do gateway (non-2xx) também sai em PT', async () => {
    render(<GymRegistration onClose={() => {}} />);
    await selectPhoto();
    mocks.invoke.mockResolvedValueOnce({ data: null, error: 'Edge Function returned a non-2xx status code', status: 502 });
    fireEvent.click(screen.getByRole('button', { name: 'Ler os prints e preencher' }));
    expect(await screen.findByText('Não consegui ler os prints agora.')).toBeInTheDocument();
  });
});
