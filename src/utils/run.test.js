import { describe, it, expect } from 'vitest';
import {
  parsePaceToSeconds,
  formatPace,
  formatPaceKm,
  parseDurationToSeconds,
  RACE_TERRAIN_TYPES,
  RACE_DISTANCE_OPTIONS,
  RACE_PRIORITIES,
  raceDistanceLabel,
  racePriorityLabel,
  racePriorityDescription,
  findRaceRun,
} from './run';

describe('parsePaceToSeconds', () => {
  it('aceita ponto, vírgula e dois-pontos como separador', () => {
    expect(parsePaceToSeconds('5.20')).toBe(320);
    expect(parsePaceToSeconds('5,20')).toBe(320);
    expect(parsePaceToSeconds('5:20')).toBe(320);
  });

  it('trata a parte decimal como segundos, não como fração de minuto', () => {
    // "5.20" são 5min20s. Se fosse lido como 5,20 minutos dariam 312 — foi
    // esta ambiguidade que obrigou a normalizar os dados existentes.
    expect(parsePaceToSeconds('5.20')).not.toBe(312);
  });

  it('completa uma só casa para dezenas de segundos', () => {
    expect(parsePaceToSeconds('5.2')).toBe(320);
    expect(parsePaceToSeconds('4.5')).toBe(290);
  });

  it('aceita só minutos', () => {
    expect(parsePaceToSeconds('5')).toBe(300);
  });

  it('devolve null para entradas inválidas', () => {
    expect(parsePaceToSeconds('')).toBeNull();
    expect(parsePaceToSeconds(null)).toBeNull();
    expect(parsePaceToSeconds('abc')).toBeNull();
    expect(parsePaceToSeconds('5.75')).toBeNull(); // 75 segundos não existe
  });
});

describe('formatPace', () => {
  it('apresenta sempre com dois pontos, segundos a dois dígitos (2026-11-26)', () => {
    expect(formatPace(320)).toBe('5:20');
    expect(formatPace(245)).toBe('4:05');
    expect(formatPace(300)).toBe('5:00');
  });

  it('59,5 s ou mais soma um minuto: 5:00, nunca 4:60', () => {
    expect(formatPace(299.7)).toBe('5:00');
    expect(formatPace(299.4)).toBe('4:59');
  });

  it('é o inverso de parsePaceToSeconds — e o atleta pode escrever com ponto ou dois pontos', () => {
    for (const s of ['4:05', '5:20', '6:00']) {
      expect(formatPace(parsePaceToSeconds(s))).toBe(s);
    }
    expect(formatPace(parsePaceToSeconds('5.09'))).toBe('5:09');
    expect(formatPace(parsePaceToSeconds('5:09'))).toBe('5:09');
  });

  it('devolve vazio quando não há ritmo', () => {
    expect(formatPace(null)).toBe('');
    expect(formatPace(0)).toBe('');
  });
});

describe('parseDurationToSeconds', () => {
  it('lê hh:mm:ss e mm:ss', () => {
    expect(parseDurationToSeconds('1:55:00')).toBe(6900);
    expect(parseDurationToSeconds('50:00')).toBe(3000);
  });

  it('lê minutos com sufixo m', () => {
    expect(parseDurationToSeconds('50m')).toBe(3000);
  });
});

describe('RACE_TERRAIN_TYPES', () => {
  // As chaves têm de bater certo com o check constraint de
  // race_events.race_type — divergirem foi o que impediu criar meias/maratonas.
  const CHAVES_NA_BD = ['estrada', 'trail'];

  it('só usa chaves aceites pela base de dados', () => {
    for (const t of RACE_TERRAIN_TYPES) {
      expect(CHAVES_NA_BD).toContain(t.key);
    }
  });
});

describe('RACE_PRIORITIES', () => {
  // Mesmo padrão do teste acima: as chaves têm de bater certo com o check
  // constraint de race_events.race_priority.
  const CHAVES_NA_BD = ['a', 'b', 'c'];

  it('só usa chaves aceites pela base de dados', () => {
    for (const p of RACE_PRIORITIES) {
      expect(CHAVES_NA_BD).toContain(p.key);
    }
  });

  it('tem etiqueta e descrição em todas — a UI mostra as duas', () => {
    for (const p of RACE_PRIORITIES) {
      expect(racePriorityLabel(p.key)).toBeTruthy();
      expect(racePriorityDescription(p.key)).toBeTruthy();
    }
  });

  it('a omissão da BD (a) existe na lista', () => {
    expect(RACE_PRIORITIES.some(p => p.key === 'a')).toBe(true);
  });
});

describe('raceDistanceLabel', () => {
  it('dá o nome próprio às distâncias oficiais de meia/maratona', () => {
    expect(raceDistanceLabel(21.0975)).toBe('Meia Maratona');
    expect(raceDistanceLabel(42.195)).toBe('Maratona');
  });

  it('mostra "X km" para as restantes distâncias fixas', () => {
    for (const opt of RACE_DISTANCE_OPTIONS) {
      if (opt.km === 21.0975 || opt.km === 42.195) continue;
      expect(raceDistanceLabel(opt.km)).toBe(opt.label);
    }
  });

  it('cai para "X km" numa distância fora da lista fixa', () => {
    expect(raceDistanceLabel(12.5)).toBe('12.5 km');
  });

  it('devolve vazio sem distância', () => {
    expect(raceDistanceLabel(null)).toBe('');
  });
});

/* A corrida de uma prova: a mesma em qualquer ordem da lista (2026-09-29) —
   a regra é a do servidor (supabase/functions/_shared/formulas/raceRun.ts). */
describe('findRaceRun', () => {
  const race = { id: 'r1', status: 'concluida', date: '2026-09-13' };
  const a = { id: 'a', race_id: 'r1', created_at: '2026-09-13T10:00:00+00:00' };
  const b = { id: 'b', race_id: 'r1', created_at: '2026-09-13T11:00:00+00:00' };

  it('com duas ligadas, a mais antiga — em qualquer ordem', () => {
    expect(findRaceRun([a, b], race)?.id).toBe('a');
    expect(findRaceRun([b, a], race)?.id).toBe('a');
  });

  it('por data só numa prova concluída', () => {
    const porData = { id: 'x', kind: 'competicao', date: '2026-09-13' };
    expect(findRaceRun([porData], race)?.id).toBe('x');
    expect(findRaceRun([porData], { ...race, status: 'agendada' })).toBeNull();
  });
});

describe('formatPaceKm', () => {
  it('põe a unidade com espaço', () => {
    expect(formatPaceKm(315)).toBe('5:15 /km');
  });
  it('sem ritmo válido devolve um traço, nunca " /km"', () => {
    for (const v of [null, undefined, 0, NaN, Infinity, -Infinity, -300]) {
      expect(formatPaceKm(v)).toBe('—');
    }
  });
});
