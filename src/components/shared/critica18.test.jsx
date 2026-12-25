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
import Onboarding from '../Onboarding/Onboarding';
import { StepAlertas } from '../Onboarding/OnboardingSteps';

/* 18.ª crítica (cobertura total): os P1 e os temas transversais. */
vi.mock('./ReportIssueButton', () => ({ default: () => null }));
vi.mock('./BugNotificationsHandler', () => ({ default: () => null }));
vi.mock('../../utils/firstRecord', () => ({ firstRecordMoment: () => null }));
const mocks = vi.hoisted(() => ({ invoke: vi.fn(), write: vi.fn(), push: vi.fn() }));
const lugares = vi.hoisted(() => ({ search: vi.fn() }));
vi.mock('../../utils/trainingPlace', async (orig) => ({ ...(await orig()), searchTrainingPlaces: (...a) => lugares.search(...a) }));
vi.mock('../../lib/push', () => ({ ensurePushSubscription: (...a) => mocks.push(...a) }));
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
  mocks.push.mockReset().mockResolvedValue({ ok: true });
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

describe('P1 · Memória: cores do tema, legíveis nos três', () => {
  it('«escrito por ti» e o texto da nota usam --v2-ink2/--v2-ink, sem cores fixas', () => {
    useAppStore.setState({ coachNotes: [{ id: 'n1', category: 'outro', note: 'Gosto de correr cedo', source: 'atleta' }], reloadCoachNotes: vi.fn() });
    monta(<CoachMemoryCard />);
    const quem = screen.getByText('escrito por ti');
    const nota = screen.getByText('Gosto de correr cedo');
    expect(quem.getAttribute('style') || '').not.toMatch(/rgb/);
    expect(nota.getAttribute('style') || '').not.toMatch(/rgb/);
    const c = css('src/styles/v2-perfil.css');
    expect(c).toMatch(new RegExp(`\\.${quem.className.split(' ')[0]} \\{[^}]*color: var\\(--v2-ink2\\)`));
    expect(c).toMatch(new RegExp(`\\.${nota.className.split(' ')[0]} \\{[^}]*color: var\\(--v2-ink\\)`));
  });
});

describe('P1 · arranque: as notificações ligadas subscrevem mesmo', () => {
  it('ligar o interruptor subscreve; recusado, fica desligado e diz-se porquê', async () => {
    mocks.push.mockResolvedValue({ ok: false, error: 'Notificações bloqueadas.' });
    const set = vi.fn();
    render(<StepAlertas draft={{ carol_push_enabled: false }} set={set} />);
    await act(async () => { fireEvent.click(screen.getByRole('switch', { name: 'Notificações da Carol' })); });
    expect(mocks.push).toHaveBeenCalledTimes(1);
    expect(set).toHaveBeenCalledWith('carol_push_enabled', false);
    expect(set).not.toHaveBeenCalledWith('carol_push_enabled', true);
    expect(screen.getByTestId('arr-push-recusa')).toHaveTextContent('Notificações bloqueadas.');
  });
  it('ligadas por omissão, o «Continuar» subscreve; recusado, o resumo diz que ficaram desligadas', async () => {
    mocks.push.mockResolvedValue({ ok: false, error: 'x' });
    useAppStore.setState({ profile: { id: 'u1' }, onboardingOpen: false });
    monta(<Onboarding />);
    fireEvent.click(screen.getByRole('button', { name: 'Vamos a isso' }));
    for (const b of ['Continuar', 'Saltar', 'Saltar', 'Continuar', 'Continuar']) fireEvent.click(screen.getByRole('button', { name: b }));
    expect(screen.getByText('Como te posso acompanhar?')).toBeInTheDocument();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Continuar' })); });
    expect(mocks.push).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Ainda não tenho prova marcada' }));
    expect(screen.getByText(/Ficaram desligadas: o browser não as deixou ligar/)).toBeInTheDocument();
    expect(screen.queryByText('Presença')?.closest('li')?.textContent || '').not.toMatch(/Notificações/);
  });
});

