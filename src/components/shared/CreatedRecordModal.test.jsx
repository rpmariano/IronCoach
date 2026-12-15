import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react';
import { useAppStore } from '../../store';
import { supabase } from '../../lib/supabase';
import CreatedRecordModal from './CreatedRecordModal';

/* Regressão: CreatedRecordModal usava dismissedInterventions e
   dismissIntervention (ver linhas isDismissed/handleGoToChat) sem os
   desestruturar de useAppStore() — ReferenceError logo no render, sempre
   que newlyCreatedRecord tinha um record.id. Sem nenhum Error Boundary
   no topo da app (ver AppErrorBoundary), isto desmontava a app inteira:
   o atleta ficava com um ecrã completamente preto ao registar peso ou
   refeição por foto (finishCreateAndGoToCalendar → newlyCreatedRecord →
   este modal), tendo de fechar e reabrir a aplicação. */

const deleteRecordWithUndo = vi.hoisted(() => vi.fn());
vi.mock('../../utils/recordDeletion', () => ({ deleteRecordWithUndo }));
vi.mock('../../store', () => {
  const useAppStore = vi.fn();
  // O «Dispensar» lê o store no clique (CarolInterventionActions, #111): o mesmo valor do hook.
  useAppStore.getState = () => useAppStore();
  return { useAppStore };
});

vi.mock('../../lib/supabase', () => ({
  supabase: {
    from: vi.fn(() => ({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      single: vi.fn(() => Promise.resolve({ data: null, error: null })),
      delete: vi.fn().mockReturnThis(),
    })),
  },
}));

// Isola o teste da lógica interna de cada cartão — só interessa que
// CreatedRecordModal em si não rebente ao ler o store. Regista hideActions
// num atributo para confirmar que o modal pede ao cartão para esconder as
// suas próprias Ações (Editar/Eliminar) — ver descrição do bug em baixo.
vi.mock('../Run/RunCard', () => ({ default: (props) => <div data-testid="run-card" data-hide-actions={String(!!props.hideActions)} /> }));
vi.mock('../Gym/GymSessionCard', () => ({ default: (props) => <div data-testid="gym-card" data-hide-actions={String(!!props.hideActions)} /> }));
vi.mock('../Nutrition/MealCard', () => ({ default: (props) => <div data-testid="meal-card" data-hide-actions={String(!!props.hideActions)} /> }));
vi.mock('../Body/BodyAssessmentCard', () => ({ default: (props) => <div data-testid="body-card" data-hide-actions={String(!!props.hideActions)} /> }));

function mockStore(overrides = {}) {
  useAppStore.mockReturnValue({
    newlyCreatedRecord: null,
    clearNewlyCreatedRecord: vi.fn(),
    profile: { id: 'user-1' },
    setProfile: vi.fn(),
    setActiveTab: vi.fn(() => true),
    setCoachIntent: vi.fn(),
    setSelectedDate: vi.fn(),
    dismissedInterventions: {},
    dismissIntervention: vi.fn(),
    loadInitialData: vi.fn(() => Promise.resolve()),
    ...overrides,
  });
}

