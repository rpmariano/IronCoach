import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';

/* #120/#119: o registo de ginásio começa pelo print, como a Nova corrida, e uma leitura que
   falha diz-se em PT, com «Tentar outra vez». Desde o lote 3 da v2 não há outro ramo. */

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

describe('Ginásio v2 — começa pelo print (#120)', () => {
  it('a criar, só os prints e «Preencher à mão»; tocar abre o formulário com os prints à cabeça', () => {
    render(<GymRegistration onClose={() => {}} />);
    expect(screen.getByText('Prints da sessão')).toBeInTheDocument();
    expect(screen.queryByText('Que treino foi')).toBeNull();
    expect(screen.queryByText('Exercícios')).toBeNull();
    // Sem prints, o «Analisar» da barra não grava um treino vazio.
    expect(screen.getByRole('button', { name: /Guardar treino/ })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Preencher à mão' }));
    expect(screen.queryByRole('button', { name: 'Preencher à mão' })).toBeNull();
    const t = stepTitles().join(' | ');
    expect(t.indexOf('Prints da sessão')).toBeGreaterThanOrEqual(0);
    expect(t.indexOf('Prints da sessão')).toBeLessThan(t.indexOf('Que treino foi'));
    expect(t.indexOf('Que treino foi')).toBeLessThan(t.indexOf('Exercícios'));
  });

  it('ler os prints com sucesso abre o formulário preenchido', async () => {
    render(<GymRegistration onClose={() => {}} />);
    await selectPhoto();
    mocks.invoke.mockResolvedValueOnce({ data: { readable: true, preview: { session_name: 'Pernas' } }, error: null });
    fireEvent.click(screen.getByRole('button', { name: 'Ler os prints e preencher' }));
    await screen.findByText('Que treino foi');
    expect(screen.getByDisplayValue('Pernas')).toBeInTheDocument();
  });

  it('com um rascunho, abre logo o formulário (a app recarregou a meio do treino)', () => {
    window.localStorage.setItem('ironcoach:treino-rascunho:nova', JSON.stringify({ kind: 'forca', name: 'Pernas', exercises: [] }));
    render(<GymRegistration onClose={() => {}} />);
    expect(screen.getByText('Que treino foi')).toBeInTheDocument();
  });

  it('a editar, sem prints nem «Preencher à mão»: os passos começam em «Que treino foi»', () => {
    useAppStore.setState({ gymSessions: [{ id: 'sess-1', date: '2026-12-01', kind: 'forca', name: 'Pernas', categories: [], workout_session_sets: [] }] });
    render(<GymRegistration onClose={() => {}} sessionIdToEdit="sess-1" />);
    expect(screen.queryByRole('button', { name: 'Preencher à mão' })).toBeNull();
    expect(screen.queryByText('Prints da sessão')).toBeNull();
    const t = stepTitles().join(' | ');
    expect(t.indexOf('Que treino foi')).toBeLessThan(t.indexOf('Exercícios'));
    expect(t.indexOf('Exercícios')).toBeLessThan(t.indexOf('Como correu'));
  });

  it('o tipo de sessão e o esforço dizem o que está escolhido (aria-pressed)', () => {
    render(<GymRegistration onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Preencher à mão' }));
    const tipo = screen.getByRole('group', { name: 'Tipo de sessão' });
    expect(within(tipo).getByRole('button', { name: /Força/ })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(within(tipo).getByRole('button', { name: /Aula/ }));
    expect(within(tipo).getByRole('button', { name: /Aula/ })).toHaveAttribute('aria-pressed', 'true');
    expect(within(tipo).getByRole('button', { name: /Força/ })).toHaveAttribute('aria-pressed', 'false');

    const esforco = screen.getByRole('group', { name: 'Esforço (1 a 10)' });
    expect(screen.queryByText(/Observações \(opcional\)/)).toBeNull(); // a secção já o diz (16.ª crítica, P3)
    expect(within(esforco).getAllByRole('button')).toHaveLength(10);
    fireEvent.click(within(esforco).getByRole('button', { name: '8' }));
    expect(within(esforco).getByRole('button', { name: '8' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText(/Escolheste 8/)).toBeInTheDocument();
  });

  it('sem travessões no texto do ecrã', () => {
    render(<GymRegistration onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Preencher à mão' }));
    expect(document.body.textContent).not.toMatch(/[—–]/);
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
