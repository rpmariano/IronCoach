import React from 'react';
import { render, screen, fireEvent, within, act } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from 'vitest';

/* A Evolução no Design v2 (fase 2): um só nível de separadores, o período num seletor compacto, o
   número herói, a Carol numa linha sem siglas e o «Carol explica» de cada bloco. Desligado, o
   carrossel de sempre. */

vi.mock('../../lib/supabase', () => ({
  supabase: { from: () => { throw new Error('sem rede nos testes'); } },
  invokeEdgeFunctionWithTimeout: vi.fn(),
}));
// Os avisos da Carol têm testes próprios.
vi.mock('../BI/CoachInsightsDock', () => ({ default: () => null }));
// O jsdom não tem canvas.
vi.mock('react-chartjs-2', () => ({
  Bar: () => <div data-testid="chart-bar" />,
  Line: () => <div data-testid="chart-line" />,
  Doughnut: () => <div data-testid="chart-donut" />,
  Scatter: () => <div data-testid="chart-scatter" />,
  Chart: () => <div data-testid="chart-base" />,
}));

const { default: Dashboard } = await import('./Dashboard');
const { plainVerdict } = await import('./DashboardV2');
const { useAppStore } = await import('../../store');
const { usePeriodStore } = await import('../../store/periodStore');
const { setDesignV2 } = await import('../../utils/designV2');

/* O relógio parado a meio de um mês (2026-12-01): os dias «de ontem» e «há N dias» caíam no mês
   anterior no dia 1 e o mês à vista ficava sem eles. Parado antes de se calcularem as datas do
   ficheiro; volta ao normal no fim. */
vi.useFakeTimers({ toFake: ['Date'] });
vi.setSystemTime(new Date(2026, 10, 18, 12, 0, 0));
afterAll(() => vi.useRealTimers());

const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };
const RUNS = [3, 6, 10, 14, 20, 27, 34, 41].map((n, i) => ({
  id: `r${i}`, kind: 'normal', date: daysAgo(n), distance_km: 8 + i, duration_seconds: (8 + i) * 330,
}));
const SIGLAS = /Z[1-5]|VDOT|ACWR/;

function Host() {
  const tab = useAppStore((s) => s.activeTab);
  return <Dashboard activeModule={tab} />;
}

const setTab = (tab) => act(() => useAppStore.setState({ activeTab: tab }));

/** O texto «principal» do v2: título, separadores, período, herói e a linha da Carol. */
function mainText() {
  const root = screen.getByTestId('evolucao-v2');
  const parts = [
    root.querySelector('.v2-title'),
    screen.getByTestId('evo-v2-tabs'),
    screen.getByTestId('evo-v2-period'),
    screen.queryByTestId('evo-v2-hero'),
    screen.queryByTestId('evo-v2-say'),
  ].filter(Boolean);
  return parts.map((el) => el.textContent).join(' ');
}

beforeEach(() => {
  window.localStorage.clear();
  usePeriodStore.setState({
    tabs: {
      nutricao: { kind: 'semana', offset: 0 }, corrida: { kind: 'mes', offset: 0 },
      ginasio: { kind: 'mes', offset: 0 }, corpo: { kind: 'trimestre', offset: 0 }, hub: { kind: 'semana', offset: 0 },
    },
  });
  useAppStore.setState({
    session: { user: { id: 'u1' } }, profile: { id: 'u1', experience_level: 'medio' },
    runs: RUNS, gymSessions: [], meals: [], waterLogs: [], bodyAssessments: [],
    raceEvents: [], coachPlans: [], coachPlanItems: [], dataPending: false, activeTab: 'corrida',
  });
  act(() => setDesignV2(true));
});
afterEach(() => act(() => setDesignV2(false)));

