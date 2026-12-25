import React from 'react';
import { render, screen, within, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

/* A Evolução · Geral no Design v2 (direção C · Painel, 2026-11-25): secções planas, títulos em
   texto simples, os nomes dos pilares da prontidão inteiros (sem «Disponibilidade E…»), o âmbar só
   na contagem da prova e a mensagem da Carol na linha da Carol. Desligado, fica como era. */

vi.mock('../../utils/partialMealDays', () => ({
  partialMealDays: () => ({ profile: { kind: 'completo' }, isPartial: () => false }),
}));
vi.mock('react-chartjs-2', () => ({
  Bar: () => <div />, Line: () => <div />, Doughnut: () => <div />, Scatter: () => <div />, Chart: () => <div />,
}));
// O Geral aqui com os dois cartões de cima vazios (como no teste de sempre); os cartões reais
// testam-se abaixo, importados à parte.
vi.mock('../BI/SmartInsightsBanner', () => ({ default: () => null }));
vi.mock('../BI/RaceReadinessCard', () => ({ default: () => null }));

const PILLARS = [
  { key: 'acwr', label: 'Carga de Treino (ACWR)', score: 80, hasData: true, desc: 'Carga ok.' },
  { key: 'ea', label: 'Disponibilidade Energética', score: 60, hasData: true, desc: 'EA média.' },
  { key: 'tactic', label: 'Viabilidade Tática', score: 40, hasData: true, desc: 'Ritmo apertado.' },
  { key: 'vdot', label: 'Forma Aeróbica (VDOT)', score: 0, hasData: false, desc: '' },
];
const INSIGHTS = [
  { id: 'race_day_x', severity: 'info', title: 'Dia da Prova: Meia de Lisboa', message: 'Hoje é dia de prova. Parte com calma nos primeiros quilómetros e bebe nos abastecimentos.', module: 'corrida' },
];
vi.mock('../../utils/biEngine', async (orig) => ({
  ...(await orig()),
  calculateReadinessIndex: vi.fn(() => ({ score: 62, level: 'medium', pillars: PILLARS })),
  detectCoachInsights: vi.fn(() => INSIGHTS),
}));

import { useAppStore } from '../../store';
import { usePeriodStore } from '../../store/periodStore';
import { setDesignV2 } from '../../utils/designV2';
import { addDaysISO } from '../../lib/utils';
import OverviewDashboard from './OverviewDashboard';
import { PILLAR_QUESTION, pillarVerdict } from '../../utils/glossary';
import GymClassesCard from '../Gym/GymClassesCard';

const { default: RaceReadinessCard } = await vi.importActual('../BI/RaceReadinessCard');
const { default: SmartInsightsBanner, resetBannerShown } = await vi.importActual('../BI/SmartInsightsBanner');
const { default: PillarSummaryCard } = await vi.importActual('../BI/PillarSummaryCard');

const TODAY = '2026-10-10';
const ago = (n) => addDaysISO(TODAY, -n);
const corrida = (daysAgo, km = 5) => ({ id: `r${daysAgo}${km}`, date: ago(daysAgo), distance_km: km, duration_seconds: km * 330 });

function renderOverview(state = {}) {
  useAppStore.setState({
    runs: [corrida(1), corrida(20)], gymSessions: [], meals: [], bodyAssessments: [], raceEvents: [],
    coachPlans: [], coachPlanItems: [], shoes: [], profile: {}, goalHistory: [], dailyCheckins: [],
    insightStates: {}, insightSnoozes: {}, ...state,
  });
  return render(<OverviewDashboard scrollToTab={() => {}} />);
}

const race = { id: 'meia', date: addDaysISO(TODAY, 12), name: 'Meia de Lisboa', race_priority: 'a', distance_km: 21.1 };
const renderCard = () => render(
  <RaceReadinessCard runs={[]} meals={[]} bodyAssessments={[]} gymSessions={[]} raceEvents={[race]} profile={{}} onClickRace={() => {}} />,
);

beforeEach(() => {
  window.localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 9, 10, 12, 0, 0));
  usePeriodStore.getState().reset();
  useAppStore.setState({ dailyCheckins: [], goalHistory: [], insightStates: {}, insightSnoozes: {} });
  resetBannerShown();
});
afterEach(() => {
  act(() => setDesignV2(false));
  vi.useRealTimers();
});

const on = () => act(() => setDesignV2(true));

