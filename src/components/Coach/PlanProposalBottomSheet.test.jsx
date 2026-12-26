import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import PlanProposalBottomSheet from './PlanProposalBottomSheet';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

describe('PlanProposalBottomSheet', () => {
  const mockPlan = {
    id: 'plan-1',
    period_start: '2026-08-15',
    period_end: '2026-08-20',
    summary: 'Plano de corrida de 5 dias focado em ritmo fácil.',
  };

  const mockItems = [
    { id: 'item-1', plan_id: 'plan-1', planned_date: '2026-08-15', kind: 'corrida', training_type: 'continuo', target_distance_km: 5, status: 'pendente' },
    { id: 'item-2', plan_id: 'plan-1', planned_date: '2026-08-16', kind: 'ginasio', categories: ['Core'], target_duration_min: 30, status: 'pendente' },
  ];

  const mockGoalProposal = {
    id: 'goal-1',
    goals: { calorie_goal: 2200, protein_goal: 170 },
    rationale: 'Aumento aeróbico',
  };

  const mockProfile = {
    calorie_goal: 2000,
    protein_goal: 150,
  };

  // 19.ª crítica, P2: «71.5 kg», «2650» e «Peso alvo».
  it('os números da proposta de objetivos vão à portuguesa, e «Peso-alvo» com hífen', () => {
    render(<PlanProposalBottomSheet plan={null} items={[]} goalProposal={{ id: 'g', goals: { goal_weight_kg: 71.5, calorie_goal: 2650 } }}
      profile={{ goal_weight_kg: 74, calorie_goal: 2400 }} onRespondGoal={() => {}} onClose={() => {}} />);
    expect(screen.getByText('Peso-alvo')).toBeInTheDocument();
    expect(screen.getByText(/71,5 kg/)).toBeInTheDocument();
    expect(screen.getByText(/2 650 kcal\/dia/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/71\.5|2650/);
  });

  // 20.ª crítica, P2: «Aceitar plano» ficava igual durante a resposta, e um segundo toque enviava outro pedido.
  it('«Aceitar plano» diz «A guardar…» e só envia um pedido; acabado, volta', async () => {
    let soltar;
    const onRespondPlan = vi.fn(() => new Promise((r) => { soltar = r; }));
    render(<PlanProposalBottomSheet plan={mockPlan} items={mockItems} onRespondPlan={onRespondPlan} onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /Aceitar plano/ }));
    const aGuardar = await screen.findByRole('button', { name: 'A guardar…' });
    expect(aGuardar).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('button', { name: 'Recusar plano' })).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(aGuardar);
    fireEvent.click(screen.getByRole('button', { name: 'Recusar plano' }));
    expect(onRespondPlan).toHaveBeenCalledTimes(1);
    expect(onRespondPlan).toHaveBeenCalledWith('plan-1', true);
    soltar();
    expect(await screen.findByRole('button', { name: /Aceitar plano/ })).not.toHaveAttribute('aria-busy');
    expect(screen.getByRole('button', { name: 'Recusar plano' })).not.toHaveAttribute('aria-disabled');
  });

  // Revisão do bloco B, D: com o StrictMode, o desmontar de ensaio deixava a folha a julgar-se desmontada.
  it('com o StrictMode, acabado o pedido, o botão volta', async () => {
    let soltar;
    const onRespondPlan = vi.fn(() => new Promise((r) => { soltar = r; }));
    render(<React.StrictMode><PlanProposalBottomSheet plan={mockPlan} items={mockItems} onRespondPlan={onRespondPlan} onClose={() => {}} /></React.StrictMode>);
    fireEvent.click(screen.getByRole('button', { name: /Aceitar plano/ }));
    await screen.findByRole('button', { name: 'A guardar…' });
    soltar();
    expect(await screen.findByRole('button', { name: /Aceitar plano/ })).not.toHaveAttribute('aria-busy');
  });

  // Revisão do bloco B, D: travados mas iguais aos outros: o .v2-fol-btn não tinha estilo para aria-disabled.
  it('os botões da folha travados (aria-disabled) veem-se travados', () => {
    const css = readFileSync(resolve(__dirname, '../../styles/v2-components.css'), 'utf8');
    expect(css).toMatch(/\.v2-fol-btn\[aria-disabled="true"\][^{]*\{ opacity: \.5;/);
  });

  it('com o pedido vindo de fora (busy), mostra «A guardar…» e não chama de novo', () => {
    const onRespondPlan = vi.fn();
    render(<PlanProposalBottomSheet plan={mockPlan} items={mockItems} onRespondPlan={onRespondPlan} onClose={() => {}} busy={{ kind: 'plan', accept: true }} />);
    fireEvent.click(screen.getByRole('button', { name: 'A guardar…' }));
    expect(onRespondPlan).not.toHaveBeenCalled();
  });

  it('nos objetivos, o mesmo: «Recusar objetivos» diz «A guardar…» e não repete', async () => {
    let soltar;
    const onRespondGoal = vi.fn(() => new Promise((r) => { soltar = r; }));
    render(<PlanProposalBottomSheet plan={null} items={[]} goalProposal={mockGoalProposal} profile={mockProfile} onRespondGoal={onRespondGoal} onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Recusar objetivos' }));
    fireEvent.click(await screen.findByRole('button', { name: 'A guardar…' }));
    fireEvent.click(screen.getByRole('button', { name: /Aceitar objetivos/ }));
    expect(onRespondGoal).toHaveBeenCalledTimes(1);
    expect(onRespondGoal).toHaveBeenCalledWith('goal-1', false);
    soltar();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Recusar objetivos' })).not.toHaveAttribute('aria-busy'));
  });

  it('não renderiza nada se não houver nem plano nem proposta de objetivos', () => {
    const { container } = render(<PlanProposalBottomSheet plan={null} goalProposal={null} items={[]} onClose={() => {}} />);
    expect(container.firstChild).toBeNull();
  });

  // Singular aprovado pelo Rui (2026-12-24): a parte seguinte com um só dia.
  it('a parte seguinte com um só dia: «Aceitar e ver o próximo dia»; com mais, «próximos N dias»', () => {
    const { unmount } = render(<PlanProposalBottomSheet plan={mockPlan} items={mockItems} partInfo={{ index: 0, total: 2, last: false, nextDays: 1 }} onRespondPlan={() => {}} onClose={() => {}} />);
    expect(screen.getByRole('button', { name: 'Aceitar e ver o próximo dia' })).toBeInTheDocument();
    unmount();
    render(<PlanProposalBottomSheet plan={mockPlan} items={mockItems} partInfo={{ index: 0, total: 2, last: false, nextDays: 3 }} onRespondPlan={() => {}} onClose={() => {}} />);
    expect(screen.getByRole('button', { name: 'Aceitar e ver próximos 3 dias' })).toBeInTheDocument();
  });

  it('renderiza proposta de plano com botão de aceitar plano', () => {
    render(<PlanProposalBottomSheet plan={mockPlan} items={mockItems} onRespondPlan={() => {}} onClose={() => {}} />);
    expect(screen.getByText('Nova proposta de plano')).toBeInTheDocument();
    expect(screen.getByText(/Período: 15 a 20 ago/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Aceitar plano/i })).toBeInTheDocument();
  });

  it('anéis de macros de uma sugestão alimentar sem meal_macros usam as metas reais do perfil, não os defaults (regressão: profile não chegava ao PlanDayCard)', () => {
    const itemWithLegacyMeal = {
      id: 'item-meal',
      plan_id: 'plan-1',
      planned_date: '2026-08-15',
      kind: 'corrida',
      training_type: 'continuo',
      target_distance_km: 5,
      status: 'pendente',
      meal_suggestion: 'Foca-te em hidratos antes do treino.',
      // sem meal_macros: sugestão antiga ou validação de macros da Gemini falhou
    };
    const profileWithCustomGoals = {
      calorie_goal: 2600,
      protein_goal: 180,
      carbs_goal: 260,
      fat_goal: 95,
    };

    render(
      <PlanProposalBottomSheet
        plan={mockPlan}
        items={[itemWithLegacyMeal]}
        profile={profileWithCustomGoals}
        onRespondPlan={() => {}}
        onClose={() => {}}
      />
    );

    // O cartão do dia começa fechado — expande para revelar a sugestão alimentar.
    fireEvent.click(screen.getByRole('button', { name: 'Ver detalhes do dia 1' }));

    expect(screen.getByText('180')).toBeInTheDocument(); // proteína real do perfil
    expect(screen.getByText('2600')).toBeInTheDocument(); // calorias reais do perfil
    expect(screen.queryByText('150')).not.toBeInTheDocument(); // DEFAULT_PROTEIN_GOAL não deve aparecer
    expect(screen.queryByText('2000')).not.toBeInTheDocument(); // DEFAULT_CALORIE_GOAL não deve aparecer
  });

  it('fecha o modal com animação ao clicar no botão de cruz (X)', async () => {
    const onClose = vi.fn();
    render(<PlanProposalBottomSheet plan={mockPlan} items={mockItems} onClose={onClose} />);

    const closeBtn = screen.getByRole('button', { name: 'Fechar' });
    expect(closeBtn).toBeInTheDocument();
    fireEvent.click(closeBtn);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('fecha o modal com animação ao clicar na pega de arrasto', async () => {
    const onClose = vi.fn();
    render(<PlanProposalBottomSheet plan={mockPlan} items={mockItems} onClose={onClose} />);

    const handles = screen.getAllByTitle('Toca para fechar persiana');
    fireEvent.click(handles[0]);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('renderiza proposta de objetivos com botão de aceitar objetivos', () => {
    render(<PlanProposalBottomSheet goalProposal={mockGoalProposal} profile={mockProfile} onRespondGoal={() => {}} onClose={() => {}} />);
    expect(screen.getByText('Proposta de objetivos')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Aceitar objetivos/i })).toBeInTheDocument();
  });

  it('mostra plano e objetivos juntos na mesma persiana quando ambos estão pendentes', () => {
    render(
      <PlanProposalBottomSheet
        plan={mockPlan}
        items={mockItems}
        onRespondPlan={() => {}}
        goalProposal={mockGoalProposal}
        profile={mockProfile}
        onRespondGoal={() => {}}
        onClose={() => {}}
      />
    );
    expect(screen.getByText('Propostas da Carol')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Aceitar objetivos/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Aceitar plano/i })).toBeInTheDocument();
    // 2026-10-05: os dois "Aceitar" com o mesmo estilo (o botão da Carol;
    // no v2, o ciano liso, sem gradiente) e os dois "Recusar" iguais, cada
    // um a dizer o que recusa.
    const aceitarPlano = screen.getByRole('button', { name: /Aceitar plano/i });
    const aceitarObjetivos = screen.getByRole('button', { name: /Aceitar objetivos/i });
    expect(aceitarPlano).toHaveClass('v2-fol-btn', 'is-coach');
    expect(aceitarPlano.className).toBe(aceitarObjetivos.className);
    expect(aceitarPlano.getAttribute('style') || '').not.toMatch(/grad/);
    const recusarObjetivos = screen.getByRole('button', { name: 'Recusar objetivos' });
    const recusarPlano = screen.getByRole('button', { name: 'Recusar plano' });
    expect(recusarPlano.className).toBe(recusarObjetivos.className);
    // Secções planas: nenhuma caixa com contorno à volta das propostas.
    expect(screen.getByTestId('goal-proposal-section').className).not.toMatch(/border|rounded/);
    expect(screen.getByTestId('plan-proposal-section').className).not.toMatch(/border|rounded/);
    // Os dias (PlanDayCard) vivem na lista plana da folha (v2-folhas.css tira-lhes o contorno).
    const dia = screen.getByRole('button', { name: 'Ver detalhes do dia 1' }).closest('.wpc-day-card');
    expect(dia.closest('.v2-fol-days')).not.toBeNull();
  });

  it('responder aos objetivos não invoca onRespondPlan nem fecha a persiana inteira', () => {
    const onRespondGoal = vi.fn();
    const onRespondPlan = vi.fn();
    const onClose = vi.fn();
    render(
      <PlanProposalBottomSheet
        plan={mockPlan}
        items={mockItems}
        onRespondPlan={onRespondPlan}
        goalProposal={mockGoalProposal}
        profile={mockProfile}
        onRespondGoal={onRespondGoal}
        onClose={onClose}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: /Aceitar objetivos/i }));
    expect(onRespondGoal).toHaveBeenCalledWith('goal-1', true);
    expect(onRespondPlan).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });
});

