import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isIsometricExercise } from '@formulas/isometric.ts';
import { EXERCISE_GUIDE, findExerciseGuide, normalizeExerciseName } from './exerciseGuide.js';

const idOf = (name) => findExerciseGuide(name)?.id ?? null;
const texts = (g) => [...g.steps, g.mistake];

describe('catálogo «Como se faz»', () => {
  it('cada exercício tem tudo, com 3 ou 4 passos curtos e um só erro', () => {
    for (const g of EXERCISE_GUIDE) {
      expect(g.id, g.name).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(g.steps.length, g.name).toBeGreaterThanOrEqual(3);
      expect(g.steps.length, g.name).toBeLessThanOrEqual(4);
      for (const t of texts(g)) {
        expect(t, g.name).toMatch(/^[A-ZÀ-Ú].*\.$/);
        expect(t.length, `${g.name}: ${t}`).toBeLessThanOrEqual(110);
        // Uma frase só em cada linha.
        expect(t.slice(0, -1), `${g.name}: ${t}`).not.toMatch(/[.!?]/);
      }
    }
    expect(new Set(EXERCISE_GUIDE.map((g) => g.id)).size).toBe(EXERCISE_GUIDE.length);
  });

  it('só execução: sem cargas, dor, lesões, promessas nem tratamento por você', () => {
    const forbidden = /\b(\d+ ?(kg|%)|1rm|rpe|dor(es)?|les(ão|ões|iona\w*)|médico|fisioterap\w*|previne|evita les\w*|queima\w*|emagrec\w*|você|seu|sua|joelheira)\b/i;
    // PT-PT: sem gerúndio nem palavras do português do Brasil.
    const brazilian = /\b(quadril|bumbum|glúteo máximo|esteira|tela|mantendo|empurrando|descendo|subindo|puxando|respirando|apoiando)\b/i;
    // Serve a um atleta e a uma atleta.
    const masculine = /\b(parado|agarrado|sentado|deitado|todo encolhido|(fica\w*|senta-te|outra vez) direito)\b/i;
    for (const g of EXERCISE_GUIDE) {
      for (const t of texts(g)) {
        expect(t, g.name).not.toMatch(masculine);
        expect(t, g.name).not.toMatch(forbidden);
        expect(t, g.name).not.toMatch(brazilian);
      }
    }
  });

  it('os músculos são camadas que existem em public/carol-anatomia', () => {
    for (const g of EXERCISE_GUIDE) {
      expect(g.muscles.length, g.name).toBeGreaterThan(0);
      expect(new Set(g.muscles).size, g.name).toBe(g.muscles.length);
      for (const m of g.muscles) {
        expect(m, g.name).not.toBe('base');
        expect(existsSync(resolve(process.cwd(), 'public/carol-anatomia', `anatomia_${m}.webp`)), `${g.name}: ${m}`).toBe(true);
      }
    }
  });

  it('o lado é a metade da imagem onde o músculo principal aparece', () => {
    // As camadas que só acendem numa das metades (as outras acendem nas duas).
    const onlyOn = { peito: 'frente', biceps: 'frente', costas: 'costas', triceps: 'costas', gluteos: 'costas' };
    for (const g of EXERCISE_GUIDE) {
      expect(['frente', 'costas'], g.name).toContain(g.lado);
      expect(g.lado, g.name).toBe(onlyOn[g.muscles[0]] ?? g.lado);
    }
    const sideOf = (id) => EXERCISE_GUIDE.find((g) => g.id === id).lado;
    // A mesma camada, com o músculo principal em lados diferentes.
    expect([sideOf('cadeira-extensora'), sideOf('cadeira-flexora')]).toEqual(['frente', 'costas']);
    expect([sideOf('tibial-anterior'), sideOf('elevacao-gemeos')]).toEqual(['frente', 'costas']);
    expect([sideOf('elevacoes-laterais'), sideOf('face-pull')]).toEqual(['frente', 'costas']);
    expect([sideOf('prancha'), sideOf('bird-dog')]).toEqual(['frente', 'costas']);
  });

  it('«trabalha» manda sobre os nomes das camadas só onde eles enganam', () => {
    const own = Object.fromEntries(EXERCISE_GUIDE.filter((g) => 'trabalha' in g).map((g) => [g.id, g.trabalha]));
    expect(own).toEqual({
      'tibial-anterior': 'frente da perna', 'soleo-sentado': 'sóleo', 'flexores-anca': 'flexores da anca', 'mobilidade-tornozelo': 'tornozelo e gémeos',
    });
    expect(findExerciseGuide('Tibial').trabalha).toBe('frente da perna');
    expect(findExerciseGuide('Leg press').trabalha).toBeNull();
  });

  it('um isométrico diz para contar segundos; os outros não', () => {
    const seconds = EXERCISE_GUIDE.filter((g) => g.steps.some((s) => /[Cc]onta os segundos/.test(s))).map((g) => g.id);
    const isometric = EXERCISE_GUIDE.filter((g) => isIsometricExercise(g.name)).map((g) => g.id);
    // O alongamento também se conta em segundos, mas não é um isométrico de força.
    expect(seconds.filter((id) => id !== 'flexores-anca').sort()).toEqual(
      [...new Set([...isometric.filter((id) => id !== 'prancha-toque-ombros')])].sort(),
    );
  });

  it('um exercício de um lado de cada vez diz para contar cada lado', () => {
    for (const id of [
      'peso-morto-uma-perna', 'ponte-gluteos-uma-perna', 'passo-lateral-elastico', 'clamshell', 'bulgaro', 'lunges', 'lunges-atras', 'step-up',
      'copenhagen-plank', 'dead-bug', 'pallof-press', 'pallof-hold', 'prancha-lateral', 'prancha-toque-ombros', 'bird-dog', 'mountain-climbers',
      'remada-halter', 'rotacao-externa-elastico', 'mobilidade-90-90', 'flexores-anca', 'mobilidade-tornozelo',
    ]) {
      const g = EXERCISE_GUIDE.find((e) => e.id === id);
      expect(g?.steps.at(-1), id).toMatch(/[Cc]onta .*cada lado\.$/);
    }
  });
});

