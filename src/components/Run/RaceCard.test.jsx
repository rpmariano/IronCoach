import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { setDesignV2 } from '../../utils/designV2';
import { act } from '@testing-library/react';
import { render, screen, fireEvent, within } from '@testing-library/react';
import RaceCard from './RaceCard';
import { useAppStore } from '../../store';
import { calculateRaceTrainingPlan } from '../../utils/racePlanEngine';
import { todayISO, addDaysISO } from '../../lib/utils';

vi.mock('../../store', () => ({
  useAppStore: vi.fn(),
}));

// Data fixa (ex.: '2026-10-15') tornava o teste refém do relógio: o plano de
// preparação para 10 km/nível médio dura 6 semanas (42 dias, ver
// MIN_PREP_WEEKS em supabase/functions/_shared/formulas/vocabulary.ts), e
// bastava a corrida real chegar a 42 dias dessa data fixa para o treino
// passar de "not_started" a "in_progress" e a asserção de "Início do
// Treino" (linha 75) deixar de bater certo — foi o que aconteceu ao chegar
// a 2026-09-03. Calcular a data sempre "bem no futuro" a partir de "agora"
// mantém o teste sempre no estado not_started, seja qual for o dia em que
// corre.
const futureDateISO = (daysFromNow) => {
  const d = new Date();
  d.setDate(d.getDate() + daysFromNow);
  return d.toISOString().slice(0, 10);
};