/* Bug relatado 2026-09-21: "O título refere 69 dias e 8 corridas, a que se
   refere?" — a persiana nunca dizia a que PROVA o plano se destinava.
   plan.period_end é sempre o dia da prova, quando há uma vinculada
   (coach-chat, runProposeTrainingPlan): um atleta com mais do que uma prova
   agendada não tinha como saber que "69 dias" não era para a prova mais
   próxima, mas para a prova A lá mais à frente. */
describe('PlanProposalBottomSheet — a que prova o plano se refere', () => {
  const raceEvents = [
    { id: 'race-a', name: 'Meia dos Descobrimentos', date: '2026-11-29', race_priority: 'a' },
    { id: 'race-b', name: 'Volkswagen Run', date: '2026-10-25', race_priority: 'b' },
  ];

  const planParaProvaA = {
    id: 'plan-2',
    race_id: 'race-a',
    period_start: '2026-09-21',
    period_end: '2026-11-29',
  };

  const itensParciais = [
    { id: 'i1', plan_id: 'plan-2', planned_date: '2026-09-22', kind: 'corrida', training_type: 'continuo', target_distance_km: 8, status: 'pendente' },
    { id: 'i2', plan_id: 'plan-2', planned_date: '2026-09-25', kind: 'corrida', training_type: 'longo', target_distance_km: 12, status: 'pendente' },
  ];

  it('o subtítulo diz para que prova o plano se destina', () => {
    render(<PlanProposalBottomSheet plan={planParaProvaA} items={itensParciais} raceEvents={raceEvents} onRespondPlan={() => {}} onClose={() => {}} />);
    expect(screen.getByText(/Período: 21 set a 29 nov, para Meia dos Descobrimentos/)).toBeInTheDocument();
  });

  it('a frase do plano nomeia a prova, em vez de só o número de dias', () => {
    render(<PlanProposalBottomSheet plan={planParaProvaA} items={itensParciais} raceEvents={raceEvents} onRespondPlan={() => {}} onClose={() => {}} />);
    expect(screen.getByText(/Plano de 70 dias até Meia dos Descobrimentos, com 2 corridas/)).toBeInTheDocument();
  });

  it('quando os itens não cobrem o bloco todo, diz até quando estão detalhados', () => {
    render(<PlanProposalBottomSheet plan={planParaProvaA} items={itensParciais} raceEvents={raceEvents} onRespondPlan={() => {}} onClose={() => {}} />);
    expect(screen.getByText(/com os treinos detalhados até 25 set; o resto defino mais perto da data\./)).toBeInTheDocument();
  });

  // Revisão de 2026-09-26: a data saía em ISO cru ("2026-09-25") e o
  // particípio ("detalhados") não concordava com "corridas".
  it('a data dos treinos detalhados não sai em ISO cru', () => {
    render(<PlanProposalBottomSheet plan={planParaProvaA} items={itensParciais} raceEvents={raceEvents} onRespondPlan={() => {}} onClose={() => {}} />);
    expect(screen.queryByText(/2026-09-25/)).not.toBeInTheDocument();
    expect(screen.queryByText(/corridas, detalhados/)).not.toBeInTheDocument();
  });

  /* 21.ª crítica, n.º 37: um plano de 7 dias para uma prova lá à frente dizia «até» a prova e «o resto defino mais
     perto da data». */
  it('7 dias antes da prova: «a preparar a», sem a frase dos treinos detalhados', () => {
    const semana = { id: 'plan-4', race_id: 'race-a', period_start: '2026-09-21', period_end: '2026-09-27' };
    const itens = [{ id: 'k1', plan_id: 'plan-4', planned_date: '2026-09-22', kind: 'corrida', training_type: 'continuo', target_distance_km: 8, status: 'pendente' }];
    render(<PlanProposalBottomSheet plan={semana} items={itens} raceEvents={raceEvents} onRespondPlan={() => {}} onClose={() => {}} />);
    expect(screen.getByText(/Plano de 7 dias, a preparar a Meia dos Descobrimentos, com 1 corrida\./)).toBeInTheDocument();
    expect(screen.queryByText(/defino mais perto da data/)).toBeNull();
  });

  it('numa parte de um plano longo, sem a frase dos treinos detalhados', () => {
    render(<PlanProposalBottomSheet plan={planParaProvaA} items={itensParciais} raceEvents={raceEvents} partInfo={{ part: 1, of: 3, last: false, nextDays: 28, from: '2026-09-21', to: '2026-10-18' }} onRespondPlan={() => {}} onClose={() => {}} />);
    expect(screen.queryByText(/defino mais perto da data/)).toBeNull();
  });

  it('sem prova vinculada, mantém a frase de sempre — sem "até" nem prova nenhuma', () => {
    const semProva = { id: 'plan-3', period_start: '2026-08-15', period_end: '2026-08-20' };
    const itens = [{ id: 'j1', plan_id: 'plan-3', planned_date: '2026-08-20', kind: 'corrida', training_type: 'continuo', target_distance_km: 5, status: 'pendente' }];
    render(<PlanProposalBottomSheet plan={semProva} items={itens} raceEvents={raceEvents} onRespondPlan={() => {}} onClose={() => {}} />);
    expect(screen.getByText(/Plano de 6 dias, com 1 corrida\./)).toBeInTheDocument();
  });

  it('sem raceEvents (prop omitida), não rebenta e comporta-se como sem prova', () => {
    render(<PlanProposalBottomSheet plan={planParaProvaA} items={itensParciais} onRespondPlan={() => {}} onClose={() => {}} />);
    expect(screen.getByText(/Período: 21 set a 29 nov/)).toBeInTheDocument();
    expect(screen.queryByText(/para Meia dos Descobrimentos/)).not.toBeInTheDocument();
  });
});

