import React from 'react';
import { readFileSync } from 'node:fs';
import { render, screen, fireEvent, cleanup, act, waitFor, within } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useAppStore } from '../../store';
import { setDesignV2 } from '../../utils/designV2';
import { addDaysISO, todayISO } from '../../lib/utils';
import { suggestedMealTime } from '../../utils/dayOrder';
import { planItemWithDay } from '../../utils/homeModels';
import { macroGoalsNote } from '../../utils/plausibleValues';
import { PILLAR_QUESTION, pillarTiles } from '../../utils/glossary';
import { ToastProvider } from './ToastProvider';
import { closeTopOverlay } from './Sheet';
import PaceCalculatorSheet from './PaceCalculatorSheet';
import { Field } from '../Onboarding/OnboardingSteps';
import ExerciseEditor from './registration/ExerciseEditor';
import Layout from '../Layout/Layout';
import Calendar from '../Calendar/Calendar';
import PlanoScreen from '../Home/PlanoScreen';
import GymRegistration from '../Gym/GymRegistration';
import MealRegistration from '../Nutrition/MealRegistration';
import BodyRegistration from '../Body/BodyRegistration';
import RunRegistration from '../Run/RunRegistration';

/* A lista curta (P3) da 13.ª crítica, e os testes próprios do foco (ponto 8) e do menu do «+» (ponto 7). */
vi.mock('../../lib/supabase', () => {
  const q = { eq: () => q, in: () => q, gte: () => q, lte: () => q, select: () => q, order: () => q, limit: () => q, single: async () => ({ data: null, error: null }), maybeSingle: async () => ({ data: null, error: null }), then: (r, j) => Promise.resolve({ data: [], error: null }).then(r, j) };
  return {
    supabase: {
      auth: { getSession: async () => ({ data: { session: null } }) },
      rpc: async () => ({ data: [], error: null }),
      storage: { from: () => ({ createSignedUrls: async () => ({ data: [], error: null }) }) },
      from: () => q,
    },
    invokeEdgeFunctionWithTimeout: async () => ({ data: null, error: null }),
    logAppEvent: () => {},
  };
});
vi.mock('../../lib/image', async (original) => ({
  ...(await original()),
  compressImage: vi.fn(async () => ({ base64: 'AAA', mimeType: 'image/jpeg', dataUrl: 'data:image/jpeg;base64,AAA' })),
}));
vi.mock('./ReportIssueButton', () => ({ default: () => null }));
vi.mock('./BugNotificationsHandler', () => ({ default: () => null }));

const HOJE = todayISO();
const original = Element.prototype.scrollIntoView;
beforeEach(() => {
  localStorage.clear();
  Element.prototype.scrollIntoView = () => {};
  useAppStore.setState({
    runs: [], gymSessions: [], meals: [], bodyAssessments: [], raceEvents: [], coachPlans: [], coachPlanItems: [], shoes: [], coachNotes: [],
    coachIntent: null, activeTab: 'home', profile: { id: 'u1' }, session: { user: { id: 'u1' } },
    editingRaceId: null, runRacePrefill: null, racePrefill: null, planItemPrefill: null, openCreationMode: null, registerDay: null, navGuard: null,
  });
  act(() => setDesignV2(true));
});
afterEach(() => { cleanup(); Element.prototype.scrollIntoView = original; act(() => setDesignV2(false)); vi.restoreAllMocks(); });
const monta = (ui) => render(<ToastProvider>{ui}</ToastProvider>);

