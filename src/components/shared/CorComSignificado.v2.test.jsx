import React from 'react';
import { render, screen, act, within } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/* 3.ª crítica do Design v2 (2026-11-30), P2: a cor que perdeu significado. O ciano é da Carol, o
   laranja e o vermelho são dos avisos e do que apaga, a forma também diz o tipo no Calendário. Só
   no v2; a v1 fica como era. */

vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: () => ({
      update: () => ({ eq: () => Promise.resolve({ error: null }) }),
      select: () => ({ eq: () => ({ order: () => Object.assign(Promise.resolve({ data: [], error: null }), { limit: () => Promise.resolve({ data: [], error: null }) }) }) }),
    }),
    auth: { signOut: () => Promise.resolve({ error: null }) },
  },
}));
vi.mock('../../lib/push', () => ({
  ensurePushSubscription: () => Promise.resolve({ ok: true, error: null }),
  forgetPushSubscriptionOnThisDevice: () => Promise.resolve(),
}));
vi.mock('../../utils/useBadges', () => ({ default: () => ({ badges: [], pending: [], marcarVistos: () => {} }) }));

const { useAppStore } = await import('../../store');
const { setDesignV2 } = await import('../../utils/designV2');
const { default: CoachInsightButton } = await import('../BI/CoachInsightButton');
const { default: Perfil } = await import('../Perfil/Perfil');
const { default: CoachMemoryCard } = await import('../Perfil/CoachMemoryCard');
const { ToastProvider } = await import('./ToastProvider');

const css = (f) => readFileSync(resolve(__dirname, `../../styles/${f}`), 'utf8');
const ALERTA = { id: 'plano', severity: 'warning', title: 'O plano precisa de um ajuste', message: 'x' };

beforeEach(() => {
  window.localStorage.clear();
  useAppStore.setState({
    profile: { id: 'user-1', display_name: 'Atleta' },
    session: { user: { id: 'user-1', email: 'atleta@ironhealth.app' } },
    navGuard: null, activeTab: 'perfil',
    shoes: [], raceEvents: [], runs: [], coachPlans: [], coachPlanItems: [],
    coachNotes: [
      { id: 'n1', category: 'limitacao_fisica', note: 'Tenho epicondilite.', source: 'coach' },
      { id: 'n2', category: 'preferencia_alimentar', note: 'Não como marisco.', source: 'athlete' },
    ],
  });
});
afterEach(() => act(() => setDesignV2(false)));

describe('O chat: a bolha do atleta neutra', () => {
  it('no v2 a bolha do atleta é um painel neutro com o texto --v2-ink; o ciano fica para a Carol', () => {
    const rule = css('v2-chat.css').match(/\.v2-chat-msg\.is-me \{[^}]*\}/)[0];
    expect(rule).toMatch(/background: var\(--v2-rule\)/);
    expect(rule).toMatch(/color: var\(--v2-ink\)/);
    expect(rule).not.toMatch(/--coach/);
  });
});

describe('A aba da Carol', () => {
  it('v2, com um aviso: o rosto dela (sem o «!»), o número neutro e sem o pulso laranja', () => {
    act(() => setDesignV2(true));
    render(<CoachInsightButton alerts={[ALERTA]} insights={[]} onClick={() => {}} />);
    const aba = screen.getByTestId('coach-insight-button');
    expect(aba).toHaveAttribute('data-severity', 'warning');
    expect(aba.style.animation).toBe('none');
    expect(aba.querySelector('img, [data-part]')).not.toBeNull();
    const n = screen.getByTestId('coach-insight-count');
    expect(n).toHaveTextContent('1');
    expect(n.getAttribute('style')).toMatch(/var\(--v2-panel\)/);
    expect(n.getAttribute('style')).not.toMatch(/--warn|--danger/);
  });

  it('v1, com um aviso: o símbolo e a cor do aviso, como sempre', () => {
    render(<CoachInsightButton alerts={[ALERTA]} insights={[]} onClick={() => {}} />);
    const n = screen.getByTestId('coach-insight-count');
    expect(n.getAttribute('style')).toMatch(/--warn/);
  });
});

describe('O Perfil', () => {
  it('v2: «Terminar sessão» neutro; o vermelho fica para «Apagar a conta»', () => {
    act(() => setDesignV2(true));
    render(<ToastProvider><Perfil /></ToastProvider>);
    const sair = screen.getByTestId('perfil-sign-out');
    expect(sair).toHaveTextContent('Terminar sessão');
    expect(sair.className).not.toMatch(/danger/);
    expect(screen.getByRole('button', { name: 'Apagar a conta' }).className).toMatch(/danger/);
  });

  it('v1: «Terminar sessão» a vermelho, como sempre', () => {
    render(<ToastProvider><Perfil /></ToastProvider>);
    expect(screen.getByTestId('perfil-sign-out').className).toMatch(/--danger/);
  });

  it('a memória da Carol: no v2 sem cor no texto (cada nota diz quem a escreveu); na v1, «A azul…»', () => {
    act(() => setDesignV2(true));
    const v2 = render(<ToastProvider><CoachMemoryCard /></ToastProvider>);
    expect(v2.container.textContent).toMatch(/O que a Carol escreveu diz «registado pela Carol»/);
    expect(v2.container.textContent).not.toMatch(/A azul|a cinzento/);
    expect(screen.getAllByText('registado pela Carol').length).toBeGreaterThan(0);
    v2.unmount();
    act(() => setDesignV2(false));
    const v1 = render(<ToastProvider><CoachMemoryCard /></ToastProvider>);
    expect(v1.container.textContent).toMatch(/A azul o que a Carol escreveu/);
  });
});

describe('O Calendário: a forma também diz o tipo', () => {
  it('a prova é um losango e as outras marcas pontos cheios, com 6 px no mínimo', () => {
    const c = css('v2-calendar.css');
    expect(c).toMatch(/\.v2-cal-mark \{[^}]*width: 6px; height: 6px; border-radius: 50%;/);
    expect(c).toMatch(/\.v2-cal-mark\.is-prova \{[^}]*transform: rotate\(45deg\)/);
    expect(c).toMatch(/\.v2-cal-chip \.v2-cal-mark \{ width: 8px; height: 8px; \}/);
  });
});
