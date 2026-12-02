import React from 'react';
import { render, screen, act, fireEvent } from '@testing-library/react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/* 4.ª crítica do Design v2 (2026-12-01), P1 colorize (decisão do Rui: tinta neutra). O acento geral
   é a tinta; o ciano fica só para a Carol e para o foco; as ações da prova ficam a âmbar. */

vi.mock('../lib/supabase', () => ({
  supabase: {
    from: () => { throw new Error('sem rede nos testes'); },
    storage: { from: () => ({ createSignedUrl: (p) => Promise.resolve({ data: { signedUrl: `https://s/${p}` }, error: null }) }) },
  },
  invokeEdgeFunctionWithTimeout: vi.fn(),
}));

const { useAppStore } = await import('../store');
const { setDesignV2 } = await import('../utils/designV2');
const { default: RaceHubView } = await import('../components/Run/RaceHubView');
const { default: CarolWelcome } = await import('../components/Welcome/CarolWelcome');

const css = (f) => readFileSync(resolve(__dirname, f), 'utf8');
const V2 = css('v2.css');
const COMP = css('v2-components.css');
const rule = (src, sel) => {
  const i = src.indexOf(`${sel} {`);
  return i < 0 ? '' : src.slice(i, src.indexOf('}', i));
};

afterEach(() => act(() => setDesignV2(false)));

describe('Os tokens: a tinta como acento, o ciano da Carol e do foco', () => {
  it('--v2-acc é a tinta; --v2-carol e --v2-focus são o ciano; a pílula da navegação segue o acento', () => {
    expect(V2).toMatch(/--v2-acc: var\(--v2-ink\);/);
    expect(V2).toMatch(/--v2-acc-ink: var\(--v2-bg\);/);
    expect(V2).toMatch(/--v2-carol: var\(--coach\);/);
    expect(V2).toMatch(/--v2-focus: var\(--coach\);/);
    expect(V2).toMatch(/--grad-nav-pill: var\(--v2-acc\);/);
    expect(V2).not.toMatch(/--v2-acc: var\(--coach\)/);
  });

  it('nenhum contorno de foco usa o acento: todos são --v2-focus', () => {
    const all = ['v2.css', 'v2-components.css', 'v2-calendar.css', 'v2-geral.css', 'v2-registo.css', 'v2-runreg.css', 'v2-evolucao.css', 'v2-perfil.css', 'v2-card-run.css', 'v2-card-race.css'].map(css).join('\n');
    expect(all).not.toMatch(/outline: 2px solid var\(--v2-acc\)/);
  });

  it('o que é da Carol fica ciano: o filete, o nome, os rótulos das mensagens, as notas dela', () => {
    expect(rule(COMP, '.v2-say > i')).toMatch(/var\(--v2-carol\)/);
    expect(rule(COMP, '.v2-say .v2-who')).toMatch(/var\(--v2-carol\)/);
    expect(rule(COMP, '.v2-say-label')).toMatch(/var\(--v2-carol\)/);
    expect(rule(css('v2-perfil.css'), '.v2-perfil-carol-tag')).toMatch(/var\(--v2-carol\)/);
  });

  it('as ações da prova a âmbar; a subida nos parciais a tinta', () => {
    expect(COMP).toMatch(/\.v2-link-inline\.is-race, \.v2-act\.is-race \{ color: var\(--race\); \}/);
    expect(rule(COMP, '.v2-sp-wrap.is-up .v2-pace')).toMatch(/var\(--v2-ink\)/);
    expect(rule(COMP, '.v2-sp.is-up .v2-pace')).toMatch(/var\(--v2-ink\)/);
  });
});

describe('Nos ecrãs', () => {
  beforeEach(() => {
    window.localStorage.clear();
    useAppStore.setState({ session: { user: { id: 'u1' } }, profile: { id: 'u1' }, raceEvents: [], coachPlans: [], coachPlanItems: [], runs: [] });
  });

  it('o hub no dia da prova: a subida nos parciais tem o ícone (não só a cor)', async () => {
    act(() => setDesignV2(true));
    const hoje = new Date(); const iso = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`;
    const race = {
      id: 'r1', name: 'Meia', date: iso, distance_km: 10, race_type: 'estrada', race_priority: 'a', target_time: '50:00', target_time_seconds: 3000,
      status: 'agendada', location: 'Lisboa',
      web_info: { route_segments: [{ km_marker: 6.2, description: 'subida da Calçada da Ajuda', elevation: 'sobe' }] },
    };
    render(<RaceHubView race={race} runs={[]} profile={{ experience_level: 'medio' }} />);
    const splits = await screen.findByTestId('race-hub-v2-splits');
    const up = splits.querySelectorAll('[data-testid="race-hub-v2-split-up"]');
    expect(up.length).toBeGreaterThan(0);
    expect(up[0].closest('.v2-sp-wrap')).toHaveClass('is-up');
  });

  it('as boas-vindas: o troféu é âmbar no v2; o ícone do dia continua ciano; a v1 fica', () => {
    const base = { variant: 'manha', greeting: 'Bom dia.', lines: ['x'], cta: 'Começar o dia', race: false };
    act(() => setDesignV2(true));
    const a = render(<CarolWelcome welcome={{ ...base, chip: { label: 'Conquista', value: 'Bronze', icon: 'trophy' } }} now={new Date('2026-09-19T07:12:00+01:00')} onClose={() => {}} />);
    expect(screen.getByTestId('welcome-chip-icon').getAttribute('style')).toMatch(/#fbbf24|251, 191, 36/i);
    a.unmount();
    const b = render(<CarolWelcome welcome={{ ...base, chip: { label: 'Hoje', value: '8 km', icon: 'run' } }} now={new Date('2026-09-19T07:12:00+01:00')} onClose={() => {}} />);
    expect(screen.getByTestId('welcome-chip-icon').getAttribute('style')).toMatch(/#22d3ee|34, 211, 238/i);
    b.unmount();
    act(() => setDesignV2(false));
    render(<CarolWelcome welcome={{ ...base, chip: { label: 'Conquista', value: 'Bronze', icon: 'trophy' } }} now={new Date('2026-09-19T07:12:00+01:00')} onClose={() => {}} />);
    expect(screen.getByTestId('welcome-chip-icon').getAttribute('style')).toMatch(/#22d3ee|34, 211, 238/i);
  });
});
