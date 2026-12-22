import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { withoutHeroNumber, countPattern } from './DashboardV2';
import PeriodSummary from '../BI/period/PeriodSummary';

/* A Evolução menos prolixa (5.ª crítica, P2): as notas de método num detalhe fechado, e a frase da
   Carol sem repetir o número do herói. */

describe('withoutHeroNumber', () => {
  it('tira a frase que repete o número do herói e deixa o resto', () => {
    const hero = { n: '24,5', u: 'km' };
    expect(withoutHeroNumber('Esta semana: 3 corridas e 24,5 km. A carga está onde deve estar.', hero))
      .toBe('A carga está onde deve estar.');
  });

  it('a contagem do herói, com algarismos ou por extenso, também não se repete', () => {
    const hero = { n: '20,0', also: [countPattern(2, 'corrida')] };
    const t = 'Tenho duas corridas registadas em dezembro. Para te dizer se a carga está certa preciso de corridas em 3 das últimas 4 semanas.';
    expect(withoutHeroNumber(t, hero)).toBe('Para te dizer se a carga está certa preciso de corridas em 3 das últimas 4 semanas.');
    expect(withoutHeroNumber('Dezembro: 2 corridas.', hero)).toBe('');
    expect(withoutHeroNumber('Faltam duas semanas.', hero)).toBe('Faltam duas semanas.');
  });

  // 19.ª crítica, P2: «o peso quase não mexeu: em 14 dias.»
  it('os dois pontos que apresentavam o número saem com ele', () => {
    const t = 'Entre a primeira e a última pesagem o peso quase não mexeu: 80,0 e 80,1 kg, em 14 dias.';
    expect(withoutHeroNumber(t, { n: '80,1', u: 'kg' })).toBe('Entre a primeira e a última pesagem o peso quase não mexeu, em 14 dias.');
  });

  it('só com a frase do número: nada fica', () => {
    expect(withoutHeroNumber('Esta semana: 3 corridas e 24,5 km.', { n: '24,5' })).toBe('');
  });

  it('o número à letra e inteiro: «24,5» não apanha «124,5» nem «24,55»', () => {
    const t = 'O volume desceu de 124,5 para 24,55 km.';
    expect(withoutHeroNumber(t, { n: '24,5' })).toBe(t);
  });

  /* Revisão de fc12098a: frases reais da demo e os dois casos do veredito. */
  it('o número num parêntese (demo ?carga=1): sai o parêntese, o veredito e a razão ficam', () => {
    const t = 'Estás a subir mais depressa do que o corpo assenta. Nos últimos 7 dias correste 1,31× a tua média semanal das últimas 4 semanas (23,1 vs 17,6 km), e o limite seguro é 1,3×.';
    expect(withoutHeroNumber(t, { n: '23,1', also: [countPattern(3, 'corrida')] })).toBe(
      'Estás a subir mais depressa do que o corpo assenta. Nos últimos 7 dias correste 1,31× a tua média semanal das últimas 4 semanas, e o limite seguro é 1,3×.',
    );
  });

  it('o número num troço com o veredito: sai só o troço («acima do teu ritmo habitual» fica)', () => {
    const hero = { n: '24,5', also: [countPattern(3, 'corrida')] };
    expect(withoutHeroNumber('3 corridas e 24,5 km, acima do teu ritmo habitual.', hero)).toBe('Acima do teu ritmo habitual.');
    expect(withoutHeroNumber('Em novembro o peso subiu 0,3 kg por semana, até 74,2 kg.', { n: '74,2' }))
      .toBe('Em novembro o peso subiu 0,3 kg por semana.');
  });

  it('a frase que é só a repetição (com o âmbito) sai inteira', () => {
    expect(withoutHeroNumber('O peso sobe 0,3 kg por semana, a caminho do objetivo de 72,0 kg. Estás em 74,2 kg.', { n: '74,2' }))
      .toBe('O peso sobe 0,3 kg por semana, a caminho do objetivo de 72,0 kg.');
  });

  it('Ginásio: um inteiro curto só se apanha como contagem («três treinos»), não solto', () => {
    const hero = { n: '3', also: [countPattern(3, 'treino', { fem: false })] };
    const t = 'Vais ao ginásio o suficiente: 2 sessões de força por semana em 3 das últimas 4 semanas completas.';
    expect(withoutHeroNumber(t, hero)).toBe(t);
    expect(withoutHeroNumber('Fizeste três treinos. O alvo são duas sessões de força.', hero)).toBe('O alvo são duas sessões de força.');
    expect(withoutHeroNumber('Esta semana, 3 treinos.', hero)).toBe('');
    const dois = { n: '2', also: [countPattern(2, 'treino', { fem: false })] };
    expect(withoutHeroNumber('Dois treinos esta semana. Bom ritmo.', dois)).toBe('Bom ritmo.');
  });

  /* 2.ª revisão (14b6cb64). */
  it('Nutrição abaixo de 1000 kcal: o inteiro com a unidade («850 kcal») apanha-se; solto não', () => {
    const hero = { n: '850', u: 'kcal' };
    expect(withoutHeroNumber('Comeste em média 850 kcal por dia. Ficas curto nas calorias: 40% do alvo.', hero))
      .toBe('Ficas curto nas calorias: 40% do alvo.');
    expect(withoutHeroNumber('Em 850 metros não há nada.', hero)).toBe('Em 850 metros não há nada.');
  });

  it('Corpo: a contagem de avaliações (algarismos ou por extenso, singular ou plural) não se repete', () => {
    const tres = { n: '3', u: 'avaliações', also: [countPattern(3, null, { nounRe: 'avalia(?:ção|ções)' })] };
    expect(withoutHeroNumber('Tens três avaliações neste período. O peso desceu.', tres)).toBe('O peso desceu.');
    const uma = { n: '1', u: 'avaliação', also: [countPattern(1, null, { nounRe: 'avalia(?:ção|ções)' })] };
    expect(withoutHeroNumber('Uma avaliação em dezembro.', uma)).toBe('');
    expect(withoutHeroNumber('Em 3 das últimas 4 semanas pesaste-te.', tres)).toBe('Em 3 das últimas 4 semanas pesaste-te.');
  });

  it('um veredito curto não é âmbito: «Bom ritmo, 3 treinos.» fica «Bom ritmo.»; só o âmbito sai', () => {
    const hero = { n: '3', u: 'treinos', also: [countPattern(3, 'treino', { fem: false })] };
    expect(withoutHeroNumber('Bom ritmo, 3 treinos.', hero)).toBe('Bom ritmo.');
    expect(withoutHeroNumber('Este mês, até agora: 3 treinos.', hero)).toBe('');
  });

  it('cortado o 1.º troço, a frase não começa por «e»', () => {
    expect(withoutHeroNumber('3 corridas e 24,5 km, e o ritmo subiu.', { n: '24,5' })).toBe('O ritmo subiu.');
  });

  it('as horas («10:40») não partem a frase', () => {
    expect(withoutHeroNumber('Partida às 10:40, com 24,5 km de prova.', { n: '24,5' })).toBe('Partida às 10:40.');
    // Sem a proteção dos dois pontos, ficava «Às 10.»: a frase inteira é a repetição.
    expect(withoutHeroNumber('Às 10:40 já tinhas 24,5 km.', { n: '24,5' })).toBe('');
  });

  it('sem herói (ou herói vazio), a frase fica como está', () => {
    expect(withoutHeroNumber('Sem corridas esta semana.', null)).toBe('Sem corridas esta semana.');
    expect(withoutHeroNumber('', { n: '3' })).toBe('');
  });
});

describe('PeriodSummary: as notas de método', () => {
  it('ficam num detalhe fechado, «Como se conta»', () => {
    render(<PeriodSummary title="Esta semana" notes={['A carga é a de hoje.']} />);
    const det = screen.getByTestId('summary-notes');
    expect(det.tagName).toBe('DETAILS');
    expect(det).not.toHaveAttribute('open');
    expect(det.querySelector('summary')).toHaveTextContent('Como se conta');
    expect(det).toHaveTextContent('A carga é a de hoje.');
  });

  it('sem notas, sem detalhe', () => {
    render(<PeriodSummary title="Esta semana" />);
    expect(screen.queryByTestId('summary-notes')).toBeNull();
  });
});
