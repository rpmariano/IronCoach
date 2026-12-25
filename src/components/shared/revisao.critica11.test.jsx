import React, { useState } from 'react';
import { readFileSync } from 'node:fs';
import { render, screen, fireEvent, cleanup, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useAppStore } from '../../store';
import { setDesignV2 } from '../../utils/designV2';
import { addDaysISO, todayISO } from '../../lib/utils';
import { ToastProvider } from './ToastProvider';
import ActionBar from './ActionBar';
import { FieldInput } from './registration/Field';
import RunAgenda from '../Run/RunAgenda';
import RunRegistration from '../Run/RunRegistration';

/* Os avisos da revisão do lote da 11.ª crítica. */
const db = vi.hoisted(() => ({ inserts: [], updates: [], insertResults: [], run: null }));
vi.mock('../../lib/supabase', () => {
  const q = { eq: () => q, in: () => q, gte: () => q, lte: () => q, select: () => q, order: () => q, limit: () => q, single: async () => ({ data: null, error: null }), maybeSingle: async () => ({ data: null, error: null }), then: (r, j) => Promise.resolve({ data: [], error: null }).then(r, j) };
  return {
    supabase: {
      auth: { getSession: async () => ({ data: { session: null } }) },
      rpc: async () => ({ data: [], error: null }),
      from: () => ({
        ...q,
        insert: (row) => { db.inserts.push(row); const r = db.insertResults.shift(); return { select: () => ({ single: async () => (r ? r : { data: row, error: null }) }) }; },
        update: (row) => ({ eq: (_c, id) => { db.updates.push({ id, row }); return { select: () => ({ single: async () => ({ data: { id, status: 'agendada', ...row }, error: null }) }) }; } }),
      }),
    },
    invokeEdgeFunctionWithTimeout: async () => ({ data: null, error: null }),
    logAppEvent: () => {},
  };
});

const original = Element.prototype.scrollIntoView;
beforeEach(() => {
  localStorage.clear();
  db.inserts = []; db.updates = []; db.insertResults = [];
  Element.prototype.scrollIntoView = () => {};
  useAppStore.setState({
    runs: [], gymSessions: [], meals: [], bodyAssessments: [], raceEvents: [], coachPlans: [], coachPlanItems: [], shoes: [],
    profile: { id: 'u1' }, session: { user: { id: 'u1' } }, editingRaceId: null, runRacePrefill: null, planItemPrefill: null, openCreationMode: 'race', registerDay: null, navGuard: null,
  });
  act(() => setDesignV2(true));
});
afterEach(() => { cleanup(); Element.prototype.scrollIntoView = original; act(() => setDesignV2(false)); });

const escreve = (id, value) => fireEvent.change(document.getElementById(id), { target: { value } });
const marcar = (extra = {}) => {
  render(<ToastProvider><RunAgenda onClose={() => {}} /></ToastProvider>);
  escreve('ra-nome-da-prova', 'Prova Teste');
  escreve('ra-data', extra.date || addDaysISO(todayISO(), 30));
  escreve('ra-local', 'Porto');
  // A distância começa vazia (20.ª crítica, P2).
  escreve('ra-distancia', '10');
  escreve('ra-nivel-para-esta-prova', 'medio');
  escreve('ra-objetivo-tempo-total', extra.goal || '1:00:00');
};
const guardar = () => fireEvent.click(screen.getByRole('button', { name: /Guardar prova|Marcar prova|Tentar de novo/ }));

describe('«Marcar prova»', () => {
  it('numa data passada, diz onde se regista e leva lá com a data', async () => {
    const ontem = addDaysISO(todayISO(), -1);
    marcar({ date: ontem });
    guardar();
    expect(await screen.findByTestId('ra-erro-date')).toHaveTextContent('regista-a em «Registar corrida».');
    fireEvent.click(screen.getByTestId('ra-registar-corrida'));
    expect(useAppStore.getState()).toMatchObject({ openCreationMode: 'run', registerDay: ontem });
    expect(db.inserts).toEqual([]);
  });

  it('«Tentar de novo» vai com o mesmo id, e a prova que já tinha chegado não se repete', async () => {
    marcar();
    db.insertResults = [{ data: null, error: new Error('Failed to fetch') }, { data: null, error: { code: '23505', message: 'duplicate key value' } }];
    guardar();
    await screen.findByRole('button', { name: /Tentar de novo/ });
    escreve('ra-local', 'Gaia');
    guardar();
    await screen.findByTestId('record-confirmation-close');
    expect(db.inserts).toHaveLength(2);
    expect(db.inserts[0].id).toMatch(/^[0-9a-f-]{36}$/);
    expect(db.inserts[1].id).toBe(db.inserts[0].id);
    // O que mudou entre as duas tentativas fica gravado.
    expect(db.updates).toEqual([{ id: db.inserts[0].id, row: expect.objectContaining({ location: 'Gaia' }) }]);
    expect(useAppStore.getState().raceEvents.map((r) => r.id)).toEqual([db.inserts[0].id]);
  });

  it('150 horas e «1.200» de desnível gravam-se como se escreveram', async () => {
    marcar();
    escreve('ra-tipo', 'trail');
    escreve('ra-distancia', '330');
    escreve('ra-d-desnivel-m', '1.200');
    escreve('ra-nivel-para-esta-prova', 'medio');
    escreve('ra-objetivo-tempo-total', '150:00:00');
    guardar();
    await waitFor(() => expect(db.inserts).toHaveLength(1));
    expect(db.inserts[0]).toMatchObject({ elevation_gain_m: 1200, target_time_seconds: 540000 });
  });
});

