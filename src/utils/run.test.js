import { describe, it, expect } from 'vitest';
import {
  parsePaceToSeconds,
  parsePaceStrict,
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
import { paceProblem } from './plausibleValues';

describe('parsePaceToSeconds', () => {
  // Revisão 2 da 19.ª: as formas que se liam antes voltam a ler-se; um intervalo não.
  it('«5:20 min», «5:20 por km», «5:20 min/km» e «5\'20\'\'» leem-se; «5:20 a 5:30» não', () => {
    for (const s of ['5:20 min', '5:20min', '5:20 por km', '5:20 min/km', '5:20 m/km', '5:20 minutos', "5'20''", '5:20/km']) {
      expect(parsePaceToSeconds(s)).toBe(320);
    }
    expect(parsePaceToSeconds('5:20 a 5:30')).toBeNull();
    expect(parsePaceToSeconds('5:20-5:30')).toBeNull();
  });

  // Bloco C, curtos: nos dois campos de ritmo, «4 15», «4-15» e «4;15» são 4:15, como na calculadora.
  it('«4 15», «4-15» e «4;15» leem-se 4:15, também no ritmo estrito e com «/km»', () => {
    for (const s of ['4 15', '4-15', '4;15', '4 - 15', '4 15 /km']) {
      expect(parsePaceToSeconds(s)).toBe(255);
      expect(parsePaceStrict(s)).toBe(255);
      // O ritmo máximo da corrida não diz que está errado.
      expect(paceProblem(s)).toBeNull();
    }
  });
  /* Revisão de 25b06a64: «10-12» pode querer dizer entre 10 e 12. O hífen só separa com um algarismo nos minutos. */
  it('«10-12» e «10 - 12» não se leem, e o ritmo máximo diz que está errado', () => {
    for (const s of ['10-12', '10 - 12', '10-12 /km']) {
      expect(parsePaceToSeconds(s)).toBeNull();
      expect(parsePaceStrict(s)).toBeNull();
      expect(paceProblem(s)).not.toBeNull();
    }
  });
  /* Revisão de 667b7ee9 (bloqueava): os formatos novos só com um algarismo de minutos. «0:46:35» é um tempo. */
  it('«0:28:30», «0:46:35» e «00:12:00» não se leem como ritmo; «0:4:15» e «04-15» são 4:15', () => {
    for (const s of ['0:28:30', '0:46:35', '00:12:00', '12-30']) {
      expect(parsePaceToSeconds(s)).toBeNull();
      expect(parsePaceStrict(s)).toBeNull();
      expect(paceProblem(s)).not.toBeNull();
    }
    for (const s of ['0:4:15', '04-15', '0:04:15']) expect(parsePaceStrict(s)).toBe(255);
  });
  it('o contrário: «10 12», «10;12» e «10:12» continuam a ler-se 10:12', () => {
    for (const s of ['10 12', '10;12', '10:12']) expect(parsePaceStrict(s)).toBe(612);
  });
  it('o contrário: «4-5», «4 5», «4-75» e «4 15 30» não se leem', () => {
    for (const s of ['4-5', '4 5', '4-75', '4 15 30']) expect(parsePaceStrict(s)).toBeNull();
  });
  // Bloco C, curtos (com o «4 15»): «4´15» (acento agudo), «0:04:15», «00:04:15» e «4::15» também são 4:15.
  it('«4´15», «0:04:15», «00:04:15» e «4::15» leem-se 4:15, também no ritmo estrito e com «/km»', () => {
    for (const s of ['4´15', '4´15"', '0:04:15', '00:04:15', '4::15', '0:04:15 /km']) {
      expect(parsePaceToSeconds(s)).toBe(255);
      expect(parsePaceStrict(s)).toBe(255);
      expect(paceProblem(s)).toBeNull();
    }
  });
  it('o contrário: «4.5», «4:5», «1:04:15», «0:4:5» e «4:::15» não se leem no ritmo estrito', () => {
    for (const s of ['4.5', '4:5', '1:04:15', '0:4:5', '4:::15', '4´5']) expect(parsePaceStrict(s)).toBeNull();
  });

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

  // 19.ª crítica, P2: «5'20» e «5m20» davam 5:00, e «520» 520 minutos, sem erro.
  it('lê os formatos de quem escreve à pressa, ou nada', () => {
    expect(parsePaceToSeconds("5'20")).toBe(320);
    expect(parsePaceToSeconds('5\'20"')).toBe(320);
    expect(parsePaceToSeconds('5m20')).toBe(320);
    expect(parsePaceToSeconds('5m20s')).toBe(320);
    expect(parsePaceToSeconds('5 min 20')).toBe(320);
    expect(parsePaceToSeconds('5:20 /km')).toBe(320);
    expect(parsePaceToSeconds('520')).toBe(320);
    expect(parsePaceToSeconds('5:20x')).toBeNull();
    expect(parsePaceToSeconds('5:20:00')).toBeNull();
    expect(parsePaceToSeconds('590')).toBeNull();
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
    expect(raceDistanceLabel(21.0975)).toBe('Meia maratona');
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

/* 16.ª crítica, P1: um só leitor de durações; «1h05» lia-se 1 minuto. */
describe('parseDurationToSeconds, o mesmo do ginásio', () => {
  it('«1h05», «1h30», «45 min», «45:30», «1:05:10»; «5:99» não se lê', async () => {
    const { parseDurationToSeconds } = await import('./run');
    expect(parseDurationToSeconds('1h05')).toBe(3900);
    expect(parseDurationToSeconds('1h30')).toBe(5400);
    expect(parseDurationToSeconds('45 min')).toBe(2700);
    expect(parseDurationToSeconds('45:30')).toBe(2730);
    expect(parseDurationToSeconds('1:05:10')).toBe(3910);
    expect(parseDurationToSeconds('5:99')).toBeNull();
  });
});
