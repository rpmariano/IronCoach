import React from 'react';
import { render, screen, act, fireEvent } from '@testing-library/react';
import { describe, it, expect, afterEach, vi, onTestFinished } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setDesignV2 } from '../../utils/designV2';
import SubNav from './SubNav';
import { calculateRaceTrainingPlan } from '../../utils/racePlanEngine';
import RaceAgendaCardV2 from '../Run/RaceAgendaCardV2';
import { useAppStore } from '../../store';

/* 4.ª crítica do Design v2: os menores (o SubNav a 12 px, «Abrir a prova» no cartão do Calendário e
   o «Eliminar prova» dentro de «Ver tudo», o separador atual do cabeçalho com estado à vista). */
afterEach(() => act(() => setDesignV2(false)));

const ITEMS = [{ key: 'a', label: 'Pessoal', tone: 'run' }, { key: 'b', label: 'Metas', tone: 'run' }];

describe('O SubNav do Perfil', () => {
  it('a 12 px no v2; 11 na v1', () => {
    act(() => setDesignV2(true));
    const a = render(<SubNav items={ITEMS} activeIndex={0} onChange={() => {}} />);
    expect(screen.getByRole('button', { name: /Pessoal/ }).style.fontSize).toBe('12px');
    a.unmount();
    act(() => setDesignV2(false));
    render(<SubNav items={ITEMS} activeIndex={0} onChange={() => {}} />);
    expect(screen.getByRole('button', { name: /Pessoal/ }).style.fontSize).toBe('11px');
  });
});

describe('O cartão da prova no Calendário', () => {
  const ev = { id: 'r1', name: 'Meia', date: '2027-03-21', distance_km: 21.1, race_type: 'estrada', race_priority: 'a', status: 'agendada' };
  it('«Abrir a prova» por extenso, âmbar e com 44 px; «Eliminar prova» só dentro de «Ver tudo»', () => {
    // O relógio parado longe da prova (21 mar 2027): a véspera e o dia mudariam o cartão.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 1, 12, 0, 0));
    onTestFinished(() => vi.useRealTimers());
    useAppStore.setState({ raceEvents: [], runs: [], profile: { id: 'u1' } });
    act(() => setDesignV2(true));
    const plan = calculateRaceTrainingPlan({ race: ev, profile: { experience_level: 'medio' }, runs: [] });
    const onDelete = vi.fn();
    render(<RaceAgendaCardV2 ev={ev} plan={plan} raceRun={null} done={false} isPast={false} canRegister={false} raceDayReached={false} dateLabel="21 mar" onEdit={vi.fn()} onToggleStatus={vi.fn()} onDelete={onDelete} onRegisterRace={vi.fn()} />);
    const abrir = screen.getByRole('button', { name: 'Abrir a prova' });
    expect(abrir).toHaveClass('v2-act', 'is-race');
    expect(abrir.style.minWidth).toBe('44px');
    expect(screen.queryByRole('button', { name: 'Prova' })).toBeNull();
    // Fora da linha de ações: escondido até «Ver tudo».
    const apagar = screen.getByTestId('race-agenda-v2-delete');
    expect(apagar.closest('[hidden]')).not.toBeNull();
    fireEvent.click(screen.getByTestId('race-agenda-v2-more'));
    expect(apagar.closest('[hidden]')).toBeNull();
    fireEvent.click(apagar);
    expect(onDelete).toHaveBeenCalledWith('r1');
  });
});

describe('O cabeçalho', () => {
  it('o separador atual tem estado à vista: uma regra mais específica, com fundo', () => {
    const v2 = readFileSync(resolve(__dirname, '../../styles/v2.css'), 'utf8');
    expect(v2).toMatch(/header\[data-app-header\] button\[aria-label\]\[aria-current="page"\]:not\(\[aria-label\^="IronCoach"\]\) \{[^}]*background: var\(--v2-rule\) !important;/);
  });
});

describe('As Leituras: o aviso a laranja, não vermelho (v2)', () => {
  it('um aviso crítico pinta-se com --warn no v2; com --danger na v1', async () => {
    const { default: CoachInsightModal } = await import('../BI/CoachInsightModal');
    const { ToastProvider } = await import('./ToastProvider');
    const alerta = [{ id: 'reds', severity: 'critical', title: 'RED-S', message: 'Come mais.', onTalk: () => {} }];
    act(() => setDesignV2(true));
    const a = render(<ToastProvider><CoachInsightModal alerts={alerta} onClose={() => {}} /></ToastProvider>);
    expect(screen.getByTestId('carol-alert-reds').getAttribute('style')).toMatch(/warn/);
    expect(screen.getByTestId('carol-alert-reds').getAttribute('style')).not.toMatch(/danger/);
    a.unmount();
    act(() => setDesignV2(false));
    render(<ToastProvider><CoachInsightModal alerts={alerta} onClose={() => {}} /></ToastProvider>);
    expect(screen.getByTestId('carol-alert-reds').getAttribute('style')).toMatch(/danger/);
  });
});

describe('As Leituras: o crítico distingue-se do aviso (revisão)', () => {
  it('v2: crítico com o anel e «Importante!» à frente; o aviso sem eles', async () => {
    const { default: CoachInsightModal } = await import('../BI/CoachInsightModal');
    const { ToastProvider } = await import('./ToastProvider');
    act(() => setDesignV2(true));
    render(<ToastProvider><CoachInsightModal alerts={[
      { id: 'reds', severity: 'critical', title: 'RED-S', message: 'Come mais.', onTalk: () => {} },
      { id: 'plano', severity: 'warning', title: 'O plano', message: 'Ajusta.', onTalk: () => {} },
    ]} onClose={() => {}} /></ToastProvider>);
    const critico = screen.getByTestId('carol-alert-reds');
    expect(critico).toHaveAttribute('data-critical', 'true');
    expect(critico.style.border).toMatch(/^2px solid/);
    expect(critico).toHaveTextContent(/Importante! RED-S/);
    const aviso = screen.getByTestId('carol-alert-plano');
    expect(aviso).not.toHaveAttribute('data-critical');
    expect(aviso.style.border).toMatch(/^1px solid/);
    expect(aviso.textContent).not.toMatch(/Importante/);
  });
});