describe('OverviewDashboard v2 — títulos em texto simples e secções planas', () => {
  it('os títulos das secções são .v2-label, sem as etiquetas em maiúsculas espaçadas', () => {
    on();
    const { container } = renderOverview();
    const titles = [...container.querySelectorAll('h2.v2-label')].map((h) => h.textContent);
    // Maiúsculas à portuguesa (3.ª crítica, 2026-11-30).
    expect(titles).toEqual(expect.arrayContaining(['Como estás para correr', 'As tuas áreas']));
    expect(container.querySelector('.uppercase.tracking-widest')).toBeNull();
    expect(container.firstChild).toHaveClass('v2-geral');
  });

  // 10.ª crítica, P2: o que hoje não conta diz-se no cartão do número, e a carga em linguagem de corredor.
  it('hoje por contar diz-se em cada área afetada, sem nota solta, e a carga não fica «faltam 2 semanas»', () => {
    on();
    renderOverview();
    expect(screen.queryByTestId('today-excluded-note')).toBeNull();
    const corrida = screen.getAllByTestId('pillar-card-v2').find((c) => /Corrida/.test(c.textContent));
    expect(corrida).toHaveTextContent('Sem contar hoje, que ainda não acabou');
    expect(corrida).toHaveTextContent('Carga: ainda é cedo');
    expect(corrida).toHaveTextContent(/Corre em mais \d semanas? para saberes se a carga está certa/);
    const corpo = screen.getAllByTestId('pillar-card-v2').find((c) => /Corpo/.test(c.textContent));
    expect(corpo).not.toHaveTextContent('Sem contar hoje');
  });

  it('o período e os pilares da semana são planos: sem vidro, sem sombra, sem pílulas', () => {
    on();
    const { container } = renderOverview();
    const period = screen.getByTestId('overview-period-v2');
    expect(period).toHaveClass('v2-geral-panel');
    expect(period.getAttribute('style')).toBeNull();
    const cards = screen.getAllByTestId('pillar-card-v2');
    expect(cards).toHaveLength(4);
    cards.forEach((c) => {
      expect(c).toHaveClass('v2-geral-panel');
      expect(c.className).not.toMatch(/backdrop-blur|shadow|rounded-2xl/);
    });
    expect(container.querySelector('.rounded-md')).toBeNull();
  });

  it('sem registos: a lista «O que falta para começar» plana, com o título simples', () => {
    on();
    useAppStore.setState({ runs: [] });
    renderOverview({ runs: [] });
    expect(screen.getByText('O que falta para começar', { selector: 'h2.v2-label' })).toBeInTheDocument();
    expect(screen.getByTestId('overview-checklist-v2')).toHaveClass('v2-geral-panel');
  });

  it('com o v2 desligado fica a marcação de sempre', () => {
    const { container } = renderOverview();
    expect(container.querySelector('h2.v2-label')).toBeNull();
    expect(screen.getByText('Visão Estratégica', { selector: 'p' })).toHaveClass('uppercase');
    expect(screen.queryByTestId('overview-period-v2')).toBeNull();
    // Os cartões dos pilares (PillarSummaryCard) já só têm o v2: deixaram de seguir a chave.
    expect(container.firstChild).toHaveClass('space-y-4');
  });
});

describe('RaceReadinessCard v2 — o anel e os pilares', () => {
  it('cada pilar abre com uma frase de corredor, inteira, e é um botão; o nome técnico e o número no detalhe', () => {
    on();
    const { container } = renderCard();
    const card = screen.getByTestId('readiness-v2');
    expect(card).toHaveClass('v2-geral-panel');
    expect(card.className).not.toMatch(/backdrop-blur|shadow|rounded-2xl/);
    expect(container.querySelector('.truncate')).toBeNull();
    for (const p of PILLARS) {
      const btn = screen.getByTestId(`readiness-pillar-${p.key}`);
      expect(btn.tagName).toBe('BUTTON');
      // A frase primeiro (decisão do Rui, 3.ª crítica); o nome técnico e a sigla não estão no mosaico.
      expect(within(btn).getByText(PILLAR_QUESTION[p.key])).toBeInTheDocument();
      expect(btn.textContent).not.toContain(p.label);
      expect(btn.textContent).not.toMatch(/VDOT|ACWR|%/);
    }
    fireEvent.click(screen.getByTestId('readiness-pillar-ea'));
    const dialog = screen.getByRole('dialog', { name: 'Comes o suficiente para o treino?' });
    expect(within(dialog).getByTestId('pillar-technical')).toHaveTextContent('Disponibilidade Energética');
  });

  it('o âmbar só na contagem da prova; a etiqueta é texto simples', () => {
    on();
    const { container } = renderCard();
    expect(screen.getByText('Próxima prova')).not.toHaveClass('uppercase');
    expect(screen.getByTestId('readiness-race-countdown')).toHaveTextContent('Faltam 12 dias');
    expect(screen.getByTestId('readiness-race-countdown')).toHaveClass('v2-geral-ready-count');
    // Nada mais pintado com o âmbar da prova (nem o troféu, nem o ícone da tática).
    expect(container.querySelector('[style*="--race"], .text-\\[var\\(--race\\)\\]')).toBeNull();
    expect(container.textContent).not.toMatch(/—\s*21/);
  });

  it('o ramo de sempre saiu: mesmo com a chave desligada, o cartão é o v2 (sem nomes cortados)', () => {
    const { container } = renderCard();
    expect(screen.getByTestId('readiness-v2')).toHaveClass('v2-geral-panel');
    expect(screen.queryByText('Próxima Prova')).toBeNull();
    expect(container.querySelector('.truncate')).toBeNull();
  });
});

