import React from 'react';
import { render, screen, fireEvent, cleanup, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useAppStore } from '../../store';
import { setDesignV2 } from '../../utils/designV2';
import { ToastProvider } from './ToastProvider';
import RunAgenda from '../Run/RunAgenda';
import RunRegistration from '../Run/RunRegistration';
import BodyRegistration from '../Body/BodyRegistration';
import GymRegistration from '../Gym/GymRegistration';
import MealRegistration from '../Nutrition/MealRegistration';

/* 11.ª crítica, P1 e P2: uma só regra de validação nos quatro registos e na prova. O erro vê-se ao
   sair do campo e ao guardar, no campo e na barra; o ✓ da secção só com valores válidos; o botão
   diz sempre «Guardar», com a análise por cima. */
vi.mock('../../utils/firstRecord', () => ({ firstRecordMoment: () => null }));
const mocks = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('../../lib/supabase', () => {
  const q = { delete: () => q, update: () => q, insert: () => q, eq: () => q, in: () => q, gte: () => q, lte: () => q, select: () => q, order: () => q, limit: () => q, single: async () => ({ data: null, error: null }), maybeSingle: async () => ({ data: null, error: null }), then: (r, j) => Promise.resolve({ data: [], error: null }).then(r, j) };
  return {
    supabase: { auth: { getSession: vi.fn(async () => ({ data: { session: null } })) }, from: () => q, rpc: async () => ({ data: [], error: null }) },
    invokeEdgeFunctionWithTimeout: (...a) => mocks.invoke(...a),
  };
});

const scroll = vi.fn();
let original;
beforeEach(() => {
  window.localStorage.clear();
  mocks.invoke.mockReset().mockResolvedValue({ data: null, error: 'Falhou.' });
  scroll.mockReset();
  original = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = scroll;
  useAppStore.setState({
    runs: [], gymSessions: [], meals: [], bodyAssessments: [], raceEvents: [], coachPlans: [], coachPlanItems: [], shoes: [],
    profile: { id: 'u1' }, session: { user: { id: 'u1' } }, editingRaceId: null, runRacePrefill: null, planItemPrefill: null,
  });
  act(() => setDesignV2(true));
});
afterEach(() => { cleanup(); Element.prototype.scrollIntoView = original; act(() => setDesignV2(false)); });

const monta = (ui) => render(<ToastProvider>{ui}</ToastProvider>);
const escreve = (el, value) => fireEvent.change(el, { target: { value } });
/* «10-5» num type="number": o browser entrega '' e marca badInput. */
const ilegivel = (el) => {
  Object.defineProperty(el, 'validity', { configurable: true, value: { badInput: true, valid: false } });
  fireEvent.input(el);
  fireEvent.blur(el);
};

const arroz = () => {
  escreve(screen.getByLabelText('Nome do alimento a adicionar'), 'Arroz');
  escreve(screen.getByLabelText('Gramas do alimento a adicionar (opcional)'), '150');
  fireEvent.click(screen.getByRole('button', { name: 'Adicionar alimento' }));
};

describe('1. «Marcar prova»: o erro não fica atrás da barra', () => {
  it('ao guardar, o campo vem para o centro do ecrã e o primeiro erro repete-se na barra', async () => {
    monta(<RunAgenda onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /Guardar prova|Marcar prova/ }));
    // O primeiro na ordem do ecrã.
    const primeiro = document.querySelector('[aria-invalid="true"]');
    await waitFor(() => expect(primeiro).toHaveFocus());
    expect(scroll).toHaveBeenCalledWith(expect.objectContaining({ block: 'center' }));
    expect(scroll.mock.instances).toContain(primeiro);
    const erro = document.getElementById(primeiro.getAttribute('aria-describedby').split(' ')[0]).textContent;
    expect(erro).toBeTruthy();
    expect(screen.getByTestId('save-error-line')).toHaveTextContent(erro);
  });

  it('um valor impossível diz-se ao sair do campo; um campo vazio não acusa nada ao passar', () => {
    monta(<RunAgenda onClose={() => {}} />);
    const km = document.getElementById('ra-distancia');
    escreve(km, '10-5');
    expect(km).not.toHaveAttribute('aria-invalid');
    fireEvent.blur(km);
    expect(km).toHaveAttribute('aria-invalid', 'true');
    const nome = document.getElementById('ra-nome-da-prova');
    fireEvent.blur(nome);
    expect(nome).not.toHaveAttribute('aria-invalid');
  });
});

