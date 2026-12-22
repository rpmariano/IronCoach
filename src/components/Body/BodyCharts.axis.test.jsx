import React from 'react';
import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';

vi.mock('react-chartjs-2', () => ({ Line: () => <canvas /> }));
const { BodyMetricChart } = await import('./BodyCharts');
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
