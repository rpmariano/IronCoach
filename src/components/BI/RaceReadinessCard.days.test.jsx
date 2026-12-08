import React from 'react';
import { render, screen, act } from '@testing-library/react';
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from 'vitest';
import { useAppStore } from '../../store';
import RaceReadinessCard from './RaceReadinessCard';

/* Os dias até à prova (revisão de 2026-09-26). O cartão contava com
   differenceInDays sobre a data UTC: com a prova a 27, às 10:00 do dia 26
   já dizia "É hoje" (as horas eram truncadas), e às 00:30 do dia a seguir à
   prova dizia "Faltam -1 dias" (a data UTC ainda era a da prova). Conta-se
   agora pelo dia de Lisboa e por dias de calendário, como o biEngine. */
describe('RaceReadinessCard — dias até à prova', () => {
  let tzAntes;
  beforeAll(() => { tzAntes = process.env.TZ; process.env.TZ = 'Europe/Lisbon'; });
  afterAll(() => { process.env.TZ = tzAntes; });
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    useAppStore.setState({ dailyCheckins: [] });
  });
  afterEach(() => { vi.useRealTimers(); });

  const prova = { id: 'r1', name: 'Corrida do Tejo', date: '2026-09-27', distance_km: 10, status: 'agendada' };
  const abrir = (instante, raceEvents = [prova]) => {
    vi.setSystemTime(new Date(instante));
    return render(
      <RaceReadinessCard runs={[]} meals={[]} bodyAssessments={[]} gymSessions={[]} raceEvents={raceEvents} profile={{}} />,
    );
  };

  it('na véspera às 10:00 diz "Amanhã", não "É hoje"', () => {
    abrir('2026-09-26T10:00:00+01:00');
    expect(screen.getByText('Amanhã')).toBeInTheDocument();
    expect(screen.queryByText('É hoje')).not.toBeInTheDocument();
  });

  it('no dia da prova diz "É hoje"', () => {
    abrir('2026-09-27T07:00:00+01:00');
    expect(screen.getByText('É hoje')).toBeInTheDocument();
  });

  it('às 00:30 do dia a seguir, a prova já passou: nunca "Faltam -1 dias"', () => {
    abrir('2026-09-28T00:30:00+01:00');
    expect(screen.queryByText(/Faltam -1 dias/)).not.toBeInTheDocument();
    expect(screen.queryByText('É hoje')).not.toBeInTheDocument();
    expect(screen.getByText('Nenhuma prova agendada')).toBeInTheDocument();
  });

  /* 5.ª crítica, P1: com duas provas seguidas, depois da meta da de hoje o cartão ainda dizia «É
     hoje». Passa à véspera da de amanhã, como a fala da Carol. */
  it('duas provas seguidas: acabada a de hoje, «Amanhã» (a de amanhã); antes da partida, «É hoje»', () => {
    const hoje = { ...prova, start_time: '09:00:00' };
    const amanha = { id: 'r2', name: 'Corrida da Noite', date: '2026-09-28', distance_km: 10, status: 'agendada' };
    const { unmount } = abrir('2026-09-27T22:00:00+01:00', [hoje, amanha]);
    expect(screen.getByText('Amanhã')).toBeInTheDocument();
    expect(screen.getByText('Corrida da Noite')).toBeInTheDocument();
    expect(screen.queryByText('É hoje')).not.toBeInTheDocument();
    unmount();
    abrir('2026-09-27T07:00:00+01:00', [hoje, amanha]);
    expect(screen.getByText('É hoje')).toBeInTheDocument();
  });

  /* Revisão de fc12098a: com o ecrã aberto, a prova acaba e o cartão passa sozinho à véspera da
     seguinte (o relógio ao minuto; antes ficava «É hoje»). 9:00 + 10 km a 7 min/km + 30 = 10:40. */
  it('com o ecrã aberto: às 10:39 «É hoje»; dois minutos depois, «Amanhã»', () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    const hoje = { ...prova, start_time: '09:00:00' };
    const amanha = { id: 'r2', name: 'Corrida da Noite', date: '2026-09-28', distance_km: 10, status: 'agendada' };
    abrir('2026-09-27T10:39:00+01:00', [hoje, amanha]);
    expect(screen.getByText('É hoje')).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(2 * 60 * 1000); });
    expect(screen.getByText('Amanhã')).toBeInTheDocument();
    expect(screen.queryByText('É hoje')).not.toBeInTheDocument();
  });

  it('às 00:30 conta pelo dia de Lisboa, não pelo UTC', () => {
    abrir('2026-09-23T00:30:00+01:00');
    expect(screen.getByText('Faltam 4 dias')).toBeInTheDocument();
  });
});
