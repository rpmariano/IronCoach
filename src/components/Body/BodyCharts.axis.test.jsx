import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

const lineProps = [];
vi.mock('react-chartjs-2', () => ({ Line: (props) => { lineProps.push(props); return <canvas />; } }));
const { BodyMetricChart, WeightTrendChart } = await import('./BodyCharts');
const { BODY_METRICS } = await import('../../utils/body');

/* 19.ª crítica, P1: o mínimo e o máximo nos cantos de baixo liam-se como datas, ao contrário da linha. */
describe('BodyMetricChart — os eixos', () => {
  it('os valores na vertical (máximo em cima) e as datas do período em baixo', () => {
    const metric = BODY_METRICS[0];
    const row = { series: [{ date: '2026-12-01', value: 74.3 }, { date: '2026-12-15', value: 74.1 }] };
    render(<BodyMetricChart metric={metric} row={row} period={{ start: '2026-12-01', end: '2026-12-31' }} todayISO="2026-12-22" />);
    const [top, bottom] = screen.getByTestId('chart-frame-value-axis').querySelectorAll('span');
    expect(top.textContent).toMatch(/74,3/);
    expect(bottom.textContent).toMatch(/74,1/);
    const x = screen.getByTestId('chart-frame-axis');
    expect(x).toHaveTextContent('1 dez');
    expect(x).toHaveTextContent('31 dez');
  });
});

/* 20.ª crítica, P2: a escala real ia de 74,0 a 75,6 e os rótulos diziam 74,2–75,0 (o «grace» e os limites
   redondos do Chart.js). A escala vai agora exatamente dos rótulos. */
describe('os rótulos do eixo são a escala do gráfico', () => {
  it('peso: a escala vai do mínimo ao máximo do que se desenha, os pontos e a linha, e os rótulos dizem o mesmo', () => {
    lineProps.length = 0;
    const points = [{ date: '2026-12-01', weight: 74.4 }, { date: '2026-12-08', weight: 75.0 }, { date: '2026-12-15', weight: 74.2 }];
    const weight = { sufficient: true, points, line: [{ date: '2026-12-01', weight: 74.9 }, { date: '2026-12-15', weight: 75.2 }], latest: points[2], trend: {} };
    render(<WeightTrendChart weight={weight} period={{ start: '2026-12-01', end: '2026-12-31' }} todayISO="2026-12-22" />);
    const y = lineProps.at(-1).options.scales.y;
    expect([y.min, y.max]).toEqual([74.2, 75.2]);
    expect(y.grace).toBeUndefined();
    const [top, bottom] = screen.getByTestId('chart-frame-value-axis').querySelectorAll('span');
    expect(top.textContent).toMatch(/75,2/);
    expect(bottom.textContent).toMatch(/74,2/);
  });

  it('métrica: a escala vai do mínimo ao máximo das leituras', () => {
    lineProps.length = 0;
    const row = { series: [{ date: '2026-12-01', value: 74.3 }, { date: '2026-12-15', value: 74.1 }] };
    render(<BodyMetricChart metric={BODY_METRICS[0]} row={row} period={{ start: '2026-12-01', end: '2026-12-31' }} todayISO="2026-12-22" />);
    const y = lineProps.at(-1).options.scales.y;
    expect([y.min, y.max]).toEqual([74.1, 74.3]);
  });

  it('com uma leitura só, sem limites fixos (não há escala a dizer)', () => {
    lineProps.length = 0;
    const row = { series: [{ date: '2026-12-01', value: 74.3 }] };
    render(<BodyMetricChart metric={BODY_METRICS[0]} row={row} period={{ start: '2026-12-01', end: '2026-12-31' }} todayISO="2026-12-22" />);
    const y = lineProps.at(-1).options.scales.y;
    expect(y.min).toBeUndefined();
  });
});