describe('RaceCard — Detalhe da Prova no Calendário', () => {
  const sampleRace = {
    id: 'race-1',
    name: 'Corrida do Tejo',
    date: futureDateISO(180), // 180 dias (~25 semanas) — bem acima das 6 exigidas, nunca "in_progress".
    distance_km: 10,
    race_type: 'estrada',
    race_priority: 'a',
    location: 'Lisboa',
    target_time: '50:00',
    target_pace_seconds_per_km: 300,
    website: 'https://corradadotejo.pt',
    notes: 'Manter hidratação regular',
    status: 'planeada',
  };

  const mockOnEdit = vi.fn();
  const mockOnToggleStatus = vi.fn();
  const mockOnDelete = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.mockReturnValue({
      profile: { experience_level: 'medio' },
      runs: [],
    });
  });

  it('o site da prova só é link se for http(s); um «javascript:» fica texto', () => {
    const { unmount } = render(<RaceCard ev={sampleRace} onEdit={mockOnEdit} onToggleStatus={mockOnToggleStatus} onDelete={mockOnDelete} />);
    fireEvent.click(screen.getByText('Corrida do Tejo'));
    expect(screen.getByRole('link', { name: 'https://corradadotejo.pt' })).toHaveAttribute('href', 'https://corradadotejo.pt');
    unmount();
    render(<RaceCard ev={{ ...sampleRace, website: 'javascript:alert(1)' }} onEdit={mockOnEdit} onToggleStatus={mockOnToggleStatus} onDelete={mockOnDelete} />);
    fireEvent.click(screen.getByText('Corrida do Tejo'));
    expect(screen.getByTestId('race-website-text')).toHaveTextContent('javascript:alert(1)');
    expect(document.querySelector('a[href^="javascript"]')).toBeNull();
  });

  it('a fase do treino só tem maiúscula no início', () => {
    render(<RaceCard ev={{ ...sampleRace, date: addDaysISO(todayISO(), 40) }} onEdit={mockOnEdit} onToggleStatus={mockOnToggleStatus} onDelete={mockOnDelete} />);
    fireEvent.click(screen.getByText('Corrida do Tejo'));
    const fase = screen.getByText('Fase do Treino').nextElementSibling;
    expect(fase).toHaveTextContent(/^Base aeróbica$/);
  });

  it('renderiza o cabeçalho do cartão fechado com nome e pílulas', () => {
    render(
      <RaceCard
        ev={sampleRace}
        onEdit={mockOnEdit}
        onToggleStatus={mockOnToggleStatus}
        onDelete={mockOnDelete}
      />
    );

    expect(screen.getByText('Corrida do Tejo')).toBeInTheDocument();
    expect(screen.getByText('10 km')).toBeInTheDocument();
    expect(screen.getByText('Estrada')).toBeInTheDocument();
    expect(screen.getByText('Principal')).toBeInTheDocument();
  });

  it('exibe a hora de início (start_time) normalizada na linha de data e local', () => {
    const raceWithTime = { ...sampleRace, start_time: '09:00:00' };
    render(
      <RaceCard
        ev={raceWithTime}
        onEdit={mockOnEdit}
        onToggleStatus={mockOnToggleStatus}
        onDelete={mockOnDelete}
      />
    );

    // Verifica que a hora aparece na linha, entre a data e o local
    // Procura o parágrafo que contém "09:00"
    const dateElement = screen.getByText(/ 9:00/);
    expect(dateElement).toBeInTheDocument();
    // Verifica que está na mesma linha (p tag) com o nome e local
    expect(dateElement.textContent).toMatch(/ 9:00/);
  });

  it('expande e apresenta os dados de prova prévia ao início (Início do Treino e Recomendações da Carol sem pílula de preparação adequada)', () => {
    render(
      <RaceCard
        ev={sampleRace}
        onEdit={mockOnEdit}
        onToggleStatus={mockOnToggleStatus}
        onDelete={mockOnDelete}
      />
    );

    // Clicar para expandir
    const card = screen.getByText('Corrida do Tejo').closest('.card');
    fireEvent.click(card);

    // Verifica secções essenciais quando o treino ainda não se iniciou
    expect(screen.getByText(/Local & Distância/i)).toBeInTheDocument();
    expect(screen.getByText('Lisboa')).toBeInTheDocument();
    expect(screen.getByText(/Objetivo/i)).toBeInTheDocument();
    expect(screen.getByText(/Tempo: 50:00/i)).toBeInTheDocument();
    expect(screen.getByText(/Contagem/i)).toBeInTheDocument();
    expect(screen.getByText(/Início do Treino/i)).toBeInTheDocument();
    expect(screen.getByText(/Início da 1ª Fase/i)).toBeInTheDocument();
    expect(screen.getByText(/Recomendações Prévias da Carol/i)).toBeInTheDocument();

    // Verifica que NÃO exibe a pílula de "Preparação Adequada" antes do início do treino
    expect(screen.queryByText('Preparação Adequada')).not.toBeInTheDocument();

    // Verifica que NÃO renderiza a secção de scraper do site
    expect(screen.queryByText('Informação da Prova')).not.toBeInTheDocument();
    expect(screen.queryByText('Obter do site')).not.toBeInTheDocument();

    // Verifica que os botões de ação continuam presentes
    expect(screen.getByRole('button', { name: /Concluída/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Abrir o hub da prova' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Eliminar/i })).toBeInTheDocument();
  });

  // "Hub" e não "Editar" (pedido 2026-09-27): o botão abre o hub da prova.
  it('o botão "Hub" abre o hub da prova (a mesma callback que antes se chamava "Editar")', () => {
    render(
      <RaceCard
        ev={sampleRace}
        onEdit={mockOnEdit}
        onToggleStatus={mockOnToggleStatus}
        onDelete={mockOnDelete}
      />
    );

    fireEvent.click(screen.getByText('Corrida do Tejo'));
    expect(screen.queryByRole('button', { name: /Editar/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Abrir o hub da prova' }));
    expect(mockOnEdit).toHaveBeenCalledWith('race-1');
  });

  it('antes do dia da prova, "Marcar como concluída" está desativado (pedido 2026-09-12)', () => {
    render(
      <RaceCard
        ev={sampleRace}
        onEdit={mockOnEdit}
        onToggleStatus={mockOnToggleStatus}
        onDelete={mockOnDelete}
      />
    );

    fireEvent.click(screen.getByText('Corrida do Tejo'));
    const btn = screen.getByRole('button', { name: /Marcar como concluída/i });
    expect(btn).toBeDisabled();
    expect(btn).toHaveAccessibleDescription('Disponível a partir do dia da prova.');
    fireEvent.click(btn);
    expect(mockOnToggleStatus).not.toHaveBeenCalled();
  });

  it('já concluída, "Repor" continua disponível mesmo com a data no futuro', () => {
    render(
      <RaceCard
        ev={{ ...sampleRace, status: 'concluida' }}
        onEdit={mockOnEdit}
        onToggleStatus={mockOnToggleStatus}
        onDelete={mockOnDelete}
      />
    );

    fireEvent.click(screen.getByText('Corrida do Tejo'));
    fireEvent.click(screen.getByRole('button', { name: /Repor/i }));
    expect(mockOnToggleStatus).toHaveBeenCalled();
  });

  it('invoca a callback de eliminar', () => {
    render(
      <RaceCard
        ev={sampleRace}
        onEdit={mockOnEdit}
        onToggleStatus={mockOnToggleStatus}
        onDelete={mockOnDelete}
      />
    );

    fireEvent.click(screen.getByText('Corrida do Tejo'));
    fireEvent.click(screen.getByRole('button', { name: /Eliminar/i }));
    expect(mockOnDelete).toHaveBeenCalledWith('race-1');
  });

  it('antes do dia da prova não há nada para registar', () => {
    render(
      <RaceCard
        ev={sampleRace}
        onEdit={mockOnEdit}
        onToggleStatus={mockOnToggleStatus}
        onDelete={mockOnDelete}
        onRegisterRace={vi.fn()}
      />
    );

    fireEvent.click(screen.getByText('Corrida do Tejo'));
    expect(screen.queryByRole('button', { name: /Registar a prova/i })).not.toBeInTheDocument();
  });
  it('v2 (r32, lote 3): o cartão da prova: os botões do <Button> são do conjunto fechado, sem as classes da v1', async () => {
    act(() => setDesignV2(true));
    try {
      render(<RaceCard ev={sampleRace} onEdit={mockOnEdit} onToggleStatus={mockOnToggleStatus} onDelete={mockOnDelete} />);
      fireEvent.click(screen.getByText('Corrida do Tejo'));
      expect(document.querySelectorAll('button[class*="active:scale-[0.98]"]')).toHaveLength(0);
      expect(document.querySelector('button.v2-btn, button.v2-act')).not.toBeNull();
    } finally {
      act(() => setDesignV2(false));
    }
  });
});

/* A partir do dia da prova, a ação primária do cartão passa a ser registá-la
   (specs/prova-concluida.md §3). "Marcar como concluída" fica como saída
   secundária para quem não quer registar nada, e desaparece assim que há
   corrida ligada — aí o que faz sentido é ver o registo. */
describe('RaceCard — a partir do dia da prova', () => {
  const hoje = new Date();
  const localISO = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const provaDeHoje = {
    id: 'race-1',
    name: 'Corrida do Tejo',
    date: localISO(hoje),
    distance_km: 10,
    race_type: 'estrada',
    race_priority: 'a',
    location: 'Lisboa',
    target_time: '50:00',
    target_pace_seconds_per_km: 300,
    status: 'agendada',
  };

  const expandir = () => fireEvent.click(screen.getByText('Corrida do Tejo'));
  const mockFns = { edit: vi.fn(), toggle: vi.fn(), del: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.mockReturnValue({ profile: { experience_level: 'medio' }, runs: [] });
  });

  it('oferece "Registar a prova" e mantém "Marcar como concluída" como secundária', () => {
    const onRegisterRace = vi.fn();
    render(<RaceCard ev={provaDeHoje} onEdit={mockFns.edit} onToggleStatus={mockFns.toggle} onDelete={mockFns.del} onRegisterRace={onRegisterRace} />);
    expandir();

    fireEvent.click(screen.getByRole('button', { name: /Registar a prova/i }));
    expect(onRegisterRace).toHaveBeenCalledWith(provaDeHoje);

    const secundaria = screen.getByRole('button', { name: /Marcar como concluída/i });
    fireEvent.click(secundaria);
    expect(mockFns.toggle).toHaveBeenCalledWith(provaDeHoje);
  });

  it('com corrida ligada, mostra "Ver registo" e já não oferece marcar nem registar', () => {
    useAppStore.mockReturnValue({
      profile: { experience_level: 'medio' },
      runs: [{ id: 'run-7', kind: 'competicao', race_id: 'race-1', date: provaDeHoje.date }],
    });
    const onViewRun = vi.fn();
    render(<RaceCard ev={{ ...provaDeHoje, status: 'concluida' }} onEdit={mockFns.edit} onToggleStatus={mockFns.toggle} onDelete={mockFns.del} onRegisterRace={vi.fn()} onViewRun={onViewRun} />);
    expandir();

    expect(screen.queryByRole('button', { name: /Registar a prova/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Marcar como concluída/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Ver registo/i }));
    expect(onViewRun).toHaveBeenCalledWith('run-7');
  });
});

/* A contagem no singular e sem gritos (revisão de 2026-09-26): com a prova
   amanhã dizia "Faltam 1 dias", e no dia "É HOJE!". */
describe('RaceCard — a contagem', () => {
  const profile = { experience_level: 'medio' };
  const base = {
    id: 'race-1',
    name: 'Corrida do Tejo',
    distance_km: 10,
    race_type: 'estrada',
    race_priority: 'a',
    status: 'agendada',
  };
  // A data que dá o estado pedido segundo o próprio motor — sem adivinhar
  // quantas semanas de preparação ele conta para 10 km/nível médio.
  const dataOnde = (pred) => {
    const hoje = todayISO();
    for (let n = -400; n <= 400; n++) {
      const date = addDaysISO(hoje, n);
      if (pred(calculateRaceTrainingPlan({ race: { ...base, date }, profile, runs: [], todayISO: hoje }))) return date;
    }
    throw new Error('sem data para o estado pedido');
  };
  const abrir = (ev) => {
    render(<RaceCard ev={ev} onEdit={vi.fn()} onToggleStatus={vi.fn()} onDelete={vi.fn()} />);
    fireEvent.click(screen.getByText('Corrida do Tejo'));
  };

  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.mockReturnValue({ profile, runs: [] });
  });

  it('com a prova amanhã, diz "Amanhã" e não "Faltam 1 dias"', () => {
    abrir({ ...base, date: dataOnde((p) => p.daysToRace === 1) });
    expect(screen.getByText('Amanhã')).toBeInTheDocument();
    expect(screen.queryByText(/Faltam 1 dias/)).not.toBeInTheDocument();
  });

  it('no dia da prova, "É hoje" sem exclamação', () => {
    abrir({ ...base, date: dataOnde((p) => p.daysToRace === 0) });
    expect(screen.getByText('É hoje')).toBeInTheDocument();
    expect(screen.queryByText(/HOJE|!/)).not.toBeInTheDocument();
  });

  it('com o início do treino amanhã, diz "Amanhã" e não "Faltam 1 dias"', () => {
    abrir({ ...base, date: dataOnde((p) => p.trainingStatus === 'not_started' && p.daysToStart === 1) });
    expect(screen.getByText('Início do Treino')).toBeInTheDocument();
    expect(screen.getByText('Amanhã')).toBeInTheDocument();
    expect(screen.queryByText(/Faltam 1 dias/)).not.toBeInTheDocument();
  });

  it('com a prova ontem, diz "Ontem" e não "1 dias atrás"', () => {
    abrir({ ...base, date: dataOnde((p) => p.daysToRace === -1) });
    expect(screen.getByText('Ontem')).toBeInTheDocument();
    expect(screen.queryByText(/1 dias atrás/)).not.toBeInTheDocument();
  });

  it('com mais de um dia, continua "Faltam N dias"', () => {
    abrir({ ...base, date: dataOnde((p) => p.daysToRace === 180) });
    expect(screen.getByText('Faltam 180 dias')).toBeInTheDocument();
  });
});

/* O parecer da prova com o que o store sabe (revisão de 2026-09-26): antes
   do ciclo, com um plano de treino aceite, segue-se esse plano; depois da
   prova, sem corrida registada, "Por registar" em vez de uma nota inventada. */
describe('RaceCard — o parecer com o plano e o registo da prova', () => {
  const base = {
    id: 'race-1',
    name: 'Corrida do Tejo',
    distance_km: 10,
    race_type: 'estrada',
    race_priority: 'a',
    status: 'agendada',
  };
  const abrir = (ev) => {
    render(<RaceCard ev={ev} onEdit={vi.fn()} onToggleStatus={vi.fn()} onDelete={vi.fn()} onRegisterRace={vi.fn()} />);
    fireEvent.click(screen.getByText('Corrida do Tejo'));
  };

  beforeEach(() => vi.clearAllMocks());

  it('com um plano de manutenção aceite em vigor, antes do ciclo manda seguir o plano', () => {
    const hoje = todayISO();
    useAppStore.mockReturnValue({
      profile: { experience_level: 'medio' },
      runs: [],
      coachPlans: [{ id: 'p1', status: 'aceite', period_start: addDaysISO(hoje, -3), period_end: addDaysISO(hoje, 10) }],
      coachPlanItems: [{ id: 'i1', plan_id: 'p1', kind: 'corrida', training_type: 'intervalos', planned_date: addDaysISO(hoje, 1), status: 'pendente' }],
    });
    abrir({ ...base, date: addDaysISO(hoje, 180) });

    expect(screen.getByText(/Até lá, segue o plano que acordámos\./)).toBeInTheDocument();
    expect(screen.queryByText(/Z1\/Z2|força no ginásio/)).not.toBeInTheDocument();
  });

  it('sem plano aceite, mantém o conselho de antes do ciclo', () => {
    useAppStore.mockReturnValue({ profile: { experience_level: 'medio' }, runs: [] });
    abrir({ ...base, date: addDaysISO(todayISO(), 180) });

    expect(screen.getByText(/Até lá, corrida fácil, a conversar/)).toBeInTheDocument();
  });

  it('prova de há 3 dias sem corrida registada: "Por registar", sem nota nem estrelas', () => {
    useAppStore.mockReturnValue({ profile: { experience_level: 'medio' }, runs: [] });
    abrir({ ...base, date: addDaysISO(todayISO(), -3) });

    expect(screen.getByText('Classificação da Fase:')).toBeInTheDocument();
    expect(screen.getByText('Por registar')).toBeInTheDocument();
    expect(screen.getByText('A prova já passou e não a tenho registada. Regista-a, ou diz-me o que aconteceu.')).toBeInTheDocument();
    expect(screen.queryByText(/95%|Concluída ·/)).not.toBeInTheDocument();
  });

  it('com a corrida da prova registada, a classificação continua com a nota', () => {
    const date = addDaysISO(todayISO(), -3);
    useAppStore.mockReturnValue({
      profile: { experience_level: 'medio' },
      runs: [{ id: 'run-7', kind: 'competicao', race_id: 'race-1', date, distance_km: 10, duration_seconds: 2950 }],
    });
    abrir({ ...base, date });

    expect(screen.getByText('Concluída · 95%')).toBeInTheDocument();
    expect(screen.queryByText('Por registar')).not.toBeInTheDocument();
  });
});

/* "Adicionar ao calendário" também no cartão da agenda (pedido 2026-09-27),
   com a regra do hub: só uma prova por fazer, de hoje em diante. */
describe('RaceCard — adicionar ao calendário', () => {
  const futura = {
    id: 'race-9',
    name: 'Volkswagen Run',
    date: futureDateISO(29),
    start_time: '09:00:00',
    distance_km: 10,
    race_type: 'estrada',
    race_priority: 'b',
    location: 'Palmela',
    target_time: '50:00',
    target_pace_seconds_per_km: 300,
    status: 'agendada',
  };

  const abrir = (ev) => {
    render(<RaceCard ev={ev} onEdit={vi.fn()} onToggleStatus={vi.fn()} onDelete={vi.fn()} />);
    fireEvent.click(screen.getByText(ev.name));
  };

  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.mockReturnValue({ profile: { experience_level: 'medio' }, runs: [] });
  });

  it('uma prova por fazer tem o botão, e a persiana abre com os destinos', async () => {
    abrir(futura);
    fireEvent.click(screen.getByRole('button', { name: /Adicionar ao calendário/i }));

    const persiana = await screen.findByTestId('race-calendar-sheet');
    expect(within(persiana).getByTestId('race-calendar-google').getAttribute('href')).toContain('calendar.google.com');
    expect(within(persiana).getByTestId('race-calendar-outlook').getAttribute('href')).toContain('outlook.live.com');
    expect(within(persiana).getByTestId('race-calendar-ics')).toBeInTheDocument();
  });

  it('tocar dentro da persiana não fecha o cartão (o portal sobe pela árvore do React)', async () => {
    abrir(futura);
    fireEvent.click(screen.getByRole('button', { name: /Adicionar ao calendário/i }));
    const persiana = await screen.findByTestId('race-calendar-sheet');

    fireEvent.click(within(persiana).getByText(/Fica uma cópia da prova/));

    expect(screen.getByTestId('race-calendar-sheet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Abrir o hub da prova' })).toBeInTheDocument();
  });

  it('uma prova concluída não tem o botão', () => {
    abrir({ ...futura, status: 'concluida' });
    expect(screen.getByRole('button', { name: 'Abrir o hub da prova' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Adicionar ao calendário/i })).not.toBeInTheDocument();
  });

  it('uma prova que já passou não tem o botão', () => {
    abrir({ ...futura, date: addDaysISO(todayISO(), -3) });
    expect(screen.getByRole('button', { name: 'Abrir o hub da prova' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Adicionar ao calendário/i })).not.toBeInTheDocument();
  });

  it('no próprio dia da prova ainda tem o botão', () => {
    abrir({ ...futura, date: todayISO() });
    expect(screen.getByRole('button', { name: /Adicionar ao calendário/i })).toBeInTheDocument();
  });
});
