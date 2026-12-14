import React from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen, fireEvent, cleanup, act, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useAppStore } from '../../store';
import { setDesignV2 } from '../../utils/designV2';
import { ToastProvider, useToast } from './ToastProvider';
import UnsavedChangesModal from './UnsavedChangesModal';
import Layout from '../Layout/Layout';
import Perfil from '../Perfil/Perfil';
import RunAgenda from '../Run/RunAgenda';
import RunRegistration from '../Run/RunRegistration';
import BodyRegistration from '../Body/BodyRegistration';
import GymRegistration from '../Gym/GymRegistration';
import MealRegistration from '../Nutrition/MealRegistration';

/* 11.ª crítica, segunda parte: o cabeçalho que não mudava de ecrã, os limites e as datas em todos os
   formulários, e uma só forma de dizer que a gravação falhou. */
vi.mock('./ReportIssueButton', () => ({ default: () => null }));
vi.mock('./BugNotificationsHandler', () => ({ default: () => null }));
vi.mock('../../utils/firstRecord', () => ({ firstRecordMoment: () => null }));
const mocks = vi.hoisted(() => ({ invoke: vi.fn(), write: vi.fn() }));
vi.mock('../../lib/supabase', () => {
  const falha = { data: null, error: { message: 'Failed to fetch' } };
  const q = (escrita = false) => {
    const o = {};
    for (const m of ['select', 'eq', 'order', 'limit', 'gte', 'lte', 'in', 'is', 'not', 'neq']) o[m] = () => o;
    for (const m of ['single', 'maybeSingle']) o[m] = async () => (escrita ? falha : { data: null, error: null });
    for (const m of ['update', 'insert', 'upsert', 'delete']) o[m] = (...a) => { mocks.write(m, ...a); return q(true); };
    o.then = (r, j) => Promise.resolve(escrita ? falha : { data: [], error: null }).then(r, j);
    return o;
  };
  return {
    supabase: { from: () => q(), rpc: async () => ({ data: [], error: null }), auth: { getSession: async () => ({ data: { session: null } }) }, storage: { from: () => ({ list: async () => ({ data: [] }) }) } },
    invokeEdgeFunctionWithTimeout: (...a) => mocks.invoke(...a),
  };
});

beforeEach(() => {
  window.localStorage.clear();
  mocks.invoke.mockReset().mockResolvedValue({ data: null, error: 'Falhou.' });
  mocks.write.mockReset();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  useAppStore.setState({
    profile: { id: 'u1', display_name: 'Atleta', gender: 'M', height_cm: 180, weight_kg: 81 }, session: { user: { id: 'u1', email: 'a@b.pt' } },
    runs: [], meals: [], gymSessions: [], bodyAssessments: [], raceEvents: [], coachPlans: [], coachPlanItems: [], shoes: [], coachNotes: [], pantryFoods: [],
    activeTab: 'home', openCreationMode: null, navGuard: null, editingRaceId: null, editingRunId: null, planItemPrefill: null, runRacePrefill: null,
  });
  act(() => setDesignV2(true));
});
afterEach(() => { cleanup(); act(() => setDesignV2(false)); vi.restoreAllMocks(); vi.useRealTimers(); });