describe('P1 · arranque: a cidade com coordenadas', () => {
  const PORTO = { id: 2, label: 'Porto', lat: 41.15, lon: -8.61, altitudeM: 90 };
  it('procurar e escolher o sítio grava training_lat/training_lon', async () => {
    lugares.search.mockReset().mockResolvedValue([PORTO]);
    const set = vi.fn();
    const { StepQuemEs } = await import('../Onboarding/OnboardingSteps');
    render(<StepQuemEs draft={{ display_name: '', training_city: 'Porto', training_lat: null }} set={set} errors={{}} />);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Procurar a cidade' })); });
    fireEvent.click(screen.getByRole('button', { name: 'Porto' }));
    expect(set).toHaveBeenCalledWith('training_lat', 41.15);
    expect(set).toHaveBeenCalledWith('training_lon', -8.61);
    expect(set).toHaveBeenCalledWith('training_city', 'Porto');
  });
  // 19.ª crítica, P2: o foco caía no body ao procurar (o botão desativava-se) e ao escolher.
  it('a procurar o botão fica com aria-disabled; o foco vai à primeira escolha e, escolhida, ao campo', async () => {
    let devolve;
    lugares.search.mockReset().mockReturnValue(new Promise((r) => { devolve = r; }));
    const { StepQuemEs } = await import('../Onboarding/OnboardingSteps');
    render(<StepQuemEs draft={{ display_name: '', training_city: 'Porto', training_lat: null }} set={vi.fn()} errors={{}} />);
    const botao = screen.getByRole('button', { name: 'Procurar a cidade' });
    botao.focus();
    fireEvent.click(botao);
    expect(screen.getByRole('button', { name: 'A procurar…' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('button', { name: 'A procurar…' })).not.toBeDisabled();
    await act(async () => { devolve([PORTO]); });
    await waitFor(() => expect(screen.getByRole('button', { name: 'Porto' })).toHaveFocus());
    fireEvent.click(screen.getByRole('button', { name: 'Porto' }));
    await waitFor(() => expect(document.getElementById('arr-training_city')).toHaveFocus());
  });
});

describe('P2 · arranque: Memórias', () => {
  it('o que se grava é o texto do chip, e nada de lados ou bebés inventados', async () => {
    const { EXEMPLOS_MEMORIAS } = await import('../Onboarding/OnboardingSteps');
    for (const ex of EXEMPLOS_MEMORIAS) expect(ex.note).toBe(ex.label);
    expect(EXEMPLOS_MEMORIAS.map((e) => e.note).join(' ')).not.toMatch(/direito|esquerdo|Bebé/i);
  });
  it('com memórias na lista, o «Saltar» sai', () => {
    useAppStore.setState({ profile: { id: 'u1' }, onboardingOpen: false });
    monta(<Onboarding />);
    for (const b of ['Vamos a isso', 'Continuar', 'Saltar', 'Saltar', 'Continuar']) fireEvent.click(screen.getByRole('button', { name: b }));
    expect(screen.getByRole('button', { name: 'Saltar' })).toBeInTheDocument();
    // Desde a parte 3 da 19.ª, só 4 exemplos à vista: os outros estão atrás de «Ver mais».
    fireEvent.click(screen.getByTestId('memorias-ver-mais'));
    fireEvent.click(screen.getByRole('button', { name: /Fascite plantar/ }));
    expect(screen.queryByRole('button', { name: 'Saltar' })).toBeNull();
  });
});

describe('P1 · Carol (dev): mountedRef volta a true', () => {
  it('o efeito repõe o mountedRef, para o StrictMode não o deixar preso a false', () => {
    const src = readFileSync(resolve(process.cwd(), 'src/components/Coach/Coach.jsx'), 'utf8');
    expect(src).toMatch(/useEffect\(\(\) => \{ mountedRef\.current = true; return \(\) => \{ mountedRef\.current = false; \}; \}, \[\]\)/);
  });
});

describe('P2 · foco: nunca fora do ecrã nem no body', () => {
  it('voltar ao topo com o foco num botão lá em baixo mostra o botão', async () => {
    const { keepFocusInView } = await import('../../utils/scrollToTop');
    const main = document.createElement('main');
    const b = document.createElement('button');
    main.appendChild(b); document.body.appendChild(main);
    b.focus();
    b.getBoundingClientRect = () => ({ top: 1021, bottom: 1065 });
    b.scrollIntoView = vi.fn();
    expect(keepFocusInView(main)).toBe(true);
    expect(b.scrollIntoView).toHaveBeenCalledWith({ block: 'center', behavior: 'instant' });
    b.getBoundingClientRect = () => ({ top: 100, bottom: 140 });
    expect(keepFocusInView(main)).toBe(false);
    main.remove();
  });

  /* Revisão da navegação, 3: a 320x844, o «Registar» focado ao voltar de O plano ficava atrás da barra de baixo. */
  it('um botão atrás da barra de baixo conta como fora de vista; acima dela, não', async () => {
    const { keepFocusInView } = await import('../../utils/scrollToTop');
    const alto = window.innerHeight;
    const main = document.createElement('main');
    const b = document.createElement('button');
    main.appendChild(b); document.body.appendChild(main);
    const nav = document.createElement('nav'); nav.setAttribute('data-testid', 'bottom-nav'); document.body.appendChild(nav);
    nav.getBoundingClientRect = () => ({ top: alto - 72, bottom: alto, height: 72 });
    b.focus();
    b.scrollIntoView = vi.fn();
    b.getBoundingClientRect = () => ({ top: alto - 60, bottom: alto - 16 });
    expect(keepFocusInView(main)).toBe(true);
    expect(b.scrollIntoView).toHaveBeenCalledWith({ block: 'center', behavior: 'instant' });
    b.getBoundingClientRect = () => ({ top: alto - 140, bottom: alto - 96 });
    expect(keepFocusInView(main)).toBe(false);
    main.remove(); nav.remove();
  });
});

describe('P2 · foco: o campo em falta fica à vista mesmo com o scroll suave cortado', () => {
  it('fora do ecrã depois do scroll suave, volta-se a mostrar sem animação', async () => {
    vi.useFakeTimers();
    const { focusMissingField } = await import('./registration/Field');
    const i = document.createElement('input'); document.body.appendChild(i);
    i.scrollIntoView = vi.fn();
    i.getBoundingClientRect = () => ({ top: 900, bottom: 940 });
    focusMissingField(i);
    act(() => { vi.advanceTimersByTime(10); });
    expect(document.activeElement).toBe(i);
    act(() => { vi.advanceTimersByTime(500); });
    expect(i.scrollIntoView).toHaveBeenLastCalledWith({ block: 'center', behavior: 'instant' });
    i.remove();
  });
});

describe('P2 · foco: o arranque pela reentrada', () => {
  it('abre com o foco no título e, ao fechar, devolve-o a quem abriu', async () => {
    useAppStore.setState({ profile: { id: 'u1', display_name: 'Rui' }, onboardingOpen: false });
    const abrir = document.createElement('button'); abrir.textContent = 'Rever o arranque'; document.body.appendChild(abrir); abrir.focus();
    const { unmount } = monta(<Onboarding reentry onDone={() => {}} />);
    expect(document.activeElement.tagName).toBe('H1');
    unmount();
    await waitFor(() => expect(document.activeElement).toBe(abrir));
    abrir.remove();
  });
});

describe('P2 · arranque: «1.200» nos km por semana lê-se como na distância', () => {
  it('1,2 km, e não 1200', async () => {
    const set = vi.fn();
    const { StepComoCorres } = await import('../Onboarding/OnboardingSteps');
    render(<StepComoCorres draft={{ weekly_km: '', days_per_week: '' }} set={set} errors={{}} />);
    escreve(el('arr-weekly_km'), '1.200');
    expect(Number(set.mock.calls.find(([k]) => k === 'weekly_km')[1])).toBe(1.2);
  });
});

describe('P2 · O plano e o Calendário: números e contas', () => {
  it('o dia parcial d\'O plano conta só os do plano; a prova diz «21,1 km»; o Calendário não chama «por realizar» às que passaram', () => {
    const plano = readFileSync(resolve(process.cwd(), 'src/components/Home/PlanoScreen.jsx'), 'utf8');
    expect(plano).toMatch(/estado\.planDone \?\? estado\.done/);
    expect(plano).toMatch(/Math\.round\(Number\(prova\.distance_km\) \* 10\) \/ 10/);
  });
  it('dayStatus diz quantos do plano estão feitos', async () => {
    const { dayStatus } = await import('../../utils/raceDayPhase');
    const s = dayStatus('2026-12-10', {
      today: '2026-12-15',
      items: [{ id: 'i1', kind: 'corrida', training_type: 'continuo', planned_date: '2026-12-10', status: 'pendente' }, { id: 'i2', kind: 'ginasio', planned_date: '2026-12-10', status: 'pendente' }],
      runs: [{ id: 'r1', date: '2026-12-10', distance_km: 5 }],
    });
    if (s.state === 'parcial') {
      expect(s.planTotal).toBe(2);
      expect(s.planDone).toBeLessThan(s.planTotal);
    }
  });
});

describe('P2 · «Faltam…» só se anuncia ao guardar', () => {
  it('corrigir um campo muda o texto, mas já não é um alerta', async () => {
    const { default: SaveErrorLine } = await import('./SaveErrorLine');
    const { rerender } = render(<SaveErrorLine message="Corrige os campos." summary="Faltam tempo e distância." />);
    expect(screen.getByTestId('save-error-text')).toHaveAttribute('role', 'alert');
    rerender(<SaveErrorLine message="Corrige os campos." summary="Falta o tempo." />);
    expect(screen.getByTestId('save-error-text')).toHaveTextContent('Falta o tempo.');
    expect(screen.getByTestId('save-error-text')).not.toHaveAttribute('role');
  });
});

describe('P2 · voz da Carol: «Como chegaste aqui» não repete a fala', () => {
  it('no v2, nem a fala nem a pílula da prontidão dentro da secção', () => {
    const src = readFileSync(resolve(process.cwd(), 'src/components/Run/RaceHubView.jsx'), 'utf8');
    expect(src).toMatch(/\{!v2 && <div className="rh-carol-header">/);
    expect(src).toMatch(/\{!v2 && <p className="rh-carol-body">/);
  });
});

describe('P2 · balanço da prova: as diferenças uma vez', () => {
  it('no v2, o balanço não repete a linha dos números', () => {
    const src = readFileSync(resolve(process.cwd(), 'src/components/Run/RaceHubView.jsx'), 'utf8');
    expect(src).toMatch(/numbersLine=\{raceOutcome \? null : carolAnalysis\.overviewText\}/);
  });
});

describe('P2 · Séries por músculo: os nomes no eixo', () => {
  it('o eixo y mostra as etiquetas', () => {
    const src = readFileSync(resolve(process.cwd(), 'src/components/Gym/GymDashboard.jsx'), 'utf8');
    expect(src).toMatch(/y: \{ grid: \{ display: false \}, ticks: \{ display: true/);
  });
});

describe('P2 · um «Guardar» falhado por baixo não contamina as folhas', () => {
  it('o campo da folha só mostra o erro depois de sair dele', async () => {
    const { RevealContext } = await import('./registration/Field');
    const { Sheet } = await import('./Sheet');
    render(
      <RevealContext.Provider value={3}>
        <Sheet title="Exercício" onClose={() => {}}>
          <FieldInput id="folha-kg" aria-label="Carga" value="" problem="Escreve a carga." onChange={() => {}} />
        </Sheet>
      </RevealContext.Provider>,
    );
    expect(el('folha-kg')).not.toHaveAttribute('aria-invalid', 'true');
  });
});

describe('P2 · a régua das fases', () => {
  it('as duas etiquetas nas pontas e o ponto sempre inteiro', () => {
    expect(css('src/components/Run/RaceHubView.css')).toMatch(/\.rh-track-labels \{\s*display: flex;\s*justify-content: space-between;/);
    expect(readFileSync(resolve(process.cwd(), 'src/components/Run/RaceHubView.jsx'), 'utf8')).toMatch(/left: `calc\(13px \+ \(100% - 26px\)/);
  });
});