/* O aviso das refeições, uma vez por proposta (revisão de 2026-09-26). Esta
   é a folha que o atleta vê de facto: quando o aviso saiu de dentro de
   cada dia (PlanDayCard) e só foi posto em cartões que nenhum ecrã monta,
   aqui ficaram as caixas de sugestão sem aviso nenhum. */
describe('PlanProposalBottomSheet — o aviso das refeições', () => {
  const AVISO = 'Se alguma refeição não te cai bem, diz-me e troco. Em dúvidas clínicas, fala com um nutricionista.';
  const plan = { id: 'plan-n', period_start: '2026-08-15', period_end: '2026-08-16' };
  const dia = (id, planned_date, extra = {}) => ({ id, plan_id: 'plan-n', planned_date, kind: 'descanso', status: 'pendente', ...extra });

  it('quando está errado: com refeição em dois dias, as duas caixas abertas e o aviso uma só vez', () => {
    const items = [
      dia('n1', '2026-08-15', { meal_suggestion: 'Jantar: arroz com legumes.' }),
      dia('n2', '2026-08-16', { meal_suggestion: 'Jantar: peixe grelhado.' }),
    ];
    render(<PlanProposalBottomSheet plan={plan} items={items} onRespondPlan={() => {}} onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Ver detalhes do dia 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ver detalhes do dia 2' }));
    expect(screen.getAllByText('Sugestão alimentar e nutricional')).toHaveLength(2);
    expect(screen.getAllByText(AVISO)).toHaveLength(1);
  });

  it('o aviso está lá mesmo com os dias fechados, abaixo da lista', () => {
    const items = [dia('n1', '2026-08-15', { meal_suggestion: 'Jantar: arroz com legumes.' })];
    render(<PlanProposalBottomSheet plan={plan} items={items} onRespondPlan={() => {}} onClose={() => {}} />);
    expect(screen.getByText(AVISO)).toBeInTheDocument();
  });

  it('sem nenhuma refeição na proposta, não há aviso', () => {
    const items = [dia('n1', '2026-08-15', { kind: 'corrida', training_type: 'continuo', target_distance_km: 8 })];
    render(<PlanProposalBottomSheet plan={plan} items={items} onRespondPlan={() => {}} onClose={() => {}} />);
    expect(screen.queryByText(/nutricionista/)).not.toBeInTheDocument();
  });
});

/* Revisão do «Como se faz», 8: «Plano de 1 dias» e «(1 dias)». */
describe('PlanProposalBottomSheet — um dia no singular', () => {
  const plano = (fim) => ({ id: 'p1', status: 'proposto', period_start: '2026-12-24', period_end: fim, summary: 'Teste' });
  const item = { id: 'i1', plan_id: 'p1', kind: 'ginasio', planned_date: '2026-12-24', title: 'Pernas', status: 'planeado' };
  it('um dia: «Plano de 1 dia» e «(1 dia)»', () => {
    render(<PlanProposalBottomSheet plan={plano('2026-12-24')} items={[item]} onRespondPlan={() => {}} onClose={() => {}} />);
    const sec = screen.getByTestId('plan-proposal-section');
    expect(sec).toHaveTextContent(/Plano de 1 dia,/);
    expect(sec).toHaveTextContent('Sessões e refeições planeadas (1 dia)');
  });
  it('o caminho contrário: sete dias no plural', () => {
    render(<PlanProposalBottomSheet plan={plano('2026-12-30')} items={[item, { ...item, id: 'i2', planned_date: '2026-12-26' }]} onRespondPlan={() => {}} onClose={() => {}} />);
    const sec = screen.getByTestId('plan-proposal-section');
    expect(sec).toHaveTextContent(/Plano de 7 dias,/);
    expect(sec).toHaveTextContent('Sessões e refeições planeadas (2 dias)');
  });
});