const monta = (ui) => render(<ToastProvider>{ui}</ToastProvider>);
const el = (id) => document.getElementById(id);
const escreve = (e, value) => fireEvent.change(e, { target: { value } });
const css = (p) => readFileSync(resolve(process.cwd(), p), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

describe('P1-1 · o cabeçalho e a barra fecham o ecrã por cima', () => {
  it.each([['Calendário', 'calendario'], ['Perfil', 'perfil']])('«%s» do cabeçalho, com «O plano» aberto', (nome, tab) => {
    useAppStore.setState({ openCreationMode: 'plano' });
    render(<Layout><div /></Layout>);
    fireEvent.click([...document.querySelectorAll('header button')].find((b) => (b.getAttribute('aria-label') || b.textContent).startsWith(nome)));
    expect(useAppStore.getState().activeTab).toBe(tab);
    expect(useAppStore.getState().openCreationMode).toBeNull();
  });

  it('com alterações por guardar, pergunta primeiro e nada se fecha', () => {
    useAppStore.setState({ openCreationMode: 'race', navGuard: () => false });
    render(<Layout><div /></Layout>);
    fireEvent.click([...document.querySelectorAll('header button')].find((b) => (b.getAttribute('aria-label') || b.textContent).startsWith('Perfil')));
    expect(useAppStore.getState().activeTab).toBe('home');
    expect(useAppStore.getState().openCreationMode).toBe('race');
  });
});

describe('P1-2, 3 e 5 · Perfil', () => {
  const tenta = (id, valor) => {
    monta(<Perfil />);
    fireEvent.click(screen.getByRole('tab', { name: /Metas/ }));
    escreve(el(id), valor);
    expect(el(id)).not.toHaveAttribute('aria-invalid'); // a escrever não acusa
    fireEvent.blur(el(id));
    expect(el(id)).toHaveAttribute('aria-invalid', 'true');
    fireEvent.click(el('perfil-guardar'));
    expect(mocks.write).not.toHaveBeenCalled();
    expect(screen.getByTestId('save-error-line')).toBeInTheDocument();
    expect(el(id).value).toBe(valor); // o que se escreveu fica
  };
  it.each([
    ['perfil-goal-weight_kg', '9999'], ['perfil-goal-body_fat_pct', '150'], ['perfil-goal-muscle_mass_kg', '-20'], ['perfil-goals-target-date', '2020-01-01'],
    ['perfil-calorias', '-500'], ['perfil-proteina', '99999'],
  ])('%s = %s não se guarda', (id, valor) => tenta(id, valor));

  it.each([['perfil-nascimento', '1800-01-01'], ['perfil-nome', '   ']])('%s = «%s» não se guarda', (id, valor) => {
    monta(<Perfil />);
    escreve(el(id), valor);
    fireEvent.click(el('perfil-guardar'));
    expect(el(id)).toHaveAttribute('aria-invalid', 'true');
    expect(mocks.write).not.toHaveBeenCalled();
  });
});

describe('P1-4 · corrida', () => {
  const abre = () => {
    monta(<RunRegistration onClose={() => {}} />);
    fireEvent.click(screen.getByTestId('v2-reg-manual'));
    escreve(screen.getByLabelText('Distância (km)'), '8');
    escreve(el('rr-duracao'), '45:00');
  };
  it.each([
    ['rr-fc-media-bpm', '999'], ['rr-cadencia-media-spm', '-5'], ['rr-calorias-kcal', '9999999'], ['rr-desnivel-subida-m', '-100'],
    ['rr-vo2-max', '500'], ['rr-pace-max-min-km', 'banana'],
  ])('%s = %s trava, no campo e na barra', async (id, valor) => {
    abre();
    escreve(el(id), valor);
    fireEvent.click(screen.getByRole('button', { name: 'Guardar corrida' }));
    expect(el(id)).toHaveAttribute('aria-invalid', 'true');
    expect(await screen.findByTestId('save-error-line')).toHaveTextContent(/:/);
    expect(el(id).closest('details:not([open])')).toBeNull();
    expect(mocks.invoke).not.toHaveBeenCalled();
  });

  it('a FC máxima abaixo da média trava; um par antigo em que ninguém mexeu não', () => {
    abre();
    escreve(el('rr-fc-media-bpm'), '160');
    escreve(el('rr-fc-maxima-bpm'), '150');
    fireEvent.blur(el('rr-fc-maxima-bpm'));
    expect(el('rr-fc-maxima-bpm')).toHaveAttribute('aria-invalid', 'true');
    cleanup();
    useAppStore.setState({ runs: [{ id: 'a', date: '2026-01-02', name: 'Antiga', distance_km: 8, duration_seconds: 2700, details: { avg_heart_rate_bpm: 160, max_heart_rate_bpm: 150, calories_kcal: 99999 } }] });
    monta(<RunRegistration onClose={() => {}} runIdToEdit="a" />);
    expect(document.querySelector('[data-problem]')).toBeNull();
  });

  it('com um tempo impossível não há ritmo médio', () => {
    abre();
    expect(document.body).toHaveTextContent(/5:38/);
    escreve(el('rr-duracao'), '25:99'); // ainda sem sair do campo
    expect(document.body).not.toHaveTextContent(/Ritmo médio/);
  });
});

describe('P1-5 · datas dos registos e da prova', () => {
  it.each([
    ['corrida', RunRegistration, 'v2-reg-manual', 'rr-data-da-corrida'], ['ginásio', GymRegistration, 'gym-reg-manual', 'gr-data-do-treino'],
    ['refeição', MealRegistration, 'meal-reg-manual', 'mr-data-da-refeicao'], ['avaliação', BodyRegistration, 'body-reg-manual', 'br-data-da-avaliacao'],
  ])('%s: 1900 e o futuro dizem-se no campo', (_, Ecra, abrir, id) => {
    monta(<Ecra onClose={() => {}} />);
    const b = screen.queryByTestId(abrir);
    if (b) fireEvent.click(b);
    for (const valor of ['1900-01-01', '2999-01-01']) {
      escreve(el(id), valor);
      expect(el(id).dataset.problem).toMatch(/demasiado antiga|ainda não chegou/);
    }
  });

  it('«Marcar prova» não aceita 2020', () => {
    monta(<RunAgenda onClose={() => {}} />);
    escreve(el('ra-data'), '2020-05-01');
    fireEvent.blur(el('ra-data'));
    expect(el('ra-data')).toHaveAttribute('aria-invalid', 'true');
  });
});

it('P2-9 · ginásio: a FC máxima abaixo da média diz-se no campo', () => {
  monta(<GymRegistration onClose={() => {}} />);
  const b = screen.queryByTestId('gym-reg-manual');
  if (b) fireEvent.click(b);
  const max = screen.getByLabelText(/FC máx/);
  escreve(screen.getByLabelText(/FC média/), '160');
  escreve(max, '150');
  fireEvent.blur(max);
  expect(max).toHaveAttribute('aria-invalid', 'true');
});

it('P2-10 · avaliação: todos os erros de uma vez, com foco no primeiro', async () => {
  monta(<BodyRegistration onClose={() => {}} />);
  fireEvent.click(screen.getByTestId('body-reg-manual'));
  const peso = screen.getByLabelText(/^Peso \(kg\)/);
  fireEvent.click(screen.getByRole('button', { name: 'Juntar outras medidas' }));
  const gordura = screen.getByLabelText(/^Água corporal/);
  escreve(peso, '900');
  escreve(gordura, '150');
  fireEvent.click(screen.getByRole('button', { name: 'Guardar avaliação' }));
  expect(peso).toHaveAttribute('aria-invalid', 'true');
  expect(gordura).toHaveAttribute('aria-invalid', 'true');
  await waitFor(() => expect(peso).toHaveFocus());
});

describe('P2-11 · a gravação que falhou diz-se na barra', () => {
  it('Perfil e prova: a causa na barra, e o botão diz «Tentar de novo»', async () => {
    monta(<Perfil />);
    escreve(el('perfil-altura'), '181');
    fireEvent.click(el('perfil-guardar'));
    expect(await screen.findByTestId('save-error-line')).toHaveTextContent(/^Estás sem rede/);
    expect(el('perfil-guardar')).toHaveTextContent('Tentar de novo');
    expect(screen.queryByText(/Erro ao guardar/)).toBeNull();
  });

  it('refeição: a falha fica na barra, com o botão «Tentar de novo»', async () => {
    mocks.invoke.mockResolvedValue({ data: null, error: 'Edge Function returned a non-2xx status code', serverText: null });
    monta(<MealRegistration onClose={() => {}} />);
    fireEvent.click(screen.getByTestId('meal-reg-manual'));
    escreve(screen.getByLabelText('Nome do alimento a adicionar'), 'Arroz');
    escreve(screen.getByLabelText('Gramas do alimento a adicionar (opcional)'), '150');
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar alimento' }));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar refeição' }));
    const aviso = await screen.findByTestId('save-error-line');
    expect(aviso).toHaveTextContent(/^Não consegui guardar agora\. Tenta de novo\. Não fica repetido\.$/);
    expect(screen.queryByText(/ficou guardado/)).toBeNull();
    expect(screen.getByTestId('action-bar')).toContainElement(aviso);
    expect(screen.getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
  });
});