describe('SmartInsightsBanner v2 — o «Dia da Prova» como secção plana com a linha da Carol', () => {
  it('título simples, a mensagem na linha da Carol (traço ciano) e os botões de sempre', () => {
    on();
    render(<SmartInsightsBanner data={{}} profile={{}} />);
    const box = screen.getByTestId('banner-insight-race_day_x');
    expect(box).toHaveClass('v2-geral-panel');
    expect(box.getAttribute('style')).toBeNull();
    expect(within(box).getByRole('heading', { name: 'Dia da Prova: Meia de Lisboa' })).toBeInTheDocument();
    const say = screen.getByTestId('banner-insight-say-race_day_x');
    expect(say).toHaveClass('v2-say');
    expect(within(say).getByText('Carol.')).toHaveClass('v2-who');
    expect(screen.getByTestId('banner-insight-talk-race_day_x')).toBeInTheDocument();
    expect(screen.getByTestId('banner-insight-understood-race_day_x')).toBeInTheDocument();
  });

  /* 20.ª crítica (área 5, P3 14): três avisos empilhados davam 9 ações antes de «As tuas áreas». No máximo um
     aberto; os outros só com o título, num botão que abre esse e recolhe o anterior. */
  it('no máximo um aviso aberto: o primeiro; tocar no título de outro abre-o e recolhe o primeiro', async () => {
    const { detectCoachInsights } = await import('../../utils/biEngine');
    const TRES = [
      { id: 'a1', severity: 'critical', title: 'Carga a subir', message: 'Abranda esta semana.', module: 'corrida' },
      { id: 'a2', severity: 'warning', title: 'Comes pouco', message: 'Come mais nos dias de treino.', module: 'nutricao' },
      { id: 'a3', severity: 'info', title: 'Sono curto', message: 'Deita-te mais cedo.', module: 'corpo' },
    ];
    detectCoachInsights.mockImplementation(() => TRES);
    try {
    on();
    render(<SmartInsightsBanner data={{}} profile={{}} maxItems={3} />);
    // Os três à vista, pelo título; só o primeiro com a fala e os botões.
    for (const t of ['Carga a subir', 'Comes pouco', 'Sono curto']) expect(screen.getByText(t)).toBeInTheDocument();
    expect(screen.getByTestId('banner-insight-say-a1')).toBeInTheDocument();
    expect(screen.queryByTestId('banner-insight-say-a2')).toBeNull();
    expect(screen.queryByTestId('banner-insight-talk-a3')).toBeNull();
    expect(screen.getAllByTestId(/^banner-insight-talk-/)).toHaveLength(1);
    const abrir = screen.getByRole('button', { name: 'Comes pouco' });
    expect(abrir).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(abrir);
    expect(screen.getByTestId('banner-insight-say-a2')).toBeInTheDocument();
    expect(screen.queryByTestId('banner-insight-say-a1')).toBeNull();
    expect(screen.getByRole('button', { name: 'Carga a subir' })).toHaveAttribute('aria-expanded', 'false');
    // O foco vai ao título aberto, e não cai no body.
    expect(document.activeElement).toHaveTextContent('Comes pouco');
    } finally { detectCoachInsights.mockImplementation(() => INSIGHTS); }
  });

  /* Bloco C, revisão, 7: um aviso grave que chega com um leve aberto abre-se e recolhe o leve; se ele abriu o leve
     com o grave à vista, fica a escolha dele. */
  it.each([
    ['o grave chega depois de ele abrir o leve: abre o grave', false, 'g1'],
    ['o contrário, ele abriu o leve com o grave à vista: fica o leve', true, 'l2'],
  ])('%s', async (_n, graveAntes, abertoEsperado) => {
    const { detectCoachInsights } = await import('../../utils/biEngine');
    const LEVE = [
      { id: 'l1', severity: 'info', title: 'Sono curto', message: 'Deita-te mais cedo.', module: 'corpo' },
      { id: 'l2', severity: 'info', title: 'Água a menos', message: 'Bebe mais.', module: 'corpo' },
    ];
    const GRAVE = { id: 'g1', severity: 'critical', title: 'Carga a subir', message: 'Abranda esta semana.', module: 'corrida' };
    detectCoachInsights.mockImplementation(() => (graveAntes ? [GRAVE, ...LEVE] : LEVE));
    try {
      on();
      const { rerender } = render(<SmartInsightsBanner data={{ v: 1 }} profile={{}} maxItems={3} />);
      fireEvent.click(screen.getByRole('button', { name: 'Água a menos' }));
      expect(screen.getByTestId('banner-insight-say-l2')).toBeInTheDocument();
      // Aberto com um toque, o foco vai ao título; com ele lá dentro o grave entra recolhido (Geral, curtos, 1). Aqui, sem o foco.
      act(() => document.activeElement?.blur());
      detectCoachInsights.mockImplementation(() => [GRAVE, ...LEVE]);
      rerender(<SmartInsightsBanner data={{ v: 2 }} profile={{}} maxItems={3} />);
      expect(screen.getByTestId(`banner-insight-say-${abertoEsperado}`)).toBeInTheDocument();
      expect(screen.getAllByTestId(/^banner-insight-say-/)).toHaveLength(1);
    } finally { detectCoachInsights.mockImplementation(() => INSIGHTS); }
  });

  it('o contrário: com um só aviso, fica aberto, sem botão no título', () => {
    on();
    render(<SmartInsightsBanner data={{}} profile={{}} maxItems={3} />);
    expect(screen.getByTestId('banner-insight-say-race_day_x')).toBeInTheDocument();
    expect(screen.queryByTestId('banner-insight-open-race_day_x')).toBeNull();
  });

  it('com o v2 desligado, o Warning de sempre', () => {
    render(<SmartInsightsBanner data={{}} profile={{}} />);
    expect(screen.queryByTestId('banner-insights-v2')).toBeNull();
    expect(screen.queryByTestId('banner-insight-say-race_day_x')).toBeNull();
    expect(screen.getByTestId('banner-insight-race_day_x').getAttribute('style')).toMatch(/tint-coach-bg/);
  });
});

