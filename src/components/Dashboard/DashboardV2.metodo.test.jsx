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

  it('só com a frase do número: nada fica', () => {
    expect(withoutHeroNumber('Esta semana: 3 corridas e 24,5 km.', { n: '24,5' })).toBe('');
  });

  it('o número à letra e inteiro: «24,5» não apanha «124,5» nem «24,55»', () => {
    const t = 'O volume desceu de 124,5 para 24,55 km.';
    expect(withoutHeroNumber(t, { n: '24,5' })).toBe(t);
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
