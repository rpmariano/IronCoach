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
import CoachMemoryCard from '../Perfil/CoachMemoryCard';
import { FieldInput } from './registration/Field';

/* 17.ª crítica (primeira com cobertura total): os P1 e os temas transversais.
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


describe('P1 · refeição: o kg não passa a gramas', () => {
  it('«0,2 kg» no alimento a juntar diz a conta e não junta', () => {
    monta(<MealRegistration onClose={() => {}} />);
    fireEvent.click(screen.getByTestId('meal-reg-manual'));
    escreve(screen.getByLabelText('Nome do alimento a adicionar'), 'Arroz');
    escreve(screen.getByLabelText('Gramas do alimento a adicionar (opcional)'), '0,2 kg');
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar alimento' }));
    expect(screen.getByText('0,2 kg são 200 g: escreve 200.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Gramas de Arroz')).toBeNull();
  });
  it('«1,5 kg» na linha do alimento trava o guardar', () => {
    monta(<MealRegistration onClose={() => {}} />);
    fireEvent.click(screen.getByTestId('meal-reg-manual'));
    escreve(screen.getByLabelText('Nome do alimento a adicionar'), 'Arroz');
    escreve(screen.getByLabelText('Gramas do alimento a adicionar (opcional)'), '150');
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar alimento' }));
    escreve(screen.getByLabelText('Gramas de Arroz'), '1,5 kg');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar refeição' }));
    expect(mocks.invoke).not.toHaveBeenCalled();
    expect(screen.getAllByText(/1,5 kg são 1500 g/).length).toBeGreaterThan(0);
  });
});

describe('P1 · memória da Carol: «Remover memória» com «Anular»', () => {
  const NOTAS = [
    { id: 'n1', category: 'limitacao_fisica', note: 'Joelho sensível', source: 'atleta' },
    { id: 'n2', category: 'disponibilidade', note: 'Não treino às segundas', source: 'atleta' },
  ];
  it('a nota sai já, o foco vai à seguinte, e só se apaga quando o aviso acaba', async () => {
    vi.useFakeTimers();
    const apagar = vi.fn(async () => true);
    useAppStore.setState({ coachNotes: NOTAS, deleteCoachNote: apagar, reloadCoachNotes: vi.fn() });
    monta(<CoachMemoryCard />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Eliminar memória' })[0]);
    expect(screen.queryByText('Joelho sensível')).toBeNull();
    expect(apagar).not.toHaveBeenCalled();
    // A nota está guardada: «eliminada» (revisão de 055df76e).
    expect(screen.getByText('Nota eliminada.')).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(100); });
    expect(document.activeElement.closest('[data-note-id]')).toHaveAttribute('data-note-id', 'n2');
    await act(async () => { vi.advanceTimersByTime(12000); });
    // Com a conta de quem removeu (revisão da 17.ª).
    expect(apagar).toHaveBeenCalledWith('n1', 'u1');
  });
  it('revisão da 17.ª: mudada a conta antes de o aviso acabar, nada se apaga', async () => {
    vi.useFakeTimers();
    const apagar = vi.fn(async () => true);
    useAppStore.setState({ coachNotes: NOTAS, deleteCoachNote: apagar, reloadCoachNotes: vi.fn() });
    monta(<CoachMemoryCard />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Eliminar memória' })[0]);
    act(() => { useAppStore.setState({ session: { user: { id: 'u2' } }, profile: { id: 'u2' } }); });
    await act(async () => { vi.advanceTimersByTime(12000); });
    expect(apagar).not.toHaveBeenCalled();
  });
  it('«Anular» repõe a nota sem a apagar', () => {
    vi.useFakeTimers();
    const apagar = vi.fn(async () => true);
    useAppStore.setState({ coachNotes: NOTAS, deleteCoachNote: apagar, reloadCoachNotes: vi.fn() });
    monta(<CoachMemoryCard />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Eliminar memória' })[1]);
    fireEvent.click(screen.getByRole('button', { name: 'Anular' }));
    expect(screen.getByText('Não treino às segundas')).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(12000); });
    expect(apagar).not.toHaveBeenCalled();
  });
});

describe('P2 · a hora de hoje que ainda não chegou', () => {
  it.each([
    ['refeição', () => { monta(<MealRegistration onClose={() => {}} />); fireEvent.click(screen.getByTestId('meal-reg-manual')); return screen.getByLabelText('Hora da refeição'); }],
    ['avaliação', () => { monta(<BodyRegistration onClose={() => {}} />); fireEvent.click(screen.getByTestId('body-reg-manual')); return screen.getByLabelText('Hora da avaliação'); }],
  ])('%s: 23:50 com o relógio nas 12:07 diz-se no campo', (_, abrir) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const d = new Date(); d.setHours(12, 7, 0, 0); vi.setSystemTime(d);
    const hora = abrir();
    fireEvent.change(hora, { target: { value: '23:50' } });
    fireEvent.blur(hora);
    expect(hora).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('Esta hora ainda não chegou. Escolhe uma hora até agora.')).toBeInTheDocument();
    fireEvent.change(hora, { target: { value: '11:30' } });
    fireEvent.blur(hora);
    expect(screen.queryByText('Esta hora ainda não chegou. Escolhe uma hora até agora.')).toBeNull();
  });
});

describe('P2 · o rascunho não perde o texto inválido', () => {
  it('«16 kg» na gordura % volta como se escreveu, e diz o erro', () => {
    monta(<label>Gordura corporal (%)<FieldInput number="decimal" value="" initialText="16 kg" onChange={() => {}} /></label>);
    const campo = screen.getByLabelText('Gordura corporal (%)');
    expect(campo).toHaveValue('16 kg');
    fireEvent.blur(campo);
    expect(screen.getByText('Este campo é em %: escreve só o número, sem «kg».')).toBeInTheDocument();
  });
});

describe('revisão da 17.ª: um campo sem unidade limpa-se quando o valor é reposto de fora', () => {
  it('«72,5 kg» escrito, e o valor posto a vazio por fora: o campo fica vazio', () => {
    function Caixa() {
      const [v, setV] = React.useState('');
      return (
        <>
          <label>Peso<FieldInput number="decimal" value={v} onChange={(e) => setV(e.target.value)} /></label>
          <button type="button" onClick={() => setV('')}>Começar de novo</button>
        </>
      );
    }
    monta(<Caixa />);
    const campo = screen.getByLabelText('Peso');
    fireEvent.change(campo, { target: { value: '72,5 kg' } });
    expect(campo).toHaveValue('72,5 kg');
    fireEvent.click(screen.getByRole('button', { name: 'Começar de novo' }));
    expect(campo).toHaveValue('');
  });
});

describe('17.ª crítica (P2): duas folhas abertas, cada uma com o nome dela', () => {
  it('o título de cada PremiumModal tem um id próprio', async () => {
    const { default: PremiumModal } = await import('./PremiumModal');
    render(
      <>
        <PremiumModal isOpen onClose={() => {}} title="De baixo"><p>a</p></PremiumModal>
        <PremiumModal isOpen onClose={() => {}} title="De cima" variant="dialog"><p>b</p></PremiumModal>
      </>,
    );
    expect(screen.getByRole('dialog', { name: 'De baixo' })).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'De cima' })).toBeInTheDocument();
    const ids = [...document.querySelectorAll('h2[id^="modal-title"]')].map((h) => h.id);
    expect(new Set(ids).size).toBe(2);
  });
});

describe('17.ª crítica (P2): o chip de distância escolhido vê-se', () => {
  it('v2-details.css dá estilo ao aria-pressed, com borda e peso além da cor', () => {
    const regra = css('src/styles/v2-details.css').match(/\.v2-details-chip\[aria-pressed="true"\]\s*\{([^}]*)\}/);
    expect(regra).toBeTruthy();
    expect(regra[1]).toMatch(/border:\s*2px/);
    expect(regra[1]).toMatch(/font-weight:\s*600/);
  });
});
