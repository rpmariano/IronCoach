import React from 'react';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useAppStore } from '../../store';
import GymRegistration from './GymRegistration';
import { todayISO } from '../../lib/utils';

/* Os valores impossíveis no registo de ginásio (revisão de 2026-12-13). */
vi.setConfig({ testTimeout: 15000 });
vi.mock('../../utils/firstRecord', () => ({ firstRecordMoment: () => null }));
const mocks = vi.hoisted(() => ({ update: vi.fn(), invoke: vi.fn() }));
vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: () => ({ update: (p) => { mocks.update(p); return { eq: () => Promise.resolve({ error: null }) }; } }),
    storage: { from: () => ({ createSignedUrls: () => Promise.resolve({ data: [], error: null }) }) },
  },
  invokeEdgeFunctionWithTimeout: (...a) => mocks.invoke(...a),
}));

const ANTIGO = {
  id: 's1', date: todayISO(), name: 'Treino', kind: 'forca', categories: ['Peito'], class_types: [], avg_hr: 25, max_hr: 250,
  calories_kcal: 300, duration_seconds: 2700, exertion: null, notes: null, photo_paths: [], workout_session_sets: [],
};
const FC = () => document.getElementById('gr-fc-media-bpm');

describe('Ginásio · valores fora do possível', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mocks.update.mockReset();
    mocks.invoke.mockReset();
    useAppStore.setState({ profile: { id: 'user-1' }, gymSessions: [ANTIGO], exerciseLocker: [], planItemPrefill: null, coachPlans: [], coachPlanItems: [], loadInitialData: vi.fn(async () => {}) });
  });

  it('um treino antigo com a FC fora dos limites deixa mudar o nome', async () => {
    render(<GymRegistration onClose={vi.fn()} sessionIdToEdit="s1" />);
    fireEvent.change(await screen.findByDisplayValue('Treino'), { target: { value: 'Peito' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar/ }));
    await waitFor(() => expect(mocks.update).toHaveBeenCalledWith(expect.objectContaining({ name: 'Peito' })));
    expect(screen.queryByTestId('save-error-line')).toBeNull();
  });

  it('a FC mudada para outro valor impossível continua a travar', async () => {
    render(<GymRegistration onClose={vi.fn()} sessionIdToEdit="s1" />);
    await waitFor(() => expect(FC()).toHaveValue('25'));
    fireEvent.change(FC(), { target: { value: '26' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar/ }));
    expect(await screen.findByTestId('save-error-line')).toHaveTextContent('FC média: 26 bpm está fora do possível. Escreve um valor entre 30 e 240 bpm.');
    expect(FC()).toHaveAttribute('aria-invalid', 'true');
    expect(FC()).toHaveAccessibleDescription(/fora do possível/);
    expect(mocks.invoke).not.toHaveBeenCalled();
    // Corrigido, o aviso sai logo.
    fireEvent.change(FC(), { target: { value: '126' } });
    await waitFor(() => expect(screen.queryByTestId('save-error-line')).toBeNull());
  });

  // 11.ª crítica: 5000 repetições ficavam aceites até guardar, e a série fechava-se como feita.
  it('5000 repetições dizem-se ao sair do campo, e não se gravam', async () => {
    useAppStore.setState({ gymSessions: [{ ...ANTIGO, avg_hr: 120, max_hr: 150, workout_session_sets: [{ id: 'x1', exercise_name: 'Supino', position: 1, set_number: 1, reps: 10, weight_kg: 50, created_at: '2026-01-01T10:00:00Z' }] }] });
    render(<GymRegistration onClose={vi.fn()} sessionIdToEdit="s1" />);
    const abrir = screen.queryByRole('button', { name: /^Supino/, expanded: false });
    if (abrir) fireEvent.click(abrir);
    await waitFor(() => expect(document.querySelector('input[id^="gs-reps-"]')).not.toBeNull());
    const reps = document.querySelector('input[id^="gs-reps-"]');
    fireEvent.change(reps, { target: { value: '5000' } });
    expect(reps).not.toHaveAttribute('aria-invalid');
    fireEvent.blur(reps);
    expect(reps).toHaveAttribute('aria-invalid', 'true');
    expect(reps).toHaveAccessibleDescription(/5000 repetições está fora do possível/);
    fireEvent.click(screen.getByRole('button', { name: /Guardar/ }));
    expect(await screen.findByTestId('save-error-line')).toHaveTextContent('5000 repetições está fora do possível. Escreve um valor inteiro entre 0 e 2000 repetições.');
    expect(mocks.invoke).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it('a duração diz o valor lido; o que não se lê trava, com o erro no campo', async () => {
    render(<GymRegistration onClose={vi.fn()} sessionIdToEdit="s1" />);
    const campo = document.getElementById('gr-duracao-ex-43m');
    await waitFor(() => expect(campo).toHaveValue('45:00'));
    fireEvent.change(campo, { target: { value: '1h30' } });
    expect(screen.getByTestId('gr-duracao-lida')).toHaveTextContent('1 h 30 min');
    expect(campo).toHaveAccessibleDescription('1 h 30 min');
    fireEvent.change(campo, { target: { value: 'uma hora' } });
    expect(screen.queryByTestId('field-error')).toBeNull(); // ainda a escrever
    fireEvent.click(screen.getByRole('button', { name: /Guardar/ }));
    expect(await screen.findByTestId('field-error')).toHaveTextContent('não percebi «uma hora»');
    expect(campo).toHaveAttribute('aria-invalid', 'true');
    await waitFor(() => expect(campo).toHaveFocus());
    expect(mocks.invoke).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it('mais de 24 h: o erro fica no campo, e é ele que o campo descreve; a etiqueta é só «Duração»', async () => {
    render(<GymRegistration onClose={vi.fn()} sessionIdToEdit="s1" />);
    const campo = screen.getByLabelText('Duração');
    await waitFor(() => expect(campo).toHaveValue('45:00'));
    fireEvent.change(campo, { target: { value: '' } });
    expect(campo).toHaveAccessibleDescription('Por exemplo, 45 min ou 1h30.');
    fireEvent.change(campo, { target: { value: '30h' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar/ }));
    await waitFor(() => expect(campo).toHaveAccessibleDescription('Duração: mais de 24 horas. Confirma o valor.'));
    expect(campo).toHaveAttribute('aria-invalid', 'true');
  });

  it('a criar, escolher e tirar o esforço deixa o treino vazio: não há o que guardar', () => {
    useAppStore.setState({ gymSessions: [] });
    render(<GymRegistration onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Preencher à mão' }));
    const sete = within(screen.getByTestId('gr-effort')).getByText('7');
    const razao = screen.getByTestId('reg-blocked-reason').textContent;
    fireEvent.click(sete);
    expect(screen.queryByTestId('reg-blocked-reason')).toBeNull();
    fireEvent.click(sete);
    expect(screen.getByTestId('reg-blocked-reason')).toHaveTextContent(razao);
  });
});