describe('CreatedRecordModal', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('não rebenta ao mostrar uma avaliação corporal recém-criada (registo por foto)', () => {
    mockStore({
      newlyCreatedRecord: { type: 'body', record: { id: 'a1', date: '2026-08-24', weight_kg: 79.2 } },
    });
    expect(() => render(<CreatedRecordModal />)).not.toThrow();
    expect(screen.getByTestId('body-card')).toBeInTheDocument();
  });

  it('não rebenta ao mostrar uma refeição recém-criada (registo por foto)', () => {
    mockStore({
      newlyCreatedRecord: { type: 'meal', record: { id: 'm1', date: '2026-08-24' } },
    });
    expect(() => render(<CreatedRecordModal />)).not.toThrow();
    expect(screen.getByTestId('meal-card')).toBeInTheDocument();
  });

  // O «Registo Guardado» fica até o atleta o dispensar (pedido do Rui, 2026-10-25):
  // nada o fecha sozinho, por mais tempo que passe.
  it('nada fecha o aviso de registo guardado sozinho: passam 5 minutos e continua lá', () => {
    vi.useFakeTimers();
    try {
      const clearNewlyCreatedRecord = vi.fn();
      mockStore({ newlyCreatedRecord: { type: 'run', record: { id: 'r1', date: '2026-10-25' } }, clearNewlyCreatedRecord });
      render(<CreatedRecordModal />);
      expect(screen.getByText('O teu registo foi analisado e guardado com sucesso.')).toBeInTheDocument();
      act(() => { vi.advanceTimersByTime(5 * 60 * 1000); });
      expect(screen.getByText('O teu registo foi analisado e guardado com sucesso.')).toBeInTheDocument();
      expect(clearNewlyCreatedRecord).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('devolve null sem registo novo', () => {
    mockStore({ newlyCreatedRecord: null });
    const { container } = render(<CreatedRecordModal />);
    expect(container).toBeEmptyDOMElement();
  });

  /* Pedido do utilizador (2026-09-01): o "Eliminar avaliação" do cartão de
     pré-visualização era um botão só de decoração — o wrapper
     pointer-events-none do preview desativa-o — e vivia isolado lá em
     cima, longe de "Fechar" (rodapé à parte).

     Desde 2026-10-05 sair era só o X do cabeçalho; o bug #78 (2026-10-20)
     voltou a pôr o "Fechar" no rodapé, com o "Eliminar" discreto por baixo.

     Havia um terceiro, "Atualizar registo" — saiu (2026-09-21): "acabamos
     de o submeter, atualização só se for ver o detalhe". Editar continua
     possível a partir do cartão do dia no Calendário. */
  describe('Fechar (o X) e Eliminar', () => {
    // Bug #78 (2026-10-20): o "Fechar" volta ao rodapé de TODAS as análises
    // (corrida, ginásio, refeição, corpo) — o "Eliminar" era o único botão e
    // chamava a atenção a mais. O X do cabeçalho continua a sair também.
    it.each(['body', 'run', 'gym', 'meal'])('%s: o rodapé tem "Fechar" e o "Eliminar" discreto; o X também sai', async (type) => {
      const clearNewlyCreatedRecord = vi.fn();
      mockStore({
        newlyCreatedRecord: { type, record: { id: 'a1', date: '2026-08-24', weight_kg: 79.2, meal_items: [] } },
        clearNewlyCreatedRecord,
      });
      render(<CreatedRecordModal />);

      const botao = screen.getByTestId('created-record-close');
      expect(botao).toHaveTextContent('Fechar');
      const eliminar = screen.getByRole('button', { name: /^Eliminar$/i });
      // O "Eliminar" vem DEPOIS do "Fechar" e não é o botão de contorno de antes.
      expect(botao.compareDocumentPosition(eliminar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(eliminar.className).not.toMatch(/border/);

      fireEvent.click(botao);
      await waitFor(() => expect(clearNewlyCreatedRecord).toHaveBeenCalled());
    });

    it('o X do cabeçalho continua a fechar', async () => {
      const clearNewlyCreatedRecord = vi.fn();
      mockStore({
        newlyCreatedRecord: { type: 'body', record: { id: 'a1', date: '2026-08-24', weight_kg: 79.2 } },
        clearNewlyCreatedRecord,
      });
      render(<CreatedRecordModal />);
      const x = screen.getAllByRole('button', { name: 'Fechar' }).find((b) => b.textContent !== 'Fechar');
      fireEvent.click(x);
      await waitFor(() => expect(clearNewlyCreatedRecord).toHaveBeenCalled());
    });

    it('refeição com alimentos: "Guardar como refeição" aparece na análise; sem alimentos ou noutro tipo não', () => {
      const refeicao = { id: 'm1', date: '2026-10-20', meal_type: 'almoco', meal_items: [{ id: 'i1', name: 'Arroz', quantity_grams: 150 }] };
      mockStore({ newlyCreatedRecord: { type: 'meal', record: refeicao } });
      const { unmount } = render(<CreatedRecordModal />);
      expect(screen.getByRole('button', { name: /Guardar como refeição/ })).toBeInTheDocument();
      unmount();

      mockStore({ newlyCreatedRecord: { type: 'meal', record: { ...refeicao, meal_items: [] } } });
      const second = render(<CreatedRecordModal />);
      expect(screen.queryByRole('button', { name: /Guardar como refeição/ })).not.toBeInTheDocument();
      second.unmount();

      mockStore({ newlyCreatedRecord: { type: 'run', record: { id: 'r1', date: '2026-10-20', meal_items: [{ name: 'x' }] } } });
      render(<CreatedRecordModal />);
      expect(screen.queryByRole('button', { name: /Guardar como refeição/ })).not.toBeInTheDocument();
    });

    it('não mostra "Atualizar registo" — o registo acabou de ser submetido, não há nada por atualizar ainda', () => {
      mockStore({
        newlyCreatedRecord: { type: 'body', record: { id: 'a1', date: '2026-08-24', weight_kg: 79.2 } },
      });
      render(<CreatedRecordModal />);
      expect(screen.queryByRole('button', { name: /Atualizar registo/i })).not.toBeInTheDocument();
    });

    it('pede ao cartão de pré-visualização para esconder as suas próprias Ações (Editar/Eliminar) — evita um "Eliminar" duplicado e inerte', () => {
      mockStore({
        newlyCreatedRecord: { type: 'body', record: { id: 'a1', date: '2026-08-24', weight_kg: 79.2 } },
      });
      render(<CreatedRecordModal />);
      expect(screen.getByTestId('body-card')).toHaveAttribute('data-hide-actions', 'true');
    });

    it('clicar em "Eliminar" abre a confirmação; "Cancelar" não elimina nada', async () => {
      mockStore({
        newlyCreatedRecord: { type: 'body', record: { id: 'a1', date: '2026-08-24', weight_kg: 79.2 } },
      });
      render(<CreatedRecordModal />);

      fireEvent.click(screen.getByRole('button', { name: /^Eliminar$/i }));

      // Duas modais abertas ao mesmo tempo — "Registo Guardado" (a de
      // fora) e a confirmação de eliminação (aninhada) — ambas com
      // role="dialog" (o id do título é de cada uma desde a 17.ª crítica), e
      // desambigua pelo conteúdo em vez do accessible name computado.
      const dialog = await waitFor(() => {
        const found = screen.getAllByRole('dialog').find((d) => within(d).queryByText(/^Eliminar (avaliação|treino)\?$/i));
        expect(found).toBeTruthy();
        return found;
      });
      expect(within(dialog).getByText(/A avaliação sai do histórico/i)).toBeInTheDocument();

      fireEvent.click(within(dialog).getByRole('button', { name: /Cancelar/i }));

      await waitFor(() => expect(screen.queryByText(/^Eliminar (avaliação|treino)\?$/i)).not.toBeInTheDocument());
      expect(supabase.from).not.toHaveBeenCalledWith('body_assessments');
    });

    it('confirmar a eliminação passa o registo certo por tipo ao «Anular» e fecha o modal', async () => {
      const clearNewlyCreatedRecord = vi.fn();
      mockStore({
        newlyCreatedRecord: { type: 'gym', record: { id: 'g1', date: '2026-08-24' } },
        clearNewlyCreatedRecord,
      });
      render(<CreatedRecordModal />);

      fireEvent.click(screen.getByRole('button', { name: /^Eliminar$/i }));
      const dialog = await waitFor(() => {
        const found = screen.getAllByRole('dialog').find((d) => within(d).queryByText(/^Eliminar (avaliação|treino)\?$/i));
        expect(found).toBeTruthy();
        return found;
      });
      // O botão do diálogo diz o que apaga (lote 2): é um treino.
      fireEvent.click(within(dialog).getByRole('button', { name: 'Eliminar treino' }));

      await waitFor(() => expect(clearNewlyCreatedRecord).toHaveBeenCalled());
      expect(deleteRecordWithUndo).toHaveBeenCalledWith('gym', expect.objectContaining({ id: 'g1' }), expect.any(Function));
      expect(supabase.from).not.toHaveBeenCalledWith('workout_sessions');
    });
  });

  /* Convenção única dos botões da Carol (2026-10-05): a intervenção só
     aparece quando é DESTE registo, "Falar com a Carol" não dispensa e
     "Dispensar" grava a dispensa com a chave única do tipo. */
  describe('a intervenção da Carol neste registo', () => {
    const corrida = (over = {}) => ({ id: 'r1', date: '2026-10-05', name: 'Rodagem', coach_notes: 'Corrida dura. Vamos adaptar o plano para a semana.', ...over });

    it('aparece com "Falar com a Carol" em cima e "Dispensar" por baixo', () => {
      mockStore({ newlyCreatedRecord: { type: 'run', record: corrida() } });
      render(<CreatedRecordModal />);
      const falar = screen.getByRole('button', { name: 'Falar com a Carol' });
      const dispensar = screen.getByRole('button', { name: 'Dispensar este aviso' });
      expect(dispensar).toHaveTextContent('Dispensar');
      expect(falar.compareDocumentPosition(dispensar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(falar.querySelector('svg.lucide-message-circle')).not.toBeNull();
    });

    it('não aparece por uma intervenção do perfil que não é deste registo', () => {
      mockStore({
        newlyCreatedRecord: { type: 'run', record: corrida({ coach_notes: 'Boa corrida.' }) },
        profile: { id: 'user-1', coach_intervention_status: 'needed', coach_intervention_reason: 'Carga alta esta semana' },
      });
      render(<CreatedRecordModal />);
      expect(screen.queryByRole('button', { name: 'Falar com a Carol' })).not.toBeInTheDocument();
    });

    it('aparece pela marca que a análise deste registo devolveu, com o motivo do perfil', () => {
      const setCoachIntent = vi.fn();
      mockStore({
        newlyCreatedRecord: { type: 'meal', record: { id: 'm1', date: '2026-10-05', intervention_needed: true, coach_notes: 'Pouca proteína.' } },
        profile: { id: 'user-1', coach_intervention_status: 'needed', coach_intervention_reason: 'Proteína abaixo do plano' },
        setCoachIntent,
      });
      render(<CreatedRecordModal />);
      fireEvent.click(screen.getByRole('button', { name: 'Falar com a Carol' }));
      expect(setCoachIntent).toHaveBeenCalledWith(expect.objectContaining({
        kind: 'proactive_intervention', recordType: 'meal', recordId: 'm1', reason: 'Proteína abaixo do plano',
      }));
    });

    it('"Falar com a Carol" leva o registo ao chat e fecha — sem dispensar', () => {
      const dismissIntervention = vi.fn();
      const setCoachIntent = vi.fn();
      const setActiveTab = vi.fn(() => true);
      const clearNewlyCreatedRecord = vi.fn();
      mockStore({ newlyCreatedRecord: { type: 'run', record: corrida() }, dismissIntervention, setCoachIntent, setActiveTab, clearNewlyCreatedRecord });
      render(<CreatedRecordModal />);
      fireEvent.click(screen.getByRole('button', { name: 'Falar com a Carol' }));
      expect(setCoachIntent).toHaveBeenCalledWith(expect.objectContaining({ kind: 'proactive_intervention', recordType: 'run', recordId: 'r1' }));
      expect(setActiveTab).toHaveBeenCalledWith('coach');
      expect(clearNewlyCreatedRecord).toHaveBeenCalled();
      expect(dismissIntervention).not.toHaveBeenCalled();
    });

    it('"Dispensar" grava a dispensa com a chave única do tipo e não muda de separador', () => {
      const dismissIntervention = vi.fn();
      const setActiveTab = vi.fn(() => true);
      const record = corrida({ ai_analysis: 'outro texto' });
      mockStore({ newlyCreatedRecord: { type: 'run', record }, dismissIntervention, setActiveTab });
      render(<CreatedRecordModal />);
      fireEvent.click(screen.getByRole('button', { name: 'Dispensar este aviso' }));
      expect(dismissIntervention).toHaveBeenCalledWith('r1', record.coach_notes);
      expect(setActiveTab).not.toHaveBeenCalled();
    });

    it('já dispensada (pela chave única ou pela marca antiga) não aparece', () => {
      mockStore({ newlyCreatedRecord: { type: 'run', record: corrida() }, dismissedInterventions: { r1: 'dismissed' } });
      const { unmount } = render(<CreatedRecordModal />);
      expect(screen.queryByRole('button', { name: 'Falar com a Carol' })).not.toBeInTheDocument();
      unmount();
      mockStore({ newlyCreatedRecord: { type: 'run', record: corrida() }, dismissedInterventions: { r1: corrida().coach_notes } });
      render(<CreatedRecordModal />);
      expect(screen.queryByRole('button', { name: 'Falar com a Carol' })).not.toBeInTheDocument();
    });
  });
});