describe('o campo de número em texto', () => {
  const Campo = ({ number, onValue }) => {
    const [v, setV] = useState('');
    return <><FieldInput id="c" number={number} value={v} onChange={(e) => { setV(e.target.value); onValue(e.target.value); }} /><button type="button" onClick={() => setV('8.5')}>por fora</button></>;
  };
  it('a vírgula fica à vista e o valor segue com ponto; o que não se lê diz-se', () => {
    const onValue = vi.fn();
    render(<Campo number="decimal" onValue={onValue} />);
    const el = document.getElementById('c');
    expect(el).toHaveAttribute('type', 'text');
    expect(el).toHaveAttribute('inputmode', 'decimal');
    fireEvent.change(el, { target: { value: '10,5' } });
    expect(onValue).toHaveBeenLastCalledWith('10.5');
    expect(el).toHaveValue('10,5');
    fireEvent.change(el, { target: { value: '10-5' } });
    fireEvent.blur(el);
    expect(onValue).toHaveBeenLastCalledWith('');
    expect(el).toHaveValue('10-5');
    expect(el).toHaveAccessibleDescription('Escreve só o número, por exemplo 10,5.');
    fireEvent.click(screen.getByText('por fora'));
    expect(el).toHaveValue('8,5');
  });
  it('a distância e o desnível da corrida são texto', () => {
    render(<ToastProvider><RunRegistration onClose={() => {}} /></ToastProvider>);
    fireEvent.click(screen.getByTestId('v2-reg-manual'));
    expect(document.getElementById('rr-distancia')).toHaveAttribute('data-number', 'decimal');
    expect(document.getElementById('rr-desnivel-subida-m')).toHaveAttribute('data-number', 'metros');
    expect(document.getElementById('rr-vo2-max')).toHaveAttribute('data-number', 'decimal');
  });
});

it('a posição no escalão, no género e os participantes já gravados não travam', () => {
  const race = { id: 'race-1', name: 'Dez', date: todayISO(), status: 'concluida', race_type: 'estrada', distance_km: 10 };
  const run = { id: 'r1', race_id: 'race-1', date: todayISO(), kind: 'competicao', race_type: 'estrada', distance_km: 10, duration_seconds: 3000, details: { age_group_position: 300000, gender_position: 300001, participants: 300002 } };
  useAppStore.setState({ runs: [run], raceEvents: [race], openCreationMode: 'run' });
  render(<ToastProvider><RunRegistration onClose={() => {}} runIdToEdit="r1" /></ToastProvider>);
  for (const [id, v] of [['rr-pos-escalao', 300000], ['rr-pos-genero', 300001], ['rr-participantes', 300002]]) {
    expect(document.getElementById(id)).toHaveValue(String(v));
    expect(document.getElementById(id)).not.toHaveAttribute('data-problem');
  }
  escreve('rr-pos-escalao', '400000');
  expect(document.getElementById('rr-pos-escalao')).toHaveAttribute('data-problem');
});

it('a barra diz a altura que tem, e os avisos ficam por cima dela', () => {
  const h = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(160);
  const { unmount } = render(<ActionBar>x</ActionBar>);
  expect(document.documentElement.style.getPropertyValue('--action-bar-h')).toBe('160px');
  unmount();
  expect(document.documentElement.style.getPropertyValue('--action-bar-h')).toBe('');
  h.mockRestore();
  expect(readFileSync('src/components/shared/Toast.css', 'utf8')).toMatch(/max\(112px, var\(--action-bar-h, 0px\) \+ \d+px\)/);
});
