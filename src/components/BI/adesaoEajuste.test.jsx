import React from 'react';
import { render, screen, renderHook, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('../../lib/supabase', async (original) => ({ ...(await original()), invokeEdgeFunctionWithTimeout: vi.fn() }));
import { invokeEdgeFunctionWithTimeout } from '../../lib/supabase';
import { useAppStore } from '../../store';
import { todayISO, addDaysISO } from '../../lib/utils';
import { ToastProvider } from '../shared/ToastProvider';
import { detectPlanDivergence, markDivergenceHandled } from '../../utils/planDivergence';
import useCarolNotices from './useCarolNotices';
import SmartInsightsBanner from './SmartInsightsBanner';
import Coach from '../Coach/Coach';

/* Revisão da 9.ª crítica: os mesmos treinos falhados davam dois avisos, «O plano precisa de um ajuste»
   e «Baixa adesão ao plano», com conselhos diferentes. Com o ajuste ativo, só fala o ajuste. */
const today = todayISO();
const ha = (n) => addDaysISO(today, -n);
const ITEM = (n) => ({ id: `i${n}`, plan_id: 'p1', planned_date: ha(n), kind: 'corrida', training_type: 'continuo', status: 'pendente' });
const dados = (dias) => ({
  runs: [], gymSessions: [], meals: [], bodyAssessments: [], raceEvents: [], shoes: [],
  coachPlans: [{ id: 'p1', status: 'aceite', period_start: ha(20), period_end: addDaysISO(today, 20) }],
  coachPlanItems: dias.map(ITEM),
});
const NA_SEMANA = [2, 3, 4]; // o ajuste (7 dias) e a adesão (14 dias) veem os mesmos três
const ANTIGOS = [9, 10, 11]; // só a adesão os vê
const wrapper = ({ children }) => <ToastProvider>{children}</ToastProvider>;
const naCarol = () => renderHook(() => useCarolNotices(), { wrapper }).result.current;
const temAdesao = (r) => JSON.stringify(r.insights).includes('low_adherence');

beforeEach(() => {
  window.localStorage.clear();
  useAppStore.setState({
    session: { user: { id: 'user-1' } }, profile: { id: 'user-1' }, coachGoalProposals: [], coachMessages: [], dailyCheckins: [], coachNotes: [],
    insightStates: {}, insightSnoozes: {}, impressionShown: new Set(), impressionDismissed: new Set(), coachIntent: null,
    ...dados(NA_SEMANA),
  });
});

describe('um só aviso para os mesmos treinos', () => {
  it('nos avisos da Carol: com o ajuste, sem a adesão; só com faltas antigas, a adesão', () => {
    expect(temAdesao(naCarol())).toBe(false);
    useAppStore.setState(dados(ANTIGOS));
    expect(temAdesao(naCarol())).toBe(true);
  });

  it('no banner da Evolução: o mesmo', () => {
    const { unmount } = render(<SmartInsightsBanner data={dados(NA_SEMANA)} profile={{ id: 'user-1' }} />, { wrapper });
    expect(screen.queryByText('Baixa adesão ao plano')).toBeNull();
    unmount();
    render(<SmartInsightsBanner data={dados(ANTIGOS)} profile={{ id: 'user-1' }} />, { wrapper });
    expect(screen.getByText('Baixa adesão ao plano')).toBeInTheDocument();
  });

  it('depois de falar com a Carol sobre o ajuste, o conselho contrário não aparece no lugar dele', () => {
    markDivergenceHandled('user-1', detectPlanDivergence({ ...dados(NA_SEMANA), today }).signature);
    expect(temAdesao(naCarol())).toBe(false);
  });

  it.each([['com o ajuste ativo, não vai', NA_SEMANA, false], ['só com faltas antigas, vai', ANTIGOS, true]])('no contexto do chat: %s', async (_n, dias, esperado) => {
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
    invokeEdgeFunctionWithTimeout.mockReset().mockResolvedValue({ data: { model_message: { id: 'm1', content: 'Olá.' }, suggestions: [] }, error: null });
    useAppStore.setState({
      ...dados(dias),
      coachIntent: { kind: 'badge', badgeKey: 'escalada', badgeName: 'A Escalada', familia: 'acumulacao', pergunta: 'Explica-me o badge.', estado: 'empty' },
    });
    render(<Coach />, { wrapper });
    const corpo = () => invokeEdgeFunctionWithTimeout.mock.calls.map(([, o]) => (typeof o.body === 'string' ? JSON.parse(o.body) : o.body)).find((b) => b?.message === 'Explica-me o badge.');
    await waitFor(() => expect(corpo()).toBeTruthy());
    expect(corpo().activeInsights.some((i) => i.title === 'Baixa adesão ao plano')).toBe(esperado);
  });
});