describe('PillarSummaryCard v2', () => {
  it('o estado em texto com um ponto, sem pílula', () => {
    on();
    render(<PillarSummaryCard title="Ginásio" kpi="2" kpiUnit="sessões de força" badge={{ label: 'Alvo cumprido', color: 'green' }} subtitle={['Linha']} onClick={() => {}} />);
    const badge = screen.getByTestId('pillar-badge');
    expect(badge).toHaveTextContent('Alvo cumprido');
    expect(badge.className).not.toMatch(/rounded/);
    expect(badge.querySelector('.v2-dot')).not.toBeNull();
    expect(screen.getByText('Ginásio')).not.toHaveClass('uppercase');
  });
});

describe('O jargão na Evolução (3.ª crítica, 2026-11-30: a frase primeiro)', () => {
  it('no v2 a sigla ACWR sai do Geral (os pilares e a nota de hoje dizem «carga»); a v1 fica', () => {
    on();
    const v2 = renderOverview();
    expect(v2.container.textContent).not.toMatch(/ACWR/);
    v2.unmount();
    act(() => setDesignV2(false));
    const v1 = renderOverview();
    expect(v1.container.textContent).toMatch(/ACWR/);
  });

  it('o veredito do mosaico em palavras, pela régua das cores', () => {
    expect(pillarVerdict({ score: 80, hasData: true })).toBe('Está bem');
    expect(pillarVerdict({ score: 60, hasData: true })).toBe('Atenção');
    expect(pillarVerdict({ score: 40, hasData: true })).toBe('A corrigir');
    expect(pillarVerdict({ score: 0, hasData: false })).toBe('Sem dados');
    expect(PILLAR_QUESTION.acwr).toBe('Estás a correr mais do que o habitual?');
    expect(PILLAR_QUESTION.tactic).toBe('O treino chega para a prova?');
  });

  it('«Aulas e modalidades», com ou sem a chave do v2 (o ramo v1 saiu)', () => {
    on();
    const classes = { total: 0, byType: [], avgRpe: null, rpeCount: 0 };
    const a = render(<GymClassesCard classes={classes} />);
    expect(screen.getByRole('heading', { name: 'Aulas e modalidades' })).toBeInTheDocument();
    a.unmount();
    act(() => setDesignV2(false));
    render(<GymClassesCard classes={classes} />);
    expect(screen.getByRole('heading', { name: 'Aulas e modalidades' })).toBeInTheDocument();
    expect(screen.queryByText(/Aulas & Modalidades/)).toBeNull();
  });
});