describe('findExerciseGuide', () => {
  it('nenhum nome aponta para dois exercícios', () => {
    const owner = new Map();
    for (const g of EXERCISE_GUIDE) {
      for (const name of [g.name, ...g.aliases]) {
        const key = normalizeExerciseName(name);
        expect(key, name).not.toBe('');
        expect(owner.get(key) ?? g.id, `«${name}» serve a dois exercícios`).toBe(g.id);
        owner.set(key, g.id);
        expect(idOf(name), name).toBe(g.id);
      }
    }
  });

  it('um nome que serve a mais de uma versão diz qual é a explicada', () => {
    const wide = {
      'Supino com barra': ['Supino', 'supinos', 'Supino reto', 'Supino plano', 'Supino horizontal', 'Bench press', 'Flat bench press'],
      'Chest press': ['Press de peito'],
      'Fundos nas paralelas': ['Fundos', 'Dips', 'Triceps dip'],
      'Remada com halter': ['Remada com halteres', 'REMADA (halteres)', 'Remada unilateral', 'Remada a um braço', 'Dumbbell row', 'Single arm row',
        'Remada com um braço', 'Remo com halteres', 'Remo unilateral', 'Remo a um braço', 'Remo com um braço', 'One arm row'],
      'Cadeira flexora': ['Leg curl'],
      'Puxada à frente': ['Puxada', 'Puxada alta', 'Puxada na polia', 'Puxada na polia alta', 'Pulldown'],
      'Elevações na barra': ['Elevações'],
      'Rotação externa com elástico': ['Rotação externa do ombro', 'Rotadores do ombro'],
      Agachamento: ['Agachamento com halteres', 'Dumbbell squat'],
      'Ponte de glúteos': ['Ponte'],
      'Hip thrust': ['Hip thrust na máquina', 'Hip Thrust (Machine)'],
      'Nórdico assistido': ['Nórdico', 'Curl nórdico', 'Nordic curl', 'Nordic hamstring curl', 'Nordic hamstring', 'Flexão nórdica'],
      'Kettlebell swing': ['Swing'],
      'Pallof press': ['Pallof', 'Pallof com elástico', 'Pallof na polia'],
      'Alongamento dos flexores da anca': ['Flexores da anca'],
      'Mobilidade do tornozelo': ['Tornozelo'],
    };
    for (const [version, names] of Object.entries(wide)) {
      for (const n of names) {
        const g = findExerciseGuide(n);
        expect([g?.name, g?.versao], n).toEqual([version, version]);
      }
    }
    // Todos os outros nomes, a começar pelo próprio, já dizem a versão.
    const known = new Set(Object.values(wide).flat());
    for (const g of EXERCISE_GUIDE) {
      for (const n of [g.name, ...g.aliases]) if (!known.has(n) && n !== 'Hip thrust (Machine)') expect(findExerciseGuide(n).versao, n).toBeNull();
    }
    for (const n of ['Remada com halter', 'Remo com halter', 'Supino com barra', 'Supino com halteres', 'Hip thrust', 'Fundos nas paralelas']) {
      expect(findExerciseGuide(n).versao, n).toBeNull();
    }
    // O mesmo nome devolve sempre o mesmo objeto, com os mesmos campos nos dois casos.
    expect(findExerciseGuide('Supino')).toBe(findExerciseGuide('supino'));
    expect(Object.keys(findExerciseGuide('Supino')).sort())
      .toEqual(['aliases', 'id', 'lado', 'mistake', 'muscles', 'name', 'steps', 'trabalha', 'versao']);
  });

  it('os pares perigosos não se confundem', () => {
    expect([idOf('Peso morto'), idOf('Peso morto romeno'), idOf('Peso morto a uma perna')]).toEqual(['peso-morto', 'peso-morto-romeno', 'peso-morto-uma-perna']);
    expect([idOf('Prancha'), idOf('Prancha lateral'), idOf('Prancha com joelhos apoiados'), idOf('Prancha com toque nos ombros')])
      .toEqual(['prancha', 'prancha-lateral', 'prancha-joelhos', 'prancha-toque-ombros']);
    expect([idOf('Remada sentada'), idOf('Remada com halter'), idOf('Remo')]).toEqual(['remada-sentada', 'remada-halter', 'remo-ergometro']);
    expect([idOf('Elevação de gémeos'), idOf('Sóleo sentado'), idOf('Gémeos na máquina')]).toEqual(['elevacao-gemeos', 'soleo-sentado', 'gemeos-maquina']);
    expect([idOf('Press de ombros'), idOf('Chest press'), idOf('Leg press'), idOf('Pallof press')]).toEqual(['press-ombros', 'chest-press', 'leg-press', 'pallof-press']);
    expect([idOf('Supino com barra'), idOf('Supino com halteres')]).toEqual(['supino-barra', 'supino-halteres']);
    expect([idOf('Cadeira extensora'), idOf('Cadeira flexora')]).toEqual(['cadeira-extensora', 'cadeira-flexora']);
    expect([idOf('Abdutora'), idOf('Adutora')]).toEqual(['abdutora', 'adutora']);
    expect([idOf('Agachamento'), idOf('Agachamento na parede'), idOf('Agachamento búlgaro'), idOf('Agachamento com salto')])
      .toEqual(['agachamento', 'wall-sit', 'bulgaro', 'agachamento-salto']);
    expect([idOf('Elevações'), idOf('Elevações laterais'), idOf('Elevações assistidas')]).toEqual(['elevacoes-barra', 'elevacoes-laterais', 'elevacoes-assistidas']);
    expect([idOf('Flexões'), idOf('Flexões com joelhos apoiados')]).toEqual(['flexoes', 'flexoes-joelhos']);
    expect([idOf('Afundos'), idOf('Fundos')]).toEqual(['lunges', 'fundos-paralelas']);
    expect([idOf('Lunges'), idOf('Lunges para trás')]).toEqual(['lunges', 'lunges-atras']);
    expect([idOf('Hip thrust'), idOf('Ponte de glúteos'), idOf('Ponte de glúteos a uma perna')]).toEqual(['hip-thrust', 'ponte-gluteos', 'ponte-gluteos-uma-perna']);
    expect([idOf('Bicicleta'), idOf('Bicicleta elíptica'), idOf('Air bike')]).toEqual(['bicicleta', 'eliptica', 'air-bike']);
    expect([idOf('Pallof press'), idOf('Pallof hold')]).toEqual(['pallof-press', 'pallof-hold']);
  });

  it('a palavra de ligação decide: as mesmas palavras não chegam', () => {
    const cases = {
      // Em cima das pontas dos pés trabalham os gémeos; levantar as pontas é o tibial.
      'Elevação na ponta dos pés': 'elevacao-gemeos', 'Elevação em pontas dos pés': 'elevacao-gemeos', 'Elevações nas pontas dos pés': 'elevacao-gemeos',
      'Elevação de pontas dos pés': null, 'Elevação das pontas dos pés': null, 'Elevação pontas pés': null, 'Elevação ponta dos pés': null,
      'Elevação dos calcanhares': 'elevacao-gemeos', 'Elevação nos calcanhares': null,
      // Dobrar o joelho não é a flexão de braços.
      'Flexão do joelho': null, 'Flexão de joelho': null, 'Flexão de joelhos': null, 'Flexões de joelhos': null, 'Flexão joelho': null, 'Flexões nos joelhos': null,
      'Flexões com os joelhos no chão': 'flexoes-joelhos',
      // Subir não é descer.
      'Salto à caixa': 'saltos-caixa', 'Saltos para a caixa': 'saltos-caixa', 'Salto da caixa': null, 'Saltos de caixa': null,
      'Subida à caixa': 'step-up', 'Subidas para o banco': 'step-up', 'Subida da caixa': null, 'Subida do banco': null,
      'Lunges para a frente': 'lunges', 'Lunges para trás': 'lunges-atras',
      'Bicicleta de ar': 'air-bike', 'Bicicleta no ar': null,
      'Elevações na barra': 'elevacoes-barra', 'Elevações com barra': null, 'Elevação com barra': null, 'Elevações': 'elevacoes-barra', 'Elevação': null,
      'Elevação de pernas na barra': 'elevacao-pernas-suspensao', 'Elevação de pernas com barra': null,
      // Onde não muda o exercício, ou falta, continua a abrir.
      'Tríceps polia': 'triceps-polia', 'Tríceps à polia': 'triceps-polia', 'Tríceps na corda': 'triceps-polia', 'Press ombros': 'press-ombros',
      'Supino na barra': 'supino-barra', 'Curl bíceps halteres': 'curl-biceps', 'Leg press em máquina': 'leg-press', 'Prancha de Copenhaga': 'copenhagen-plank',
    };
    for (const [n, id] of Object.entries(cases)) expect(idOf(n), n).toBe(id);
  });

  it('«cada perna» e «cada lado» só abrem o que se faz de um lado de cada vez', () => {
    const cases = {
      'Prancha (cada lado)': null, 'Prancha de cada lado': null, 'Prancha lateral (cada lado)': 'prancha-lateral',
      'Peso morto (cada perna)': 'peso-morto-uma-perna', 'Peso morto (cada lado)': 'peso-morto-uma-perna', 'Peso morto romeno (cada perna)': 'peso-morto-uma-perna',
      'Peso morto a uma perna (cada perna)': 'peso-morto-uma-perna',
      'Ponte (cada perna)': 'ponte-gluteos-uma-perna', 'Ponte de glúteos por perna': 'ponte-gluteos-uma-perna',
      'Remada (cada braço)': 'remada-halter', 'Remada com halter (cada braço)': 'remada-halter',
      'Agachamento (cada perna)': null, 'Leg press (cada perna)': null, 'Hip thrust (cada perna)': null, 'Elevação de gémeos (cada perna)': null,
      'Curl de bíceps (cada braço)': null, 'Flexões (cada lado)': null,
      // A perna não é o ombro, nem o braço a perna.
      'Rotação externa com elástico (cada lado)': 'rotacao-externa-elastico', 'Rotação externa com elástico (cada perna)': null, 'Búlgaro (cada braço)': null,
    };
    for (const [n, id] of Object.entries(cases)) expect(idOf(n), n).toBe(id);
    const perSide = /cada lado\.$/;
    for (const g of EXERCISE_GUIDE) {
      for (const n of [g.name, ...g.aliases]) {
        for (const s of ['(cada lado)', '(cada perna)', 'por lado', '(cada braço)']) {
          const found = findExerciseGuide(`${n} ${s}`);
          if (found) expect(found.steps.at(-1), `${n} ${s}`).toMatch(perSide);
        }
      }
    }
  });

  it('maiúsculas, acentos, plurais, hífenes, parênteses e «cada lado» não contam', () => {
    for (const n of ['LEG PRESS', 'leg  press', 'Leg-press', 'Leg Press (Machine)', ' leg press. ']) expect(idOf(n), n).toBe('leg-press');
    for (const n of ['gluteos ponte', 'ponte glúteos', 'Pontes de Glúteos']) expect(idOf(n), n).toBe(n.startsWith('gluteos') ? null : 'ponte-gluteos');
    for (const n of ['Wall-sit', 'wall sits']) expect(idOf(n), n).toBe('wall-sit');
    for (const n of ['Supino (Barra)', 'supino  reto', 'Supinos']) expect(idOf(n), n).toBe('supino-barra');
    for (const n of ['extensoes de perna', 'Extensões de Pernas']) expect(idOf(n), n).toBe('cadeira-extensora');
    for (const n of ['Búlgaro (cada perna)', 'bulgaro com halteres', 'Búlgaro por lado']) expect(idOf(n), n).toBe('bulgaro');
    for (const n of ['Farmer’s walk', "farmer's carry"]) expect(idOf(n), n).toBe('farmer-walk');
    expect(idOf('Peso morto romeno com halteres')).toBe('peso-morto-romeno');
  });

  it('antes nada do que a explicação de outro: nomes parecidos, vagos ou de fora dão null', () => {
    for (const n of [
      'Peso morto sumo', 'Prancha com peso', 'Prancha RKC', 'Plank walk', 'Remada', 'Remada isométrica', 'Remada alta', 'Supino inclinado', 'Supino declinado',
      'Gémeos', 'Bíceps', 'Tríceps', 'Pernas', 'Extensões', 'Mesa flexora', 'Leg curl deitado', 'Lying leg curl', 'Flexão de pernas', 'Remo na máquina', 'Elevação com elástico', 'Agachamento isométrico', 'Agachamento com pausa isométrica', 'Agachamento frontal',
      'Copenhagen adductor raise', 'Hollow body rocks', 'Bird dog hold', 'Superman hold', 'Flexão isométrica', 'Press militar', 'Abertura com elástico',
      'Elevação frontal', 'Fundos no banco', 'Press', 'Piscina', 'Pilates', '', '   ', '()', null, undefined, 42, {},
    ]) expect(findExerciseGuide(n), String(n)).toBeNull();
  });

  it('os nomes correntes abrem o exercício certo', () => {
    const cases = {
      'Remo com halter': 'remada-halter', 'Remo unilateral': 'remada-halter', 'Remo a um braço': 'remada-halter', 'Remo (cada braço)': 'remada-halter',
      'Remo sentado': 'remada-sentada', 'Remo baixo': 'remada-sentada', 'Remo na polia baixa': 'remada-sentada',
      Remo: 'remo-ergometro', 'Máquina de remo': 'remo-ergometro', 'Remo ergómetro': 'remo-ergometro',
      'Leg curl': 'cadeira-flexora', 'Leg curl (cada perna)': null, 'Press de pernas': 'leg-press', 'Avanços': 'lunges', 'Avanços para trás': 'lunges-atras',
      'Gémeos de pé': 'elevacao-gemeos', 'Gémeos de pé na máquina': 'gemeos-maquina', 'Gémeos sentado na máquina': 'soleo-sentado',
      'Puxada frontal': 'puxada-frente', 'Pushdown': 'triceps-polia', 'Elevação de pernas suspenso': 'elevacao-pernas-suspensao',
      // O plural de «-up» em qualquer nome.
      'Step-ups sem carga': 'step-up', 'Step-ups com halteres': 'step-up', 'Knee push-ups': 'flexoes-joelhos', 'Assisted pull-ups': 'elevacoes-assistidas',
    };
    for (const [n, id] of Object.entries(cases)) expect(idOf(n), n).toBe(id);
  });

  it('cobre os exercícios que a Carol prescreve (prompt da coach-chat)', () => {
    for (const n of [
      'Leg press', 'Agachamento', 'Step-up', 'Cadeira extensora', 'Peso morto romeno', 'Cadeira flexora', 'Ponte', 'Hip thrust', 'Nórdico assistido',
      'Abdutora', 'Passo lateral com elástico', 'Clamshell', 'Búlgaro', 'Lunges', 'Peso morto a uma perna', 'Saltos à caixa baixa', 'Skipping',
      'Saltos a pés juntos', 'Elevação de gémeos', 'Sóleo sentado', 'Tibial anterior', 'Dead bug', 'Hollow hold', 'Pallof press', 'Prancha',
      'Prancha lateral', 'Supino com barra', 'Supino com halteres', 'Chest press', 'Flexões', 'Remada sentada', 'Remada com halter', 'Puxada à frente',
      'Elevações assistidas', 'Pull-over', 'Press de ombros', 'Elevações laterais', 'Face pull', 'Curl de bíceps', 'Tríceps na polia', 'Fundos',
      'Farmer walk', 'Suspensão na barra', 'Rotação externa com elástico', 'Y-T-W', '90/90', 'Flexores da anca', 'Abertura da anca com elástico',
      'Mobilidade do tornozelo', 'Wall sit', 'Dead hang', 'Bird dog', 'Mountain climbers', 'Adutora', 'Hip thrust na máquina', 'Step-ups',
      'Búlgaro sem carga', 'Peso morto a uma perna sem carga', 'Bicicleta', 'Remo', 'Passadeira', 'Elíptica', 'Air bike', 'Trenó',
      'Step-ups sem carga', 'Step-ups sem carga nas mãos', 'Lunges sem carga nas mãos',
    ]) expect(findExerciseGuide(n), n).not.toBeNull();
  });
});