describe('2. Uma só regra de validação', () => {
  it('corrida: «10-5» não passa por vazio, diz-se no campo e na barra, e não grava', async () => {
    monta(<RunRegistration onClose={() => {}} />);
    fireEvent.click(screen.getByTestId('v2-reg-manual'));
    escreve(document.getElementById('rr-duracao'), '45:00');
    const km = screen.getByLabelText('Distância (km)');
    escreve(km, '8');
    ilegivel(km);
    expect(km).toHaveAttribute('aria-invalid', 'true');
    expect(km).toHaveAccessibleDescription('Escreve só o número, por exemplo 10,5.');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar corrida' }));
    expect(await screen.findByTestId('save-error-line')).toHaveTextContent('Distância (km): escreve só o número, por exemplo 10,5.');
    await waitFor(() => expect(km).toHaveFocus());
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it('corrida: só «10-5» escrito, a barra não diz que falta a distância', () => {
    monta(<RunRegistration onClose={() => {}} />);
    fireEvent.click(screen.getByTestId('v2-reg-manual'));
    escreve(document.getElementById('rr-duracao'), '45:00');
    expect(screen.getByTestId('reg-blocked-reason')).toHaveTextContent('Falta a distância.');
    const km = screen.getByLabelText('Distância (km)');
    ilegivel(km);
    expect(screen.getByTestId('reg-blocked-reason')).toHaveTextContent('Distância (km): escreve só o número, por exemplo 10,5.');
    Object.defineProperty(km, 'validity', { configurable: true, value: { badInput: false, valid: true } });
    fireEvent.input(km);
    expect(screen.getByTestId('reg-blocked-reason')).toHaveTextContent('Falta a distância.');
  });

  it('corpo: 900 kg não deixa o passo com ✓, nem antes nem depois do erro', async () => {
    monta(<BodyRegistration onClose={() => {}} />);
    fireEvent.click(screen.getByTestId('body-reg-manual'));
    const peso = screen.getByLabelText(/^Peso \(kg\)/);
    const feitos = () => screen.queryAllByRole('img', { name: /preenchido$/ }).length;
    escreve(peso, '72');
    const comPeso = feitos();
    escreve(peso, '900');
    expect(feitos()).toBe(comPeso - 1);
    fireEvent.blur(peso);
    expect(peso).toHaveAttribute('aria-invalid', 'true');
    expect(feitos()).toBe(comPeso - 1);
  });

  it('refeição: gramas impossíveis dizem-se ao sair do campo e tiram o ✓', () => {
    monta(<MealRegistration onClose={() => {}} />);
    fireEvent.click(screen.getByTestId('meal-reg-manual'));
    arroz();
    const g = screen.getByLabelText('Gramas de Arroz');
    const antes = screen.queryAllByRole('img', { name: /preenchido$/ }).length;
    escreve(g, '99999');
    expect(screen.queryAllByRole('img', { name: /preenchido$/ })).toHaveLength(antes - 1);
    expect(g).not.toHaveAttribute('aria-invalid');
    fireEvent.blur(g);
    expect(g).toHaveAttribute('aria-invalid', 'true');
  });
});

describe('3 e 4. Uma marca de obrigatório, um verbo', () => {
  const registos = [
    ['corrida', RunRegistration, 'v2-reg-manual', 'Guardar corrida', () => {
      escreve(screen.getByLabelText('Distância (km)'), '8');
      escreve(document.getElementById('rr-duracao'), '45:00');
    }],
    ['ginásio', GymRegistration, 'gym-reg-manual', 'Guardar treino', () => escreve(screen.getByLabelText('Duração'), '50:00')],
    ['refeição', MealRegistration, 'meal-reg-manual', 'Guardar refeição', arroz],
    ['corpo', BodyRegistration, 'body-reg-manual', 'Guardar avaliação', () => escreve(screen.getByLabelText(/^Peso \(kg\)/), '72')],
  ];
  it.each(registos)('%s: o botão é «Guardar …», com a análise dita por cima, e não há «*» nem «(obrigatória)»', (_n, Ecra, aMao, rotulo, preenche) => {
    const { container } = monta(<Ecra onClose={() => {}} />);
    fireEvent.click(screen.getByTestId(aMao));
    preenche();
    expect(screen.getByRole('button', { name: rotulo })).toBeEnabled();
    expect(screen.getByTestId('reg-analysis-note')).toHaveTextContent('A análise vem logo a seguir.');
    expect(screen.queryByRole('button', { name: /^Analisar/ })).toBeNull();
    expect(container.textContent).not.toMatch(/\(obrigatóri[oa]\)|\*/);
  });

  it('prova: sem «*»; a hora de partida diz «(opcional)»', () => {
    const { container } = monta(<RunAgenda onClose={() => {}} />);
    expect(container.textContent).not.toMatch(/\(obrigatóri[oa]\)|\*/);
    expect(screen.getByLabelText('Hora de partida (opcional)')).toBeInTheDocument();
  });

  it('corrida: depois de uma falha há um só botão para repetir, e nenhum «Guardar corrida»', async () => {
    monta(<RunRegistration onClose={() => {}} />);
    fireEvent.click(screen.getByTestId('v2-reg-manual'));
    escreve(screen.getByLabelText('Distância (km)'), '8');
    escreve(document.getElementById('rr-duracao'), '45:00');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar corrida' }));
    const seguir = await screen.findByRole('button', { name: /Prosseguir sem estas métricas/i }, { timeout: 1500 }).catch(() => null);
    if (seguir) fireEvent.click(seguir);
    expect(await screen.findAllByRole('button', { name: 'Tentar de novo' })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Guardar corrida' })).toBeNull();
  });
});