describe('o título do registo diz o treino do plano e o dia', () => {
  const corrida = { id: 'i1', kind: 'corrida', training_type: 'longo', target_distance_km: 12, planned_date: '2026-12-15', status: 'pendente' };
  it('a frase: o treino, o dia da semana e a data', () => {
    expect(planItemWithDay(corrida)).toMatch(/ · 12 km, terça, 15 dez$/);
  });
  it('na corrida e no ginásio, só quando vêm do plano', () => {
    useAppStore.setState({ planItemPrefill: corrida });
    const { unmount } = monta(<RunRegistration onClose={() => {}} />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^Nova corrida.*12 km, terça, 15 dez$/);
    unmount();
    useAppStore.setState({ planItemPrefill: { id: 'i2', kind: 'ginasio', categories: ['pernas'], target_duration_min: 45, planned_date: '2026-12-16' } });
    const g = monta(<GymRegistration onClose={() => {}} />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/^Novo treino.*45 min, quarta, 16 dez$/);
    g.unmount();
    useAppStore.setState({ planItemPrefill: null });
    monta(<RunRegistration onClose={() => {}} />);
    expect(screen.queryByTestId('reg-title-note')).toBeNull();
  });
});

describe('a hora sugerida da refeição', () => {
  const as = (h, m) => new Date(2026, 11, 14, h, m);
  it('hoje nunca é uma hora que ainda não chegou; noutro dia é a habitual', () => {
    expect(suggestedMealTime('almoco', '2026-12-14', as(12, 10))).toBe('12:10');
    expect(suggestedMealTime('almoco', '2026-12-14', as(14, 0))).toBe('13:00');
    expect(suggestedMealTime('ceia', '2026-12-14', as(0, 30))).toBe('00:30');
    expect(suggestedMealTime('jantar', '2026-12-13', as(12, 10))).toBe('20:00');
    expect(suggestedMealTime('outro', '2026-12-14', as(12, 10))).toBe('');
  });
  it('mudar a data volta a sugerir, se ninguém lhe mexeu', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(as(12, 10));
      monta(<MealRegistration onClose={() => {}} />);
      fireEvent.click(screen.getByRole('button', { name: /à mão/i }));
      const hora = () => screen.getByLabelText('Hora da refeição');
      expect(hora()).toHaveValue('12:10');
      fireEvent.change(document.querySelector('input[type="date"]'), { target: { value: '2026-12-13' } });
      expect(hora()).toHaveValue('13:00');
    } finally { vi.useRealTimers(); }
  });
});

describe('as metas que não batem', () => {
  it('avisa com as contas, com 10% de folga e só com as quatro preenchidas', () => {
    const metas = { calorie_goal: 2000, protein_goal: 150, carbs_goal: 300, fat_goal: 80 };
    expect(macroGoalsNote(metas)).toMatch(/somam 2.520 kcal, mais do que as 2.000 kcal da meta/);
    expect(macroGoalsNote({ ...metas, carbs_goal: 170 })).toBeNull();
    expect(macroGoalsNote({ ...metas, carbs_goal: 50 })).toMatch(/menos do que/);
    expect(macroGoalsNote({ ...metas, fat_goal: null })).toBeNull();
  });
});