describe('Evolução — Design v2', () => {
  it('desligado: o carrossel de sempre', () => {
    act(() => setDesignV2(false));
    const { container } = render(<Host />);
    expect(container.querySelector('.tab-swipe-carousel')).not.toBeNull();
    expect(screen.queryByTestId('evolucao-v2')).toBeNull();
    expect(screen.getAllByTestId('period-header').length).toBeGreaterThan(0);
  });

  it('lote 6 (r32 §2): a Evolução tem o h1, na moldura comum (antes era um h2)', async () => {
    render(<Host />);
    await screen.findByTestId('evolucao-v2');
    const h1 = screen.getByRole('heading', { level: 1, name: 'Evolução' });
    expect(h1).toHaveClass('v2-title');
    expect(h1.closest('.v2-screen-title')).not.toBeNull();
    expect(document.querySelectorAll('h1')).toHaveLength(1);
  });

  it('uma só fila de separadores: Geral, Corrida, Ginásio, Nutrição, Corpo; sem a barra de pílulas por cima', async () => {
    render(<Host />);
    await screen.findByTestId('evolucao-v2');
    const tabs = within(screen.getByTestId('evo-v2-tabs')).getAllByRole('tab');
    expect(tabs.map((t) => t.textContent)).toEqual(['Geral', 'Corrida', 'Ginásio', 'Nutrição', 'Corpo']);
    // Só o separador ativo aponta para um painel, e o painel existe.
    tabs.forEach((t) => {
      const id = t.getAttribute('aria-controls');
      if (t.getAttribute('aria-selected') === 'true') expect(document.getElementById(id)).toBeTruthy();
      else expect(id).toBeNull();
    });
    expect(screen.getAllByRole('tablist')).toHaveLength(1);
    expect(screen.getByRole('tab', { name: 'Corrida' })).toHaveAttribute('aria-selected', 'true');
    // O seletor do período é um <select> nativo, não um grupo de pílulas.
    expect(screen.getByTestId('evo-v2-kind').tagName).toBe('SELECT');
  });

  it('tocar num separador troca de área (pelo setActiveTab, com o navGuard)', async () => {
    render(<Host />);
    await screen.findByTestId('evo-v2-area-corrida');
    fireEvent.click(screen.getByRole('tab', { name: 'Ginásio' }));
    expect(await screen.findByTestId('evo-v2-area-ginasio')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Ginásio' })).toHaveAttribute('aria-selected', 'true');
  });

  it('«hub» abre o Geral (o resumo dos pilares); «holistica» também', async () => {
    setTab('hub');
    const { unmount } = render(<Host />);
    expect(await screen.findByTestId('evo-v2-area-hub')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Geral' })).toHaveAttribute('aria-selected', 'true');
    unmount();
    setTab('holistica');
    render(<Host />);
    expect(await screen.findByTestId('evo-v2-area-hub')).toBeInTheDocument();
  });

  it('o seletor compacto muda o período mostrado (e o dos dashboards, que é o mesmo)', async () => {
    render(<Host />);
    const select = await screen.findByTestId('evo-v2-kind');
    expect(select.value).toBe('mes');
    expect([...select.options].map((o) => o.value)).toEqual(['semana', 'mes', 'trimestre', 'ano']);
    const before = screen.getByTestId('evo-v2-period-title').textContent;
    fireEvent.change(select, { target: { value: 'semana' } });
    expect(screen.getByTestId('evo-v2-period-title')).toHaveTextContent('Esta semana');
    expect(screen.getByTestId('evo-v2-period-title').textContent).not.toBe(before);
    expect(usePeriodStore.getState().tabs.corrida.kind).toBe('semana');
  });

  it('as setas andam de período, e «Voltar ao período atual» repõe', async () => {
    render(<Host />);
    await screen.findByTestId('evo-v2-kind');
    fireEvent.change(screen.getByTestId('evo-v2-kind'), { target: { value: 'semana' } });
    expect(screen.getByRole('button', { name: 'Período seguinte' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Período anterior' }));
    expect(screen.getByTestId('evo-v2-period-title')).toHaveTextContent('Semana passada');
    fireEvent.click(screen.getByRole('button', { name: 'Voltar ao período atual' }));
    expect(screen.getByTestId('evo-v2-period-title')).toHaveTextContent('Esta semana');
  });

  for (const area of ['corrida', 'ginasio', 'nutricao', 'corpo']) {
    it(`${area}: um número herói (ou, a zero, um estado vazio útil), a Carol sem siglas e sem travessões no texto do v2`, async () => {
      setTab(area);
      render(<Host />);
      await screen.findByTestId(`evo-v2-area-${area}`);
      // Zero não é herói (crítica de 2026-11-25): sem dados no período, o estado vazio com a ação.
      const heroes = screen.queryAllByTestId('evo-v2-hero');
      const vazio = screen.queryByTestId('evo-v2-empty');
      // Sem registo nenhum na área (4.ª crítica): um só estado vazio, o da área, com a ação.
      const daArea = screen.queryByTestId('empty-module-state');
      expect(heroes.length + (vazio ? 1 : 0) + (daArea ? 1 : 0)).toBe(1);
      if (daArea) {
        expect(screen.queryByTestId('evo-v2-say')).toBeNull();
        expect(within(daArea).getAllByRole('button')).toHaveLength(1);
      } else if (heroes.length) {
        expect(screen.getByTestId('evo-v2-hero-n').textContent).toMatch(/^\d/);
        expect(Number(screen.getByTestId('evo-v2-hero-n').textContent.replace(',', '.'))).not.toBe(0);
      } else {
        expect(vazio).toHaveTextContent(/^Ainda sem /);
        expect(vazio.querySelector('button')).not.toBeNull();
      }
      const say = screen.queryByTestId('evo-v2-say');
      if (say) {
        expect(say).toHaveTextContent(/^Carol\./);
        expect(say.textContent).not.toMatch(SIGLAS);
      }
      const text = mainText();
      expect(text).not.toMatch(/—/);
      expect(text).not.toMatch(SIGLAS);
      // Os blocos de sempre estão lá, sem o seu próprio seletor de período à vista (o CSS do v2
      // esconde-o; continua no DOM).
      expect(screen.getByTestId('evo-v2-body')).toBeInTheDocument();
    });
  }

  it('corrida: o herói são os km do período, e cada bloco de gráfico tem o «Carol explica»', async () => {
    render(<Host />);
    await screen.findByTestId('evo-v2-area-corrida');
    expect(screen.getByTestId('evo-v2-hero')).toHaveTextContent('km');
    expect(screen.getByTestId('evo-v2-say')).toBeInTheDocument();
    const frames = within(screen.getByTestId('evo-v2-body')).getAllByTestId('chart-frame');
    expect(frames.length).toBeGreaterThan(0);
    for (const f of frames) {
      expect(within(f).getByTestId('explain-chart')).toHaveAccessibleName(/Carol explica/);
    }
  });

  it('plainVerdict: sem siglas nem travessões (só na camada v2)', () => {
    const z = plainVerdict('Andas a correr forte demais. 73% do tempo em Z3+ quando o teu alvo é no máximo 20%.');
    expect(z).toBe('Andas a correr forte demais. 73% do tempo acima do ritmo fácil quando o teu alvo é no máximo 20%.');
    const v = plainVerdict('A tua forma aeróbica está a subir. O VDOT médio passou de 44,1 em setembro para 45,0 neste mês.');
    expect(v).not.toMatch(SIGLAS);
    expect(v).toContain('A forma pelo treino passou de 44,1');
    const d = plainVerdict('Em setembro a média esteve no sítio — 95% das calorias e 92% da proteína —, mas em 5 dias de treino comeste abaixo.');
    expect(d).toBe('Em setembro a média esteve no sítio: 95% das calorias e 92% da proteína, mas em 5 dias de treino comeste abaixo.');
    expect(plainVerdict('ACWR alto, Z2 e Z4.')).not.toMatch(SIGLAS);
  });
});

/* 19.ª crítica, A5-13: a semana vazia diz-se uma vez, com um só botão de registo; o Corpo sem as linhas
   «sem leitura» por cima do cartão vazio. */
describe('Evolução v2 · o período vazio dito uma vez', () => {
  it('corrida, semana sem corridas (com corridas antes): um aviso e um botão', async () => {
    useAppStore.setState({ runs: RUNS.filter((r) => r.date < daysAgo(7)) });
    render(<Host />);
    await screen.findByTestId('evo-v2-kind');
    fireEvent.change(screen.getByTestId('evo-v2-kind'), { target: { value: 'semana' } });
    const area = await screen.findByTestId('evo-v2-area-corrida');
    expect(screen.getByTestId('evo-v2-empty')).toBeInTheDocument();
    expect(within(area).getAllByRole('button', { name: /^Registar/ })).toHaveLength(1);
    expect(area.textContent.match(/sem corridas/gi)).toHaveLength(1);
    expect(area.textContent).not.toMatch(/Ainda é cedo/);
    expect(area.textContent).not.toMatch(/Sem corridas esta semana/);
    expect(screen.getByTestId('run-last-date')).toHaveTextContent(/^A última foi a /);
  });

  // 19.ª crítica: o Ginásio e a Nutrição repetiam a semana vazia como a Corrida.
  it('ginásio, semana sem treinos (com treinos antes): um aviso e um botão, sem «cedo» nem a linha a zero', async () => {
    setTab('ginasio');
    useAppStore.setState({ gymSessions: [20, 27, 34].map((n, i) => ({ id: `g${i}`, date: daysAgo(n), duration_minutes: 50, exercises: [] })) });
    render(<Host />);
    await screen.findByTestId('evo-v2-kind');
    fireEvent.change(screen.getByTestId('evo-v2-kind'), { target: { value: 'semana' } });
    const area = await screen.findByTestId('evo-v2-area-ginasio');
    expect(within(area).getAllByRole('button', { name: /^Registar/ })).toHaveLength(1);
    expect(area.textContent).not.toMatch(/Ainda é cedo/);
    expect(area.textContent).not.toMatch(/Sem treinos nesta semana/);
    expect(area.textContent).not.toMatch(/Treinos de força0/);
    expect(screen.getByTestId('gym-last-date')).toHaveTextContent(/^O último foi a /);
  });

  it('nutrição, semana sem refeições (com refeições antes): sem «cedo» nem as linhas «ainda sem registos»', async () => {
    setTab('nutricao');
    useAppStore.setState({ meals: [20, 27].map((n, i) => ({ id: `m${i}`, date: daysAgo(n), meal_type: 'almoco', total_calories: 700, total_protein: 40, meal_items: [] })) });
    render(<Host />);
    await screen.findByTestId('evo-v2-kind');
    fireEvent.change(screen.getByTestId('evo-v2-kind'), { target: { value: 'semana' } });
    const area = await screen.findByTestId('evo-v2-area-nutricao');
    expect(within(area).getAllByRole('button', { name: /^Registar/ })).toHaveLength(1);
    expect(area.textContent).not.toMatch(/Ainda é cedo/);
    expect(area.textContent).not.toMatch(/ainda sem registos.*ainda sem registos/);
    expect(area.textContent).not.toMatch(/Comer para treinar aparece/);
  });

  it('corpo, trimestre sem avaliações (com uma antes): sem as linhas «sem leitura»', async () => {
    setTab('corpo');
    useAppStore.setState({ bodyAssessments: [{ id: 'b1', date: daysAgo(200), weight: 70, body_fat_pct: 15, muscle_mass_kg: 30 }] });
    render(<Host />);
    const area = await screen.findByTestId('evo-v2-area-corpo');
    expect(area.textContent).toMatch(/Ainda sem avaliações/);
    expect(area.textContent).not.toMatch(/sem leitura/);
  });
});

/* 4.ª crítica do Design v2 (P2, distill): um só estado vazio por ecrã, com uma ação. */
describe('Evolução v2 · um só estado vazio por ecrã', () => {
  for (const [area, acao] of [['nutricao', 'Registar refeição'], ['corpo', 'Registar avaliação']]) {
    it(`${area} sem registo nenhum: só o cartão vazio da área, com «${acao}»; sem o painel vazio nem a frase da Carol`, async () => {
      setTab(area);
      render(<Host />);
      const cartao = await screen.findByTestId('empty-module-state');
      expect(screen.getAllByTestId('empty-module-state')).toHaveLength(1);
      expect(screen.queryByTestId('evo-v2-empty')).toBeNull();
      expect(screen.queryByTestId('evo-v2-say')).toBeNull();
      expect(within(cartao).getByRole('button', { name: acao })).toHaveClass('v2-btn');
    });
  }
});


/* 7.ª crítica, P2: na Corrida, a tabela «No período» repetia o herói (os km ×3, as corridas ×4). Com
   o herói à vista, a tabela diz o que ele não diz (os dias com corrida, a média por semana) e o
   gráfico não volta a dar o total. */
describe('Evolução v2 · Corrida: a tabela não repete o herói', () => {
  it('sem «Distância» nem «Ritmo médio» na tabela, sem o total no gráfico; os km do herói uma vez', async () => {
    setTab('corrida');
    render(<Host />);
    const area = await screen.findByTestId('evo-v2-area-corrida');
    const km = screen.getByTestId('evo-v2-hero-n').textContent;
    expect(within(area).queryByText('Distância')).toBeNull();
    expect(within(area).queryByText('Ritmo médio')).toBeNull();
    expect(within(area).getByText('Dias com corrida')).toBeInTheDocument();
    expect(within(area).queryByText('km no período')).toBeNull();
    // Os km do herói, fora do «Carol explica» (que tem a série inteira), uma vez só.
    const visivel = [...area.querySelectorAll('*')]
      .filter((el) => !el.closest('[data-testid="chart-explain"], details, .sr-only') && el.children.length === 0)
      .map((el) => el.textContent).join(' | ');
    // Com fronteira: «10» não conta dentro de «100», «10,5» ou «10:30».
    const escapado = km.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const comFronteira = new RegExp(String.raw`(?<![\d,:])` + escapado + String.raw`(?![\d]|[,:]\d)`, 'g');
    // A régua não apanha o número dentro de outro.
    expect('100 | 10,5 | 10:30'.match(new RegExp(String.raw`(?<![\d,:])10(?![\d]|[,:]\d)`, 'g'))).toBeNull();
    expect(visivel.match(comFronteira)).toHaveLength(1);
  });
});

/* 21.ª crítica, n.º 1 e 12: com as corridas ainda a carregar, a área dizia «Ainda sem corridas» e convidava a
   registar. */
describe('Evolução v2 · a carregar', () => {
  afterEach(() => useAppStore.setState({ dataPending: false, loadedSlices: {} }));

  it('até as fatias da área chegarem: «A carregar…», sem o vazio nem o convite', async () => {
    useAppStore.setState({ runs: [], dataPending: true, loadedSlices: {} });
    render(<Host />);
    const area = await screen.findByTestId('evo-v2-area-corrida');
    expect(within(area).getByTestId('evo-v2-loading')).toHaveAttribute('aria-busy', 'true');
    expect(within(area).queryByRole('button', { name: /^Registar/ })).toBeNull();
    expect(area.textContent).not.toMatch(/sem corridas/i);
  });

  it('o Geral também espera', async () => {
    useAppStore.setState({ activeTab: 'holistica', runs: [], dataPending: true, loadedSlices: {} });
    render(<Host />);
    const area = await screen.findByTestId('evo-v2-area-hub');
    expect(within(area).getByTestId('evo-v2-loading')).toBeInTheDocument();
  });

  it('o contrário: lidas e sem corridas, o convite de sempre', async () => {
    useAppStore.setState({ runs: [], dataPending: true, loadedSlices: { profile: true, training: true } });
    render(<Host />);
    const area = await screen.findByTestId('evo-v2-area-corrida');
    expect(within(area).queryByTestId('evo-v2-loading')).toBeNull();
    expect(within(area).getAllByRole('button', { name: /^Registar/ }).length).toBeGreaterThan(0);
  });
});

