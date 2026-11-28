import React from 'react';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { usePeriodStore, closestKind, sharedTabs } from './periodStore';
import { useCalendarPeriod } from '../utils/useCalendarPeriod';
import { setDesignV2 } from '../utils/designV2';
import { shortDateLabel, v2DateTicks } from '../utils/chartAxisV2';
import { racePriorityDescription } from '../utils/run';
import ExplainChartButton from '../components/BI/ExplainChartButton';

/* Pontos menores da 2.ª crítica (2026-11-28), só no v2: um período partilhado na Evolução, o eixo
   das datas nos gráficos, uma só etiqueta «Carol explica» e a linguagem sem inglês. Na v1, como
   sempre. */

const TODAY = '2026-11-28';
beforeEach(() => usePeriodStore.getState().reset());
afterEach(() => act(() => setDesignV2(false)));

describe('O período partilhado da Evolução (v2)', () => {
  it('o tipo mais próximo que um separador tem (em empate, o mais curto)', () => {
    expect(closestKind('ano', ['semana', 'mes', 'trimestre'])).toBe('trimestre');
    expect(closestKind('dia', ['semana', 'mes'])).toBe('semana');
    expect(closestKind('mes', ['semana'])).toBe('semana');
    expect(closestKind('mes', ['semana', 'mes'])).toBe('mes');
  });

  it('sharedTabs: o período que contém o fim do partilhado em cada separador', () => {
    const t = sharedTabs('ano', 0, TODAY);
    expect(t.corrida).toEqual({ kind: 'ano', offset: 0 });
    expect(t.ginasio).toEqual({ kind: 'trimestre', offset: 0 });
    expect(t.nutricao).toEqual({ kind: 'trimestre', offset: 0 });
    expect(t.hub).toEqual({ kind: 'semana', offset: 0 });
    // o mês passado: no Geral, a última semana de outubro.
    const p = sharedTabs('mes', -1, TODAY);
    expect(p.corrida).toEqual({ kind: 'mes', offset: -1 });
    expect(p.hub.kind).toBe('semana');
    expect(p.hub.offset).toBeLessThan(0);
  });

  it('v2: mudar o período num separador muda-o nos outros', () => {
    act(() => setDesignV2(true));
    act(() => usePeriodStore.getState().setKind('corrida', 'semana'));
    const s = usePeriodStore.getState();
    expect(s.shared).toEqual({ kind: 'semana', offset: 0 });
    for (const t of ['corrida', 'ginasio', 'nutricao', 'corpo', 'hub']) expect(s.tabs[t]).toEqual({ kind: 'semana', offset: 0 });
    act(() => usePeriodStore.getState().shift('nutricao', -1));
    expect(usePeriodStore.getState().tabs.corrida).toEqual({ kind: 'semana', offset: -1 });
  });

  it('v2: a seta num separador que mostra outro tipo desloca o partilhado no tipo dele', () => {
    act(() => setDesignV2(true));
    act(() => usePeriodStore.getState().setKind('corrida', 'ano'));
    expect(usePeriodStore.getState().tabs.ginasio.kind).toBe('trimestre');
    act(() => usePeriodStore.getState().shift('ginasio', -1));
    const s = usePeriodStore.getState();
    expect(s.shared).toEqual({ kind: 'ano', offset: -1 });
    expect(s.tabs.corrida).toEqual({ kind: 'ano', offset: -1 });
    expect(s.tabs.ginasio.kind).toBe('trimestre');
    // e para a frente volta ao ano atual; no atual, não passa ao futuro.
    act(() => usePeriodStore.getState().shift('ginasio', 1));
    expect(usePeriodStore.getState().shared).toEqual({ kind: 'ano', offset: 0 });
    act(() => usePeriodStore.getState().shift('ginasio', 1));
    expect(usePeriodStore.getState().shared).toEqual({ kind: 'ano', offset: 0 });
  });

  it('v1: cada separador com o seu, como sempre', () => {
    act(() => usePeriodStore.getState().setKind('corrida', 'semana'));
    const s = usePeriodStore.getState();
    expect(s.shared).toBeNull();
    expect(s.tabs.corrida.kind).toBe('semana');
    expect(s.tabs.ginasio.kind).toBe('mes');
    expect(s.tabs.corpo.kind).toBe('trimestre');
  });

  it('v2: um separador sem o tipo partilhado mostra o mais próximo, com uma nota', () => {
    act(() => setDesignV2(true));
    function Ginasio() {
      const cal = useCalendarPeriod('ginasio');
      return <p data-testid="nota">{cal.kind}|{cal.note || ''}</p>;
    }
    render(<Ginasio />);
    act(() => usePeriodStore.getState().setKind('corrida', 'ano'));
    expect(screen.getByTestId('nota')).toHaveTextContent('trimestre|O Ginásio não tem a vista por ano: mostro o trimestre que a contém.');
  });
});

describe('O eixo das datas (v2)', () => {
  it('as datas curtas a partir dos rótulos de sempre', () => {
    expect(shortDateLabel('seg 3 nov')).toBe('3 nov');
    expect(shortDateLabel('03 Nov')).toBe('3 nov');
    expect(shortDateLabel('3 – 9 nov')).toBe('3 nov');
    expect(shortDateLabel('Sem data')).toBe('Sem data');
  });
  it('na v1 os gráficos ficam sem eixo; no v2 ficam com as datas', () => {
    expect(v2DateTicks()).toBeNull();
    act(() => setDesignV2(true));
    const t = v2DateTicks();
    expect(t.display).toBe(true);
    expect(t.maxTicksLimit).toBe(4);
    expect(t.callback.call({ getLabelForValue: () => 'ter 4 nov' }, 0)).toBe('4 nov');
  });
});

describe('«Carol explica» e a linguagem (v2)', () => {
  const explain = { title: 'Distância por dia', series: [] };
  it('v2: «Carol explica»; v1: «Pedir à Carol que explique»', () => {
    act(() => setDesignV2(true));
    const { unmount } = render(<ExplainChartButton explain={explain} />);
    expect(screen.getByTestId('explain-chart')).toHaveTextContent('Carol explica');
    expect(screen.getByTestId('explain-chart')).toHaveAccessibleName('Carol explica o gráfico «Distância por dia»');
    unmount();
    act(() => setDesignV2(false));
    render(<ExplainChartButton explain={explain} />);
    expect(screen.getByTestId('explain-chart')).toHaveTextContent('Pedir à Carol que explique');
  });

  it('a prioridade principal: «afinação» no v2, sem travessão nas duas', () => {
    expect(racePriorityDescription('a')).toBe('Objetivo da época: leva taper completo.');
    act(() => setDesignV2(true));
    expect(racePriorityDescription('a')).toBe('Objetivo da época: leva afinação completa.');
  });
});