describe('P2-8 e P3 · avisos e foco', () => {
  const Botao = () => { const { showToast } = useToast(); return <button type="button" onClick={() => showToast('Anulado.')}>dizer</button>; };
  it('um aviso que nasce por baixo do ponteiro também acaba', () => {
    vi.useFakeTimers();
    monta(<Botao />);
    fireEvent.click(screen.getByText('dizer'));
    fireEvent.mouseEnter(screen.getByTestId('toast')); // o rato já lá estava
    act(() => { vi.advanceTimersByTime(10000); });
    expect(screen.queryByTestId('toast')).toBeNull();
  });
  it('todos os avisos ficam em baixo', () => {
    expect(css('src/components/shared/Toast.css')).toMatch(/\.toast-container \{[^}]*top: auto;[^}]*bottom: calc\(var\(--nav-h/);
  });
  it('depois de «Sair sem guardar» o foco vai para o título do ecrã', async () => {
    const Ecra = () => {
      const [aberto, setAberto] = React.useState(true);
      return <main><h1>Corrida</h1><UnsavedChangesModal isOpen={aberto} onDiscardAndLeave={() => setAberto(false)} onCancel={() => {}} onSaveAndLeave={() => {}} /></main>;
    };
    render(<Ecra />);
    const b = screen.getByRole('button', { name: 'Sair sem guardar' });
    b.focus();
    fireEvent.click(b);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Corrida' })).toHaveFocus());
  });
});

describe('P2-6, P2-7 e P3 · o aspeto', () => {
  it('o número do dia escolhido usa a tinta, também no dia de prova e em hoje', () => {
    const c = css('src/styles/v2-calendar.css');
    const i = c.indexOf('.v2-cal-day.is-selected .v2-cal-n {');
    expect(i).toBeGreaterThan(c.lastIndexOf('.v2-cal-day.is-race .v2-cal-n'));
    expect(c.slice(i, i + 80)).toContain('color: var(--v2-ink)');
  });
  it('«Marcar prova» tem o título dos registos', () => {
    monta(<RunAgenda onClose={() => {}} />);
    expect(screen.getByRole('heading', { name: 'Marcar prova' })).toHaveClass('v2-regsh-title');
  });
  it('a etiqueta «Em curso» não brilha, e «Registar» tem a largura dos outros botões', () => {
    expect(css('src/components/Run/RaceHubView.css').match(/\.rh-pill-active \{[^}]*\}/)[0]).not.toMatch(/box-shadow|gradient/);
    expect(css('src/styles/v2-components.css').match(/\.v2-btn\.v2-rl-act \{[^}]*\}/)[0]).not.toMatch(/padding/);
  });
});