/* 14.ª crítica, P3: «Nível por confirmar» (o título coral do aviso) a 4,45:1 no painel do Cinza. */
describe('contraste do aviso no Cinza', () => {
  const css = readFileSync('src/styles/v2.css', 'utf8');
  const i = css.indexOf('html.design-v2[data-ui-theme="cinza"] {');
  const cinza = css.slice(i, css.indexOf('\n}', i));
  const rgb = (h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16));
  const lum = (c) => { const [r, g, b] = c.map((x) => x / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  it.each(['--v2-bg', '--v2-panel'])('o coral sobre a lavagem dele passa 4,5:1 (%s)', (base) => {
    const cor = rgb(cinza.match(/--warn: (#[0-9a-f]{6})/)[1]);
    const p = Number(cinza.match(/--tint-warn-bg: color-mix\(in srgb, var\(--warn\) (\d+)%/)[1]) / 100;
    const fundo = rgb(cinza.match(new RegExp(`${base}: (#[0-9a-f]{6})`))[1]);
    const lavado = cor.map((x, k) => x * p + fundo[k] * (1 - p));
    const [a, b] = [lum(cor), lum(lavado)].sort((x, y) => y - x);
    expect((a + 0.05) / (b + 0.05)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('contraste no Claro', () => {
  const css = readFileSync('src/styles/v2.css', 'utf8');
  const i = css.indexOf('html.design-v2[data-ui-theme="claro"] {');
  const claro = css.slice(i, css.indexOf('\n}', i));
  const rgb = (h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16));
  const lum = (c) => { const [r, g, b] = c.map((x) => x / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  it.each(['warn', 'ok', 'danger'])('%s: o texto sobre a lavagem da mesma cor passa 4,5:1 no fundo', (tom) => {
    const cor = rgb(claro.match(new RegExp(`--${tom}: (#[0-9a-f]{6})`))[1]);
    const p = Number(claro.match(new RegExp(`--tint-${tom}-bg: color-mix\\(in srgb, var\\(--${tom}\\) (\\d+)%`))[1]) / 100;
    const fundo = rgb(claro.match(/--v2-bg: (#[0-9a-f]{6})/)[1]);
    const lavado = cor.map((x, k) => x * p + fundo[k] * (1 - p));
    const [a, b] = [lum(cor), lum(lavado)].sort((x, y) => y - x);
    expect((a + 0.05) / (b + 0.05)).toBeGreaterThanOrEqual(4.5);
  });
  it('«Concluída» usa essa lavagem', () => {
    const hub = readFileSync('src/components/Run/RaceHubView.css', 'utf8');
    expect(hub.slice(hub.indexOf('.rh-pill-completed'))).toMatch(/^[^}]*background: var\(--tint-ok-bg\)/);
  });
});

describe('arranque: um número que não se lê não é um campo vazio', () => {
  it('«abc» na distância diz como se escreve, e não «Indica a distância»', () => {
    const ui = (value) => <Field id="km" label="Distância" number="decimal" value={value} onChange={() => {}} error="Indica a distância da prova." />;
    render(ui(''));
    expect(document.querySelector('.v2-arr-err')).toHaveTextContent('Indica a distância da prova.');
    fireEvent.input(screen.getByLabelText('Distância'), { target: { value: 'abc' } });
    expect(document.querySelector('.v2-arr-err')).toHaveTextContent('Escreve só o número, por exemplo 10,5.');
  });
});

describe('títulos e nomes', () => {
  it('a calculadora: a folha é o nível 2 e a parte de dentro o nível 3', () => {
    render(<PaceCalculatorSheet onClose={() => {}} />);
    expect(screen.getByRole('heading', { level: 2, name: 'Calculadora de ritmo' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'Escreve um, sai o outro' })).toBeInTheDocument();
  });
  it('O plano: o ecrã, a semana e o dia em níveis seguidos', () => {
    useAppStore.setState({
      coachPlans: [{ id: 'p1', status: 'aceite', period_start: HOJE, period_end: addDaysISO(HOJE, 6) }],
      coachPlanItems: [{ id: 'i1', plan_id: 'p1', planned_date: HOJE, kind: 'corrida', training_type: 'longo', target_distance_km: 12, status: 'pendente' }],
    });
    monta(<PlanoScreen onClose={() => {}} />);
    expect(screen.getByRole('heading', { level: 1, name: 'O plano' })).toBeInTheDocument();
    expect(within(screen.getByRole('heading', { level: 2, name: /Esta semana/ })).getByRole('button')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getAllByRole('heading', { level: 3 }).some((h) => /12 km/.test(h.textContent))).toBe(true);
  });
  it('o exercício chama-se pelo que se lê, com o resumo', () => {
    render(<ExerciseEditor exercises={[{ key: 'a', name: 'Supino', type: 'forca', sets: [{ key: 's', reps: '10', weight: '40', done: false }] }]} onChange={() => {}} locker={new Map()} />);
    const b = screen.getAllByRole('button').find((x) => x.getAttribute('aria-controls') === 'ex-detalhe-a');
    expect(b).not.toHaveAttribute('aria-label');
    expect(b).toHaveAccessibleName(/^Supino ?, ?1 série × 10 reps × 40 kg$/);
  });
});

describe('o «Registar» do Início', () => {
  it('não fica colado ao texto do treino', () => {
    expect(readFileSync('src/styles/v2-components.css', 'utf8')).toMatch(/\.v2-today > :is\(\.v2-reg-btn, \.v2-act\) \{ margin-top: 10px; \}/);
  });
});

describe('a Evolução faz uma só pergunta sobre comer', () => {
  const ea = { key: 'ea', label: 'Disponibilidade Energética', score: 80, desc: 'a' };
  const calories = { key: 'calories', label: 'Nutrição', score: 40, desc: 'b' };
  const outro = { key: 'vdot', label: 'VDOT', score: 90, desc: 'c' };
  it('junta os dois, com o veredito do pior e as duas partes no detalhe', () => {
    const t = pillarTiles([ea, calories, outro]);
    expect(t.map((p) => p.key)).toEqual(['ea', 'vdot']);
    expect(t[0]).toMatchObject({ score: 40, parts: [ea, calories] });
    expect(pillarTiles([{ ...ea, hasData: false, score: 0 }, { ...calories, score: 80 }])[0]).toMatchObject({ score: 80 });
    expect(pillarTiles([ea, outro])).toEqual([ea, outro]);
    expect(PILLAR_QUESTION.calories).toBe(PILLAR_QUESTION.ea);
  });
});

describe('o «voltar» fecha o menu do «+»', () => {
  it('fecha-o, e depois já não há nada por cima', () => {
    render(<Layout><div /></Layout>);
    fireEvent.click(screen.getByRole('button', { name: 'Registar treino, refeição ou prova' }));
    expect(screen.getByTestId('fab-sheet-v2')).toBeInTheDocument();
    let fechou;
    act(() => { fechou = closeTopOverlay(); });
    expect(fechou).toBe(true);
    expect(screen.queryByTestId('fab-sheet-v2')).toBeNull();
    expect(closeTopOverlay()).toBe(false);
  });
});

describe('o foco não cai no topo da página', () => {
  it.each([['corrida', RunRegistration], ['ginásio', GymRegistration], ['refeição', MealRegistration], ['avaliação', BodyRegistration]])('«Preencher à mão» leva ao primeiro campo (%s)', async (_n, C) => {
    monta(<C onClose={() => {}} />);
    const b = screen.getByRole('button', { name: /^Preencher à mão|^Escrever à mão|à mão/i });
    b.focus();
    fireEvent.click(b);
    await waitFor(() => expect(document.activeElement.matches('input, select, textarea')).toBe(true));
    expect(document.activeElement.closest('.reg-form')).not.toBeNull();
  });
  it('remover todas as fotos: o foco fica no ecrã e «Anular» traz as fotos de volta', async () => {
    monta(<MealRegistration onClose={() => {}} />);
    const input = document.querySelector('input[type="file"]');
    fireEvent.change(input, { target: { files: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })] } });
    const tudo = await screen.findByRole('button', { name: 'Remover todas as fotos' });
    tudo.focus();
    fireEvent.click(tudo);
    expect(screen.queryByAltText('Foto da refeição 1')).toBeNull();
    await waitFor(() => expect(document.activeElement).not.toBe(document.body));
    fireEvent.click(await screen.findByRole('button', { name: 'Anular' }));
    expect(await screen.findByAltText('Foto da refeição 1')).toBeInTheDocument();
  });
  it('o Calendário com um registo aberto tem um só h1', async () => {
    useAppStore.setState({ runs: [{ id: 'r1', date: HOJE, name: 'Volta', distance_km: 5, duration_seconds: 1500 }] });
    monta(<Calendar header={<h1>Calendário</h1>} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Calendário' })).toBeInTheDocument();
    fireEvent.click((await screen.findAllByRole('button', { name: 'Editar' }))[0]);
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Editar corrida'));
  });
});
