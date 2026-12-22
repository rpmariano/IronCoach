import React, { useMemo } from 'react';
import { Line } from 'react-chartjs-2';
import ChartJS from '../../lib/chartSetup';
import ChartFrame from '../BI/ChartFrame';
import { fmtNumber } from '../../utils/verdicts/shared';
import { elevationSeries } from '../../utils/courseMap';
import { chartAccent, chartAccentHex, chartGrid, chartTooltip } from '../../utils/chartTheme';

/* O perfil de altitude do percurso: o [dist_km, alt_m] do `track` do perfil do GPX (até 1000
   pontos a distâncias iguais), reamostrado para ~300 (utils/courseMap.js, elevationSeries),
   no padrão dos outros gráficos: ChartFrame com o número grande (o D+), a legenda, os extremos do
   eixo em HTML e o «Pedir à Carol que explique». Carrega-se por React.lazy (CourseProfilePanel):
   o Chart.js só chega ao hub da prova quando há percurso. */

/* A cor pelo token do tema (19.ª crítica, P2): o #fbbf24 fixo ficava a ~1,7:1 sobre o branco do Claro,
   onde o --race é #8f5606. Os números do eixo a 12 px, e o eixo acaba na distância da prova. */
export default function CourseElevationChart({ profile, raceName = null }) {
  const pts = useMemo(() => elevationSeries(profile?.track), [profile]);
  const dist = Number(profile?.distance_km) || (pts.length ? pts[pts.length - 1][0] : 0);
  const race = chartAccentHex('--race');

  const data = useMemo(() => ({
    labels: pts.map((p) => p[0]),
    datasets: [{
      label: 'Altitude',
      data: pts.map((p) => p[1]),
      borderColor: race,
      backgroundColor: chartAccent('--race', 0.16),
      fill: true,
      tension: 0.25,
      pointRadius: 0,
      pointHoverRadius: 4,
      borderWidth: 2,
    }],
  }), [pts, race]);

  const options = useMemo(() => ({
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: 'index', intersect: false },
    plugins: {
      legend: { display: false },
      tooltip: {
        ...chartTooltip(),
        padding: 10,
        callbacks: {
          title: (items) => `km ${fmtNumber(pts[items?.[0]?.dataIndex]?.[0] ?? 0, 1)}`,
          label: (ctx) => `${fmtNumber(ctx.raw, 0)} m`,
        },
      },
    },
    scales: {
      x: { type: 'linear', min: 0, ...(dist > 0 ? { max: dist } : {}), grid: { display: false }, ticks: { display: false }, border: { display: false } },
      y: {
        grid: { color: chartGrid() },
        ticks: { display: true, color: race, maxTicksLimit: 4, font: { size: 12 }, padding: 4, callback: (v) => `${fmtNumber(v, 0)} m` },
        border: { display: false },
      },
    },
  }), [pts, race, dist]);

  if (pts.length < 2) return null;
  return (
    <ChartFrame
      label="Perfil de altitude"
      value={fmtNumber(profile.gain_m, 0)}
      unit="m de subida"
      valueColor="var(--race)"
      legend={[{ label: `Altitude · ${fmtNumber(profile.min_alt_m, 0)}–${fmtNumber(profile.max_alt_m, 0)} m`, color: 'var(--race)', shape: 'line' }]}
      axis={{ min: '0 km', max: `${fmtNumber(dist, 1)} km` }}
      height={170}
      explain={{
        title: `Perfil de altitude${raceName ? `: ${raceName}` : ''}`,
        period: `${fmtNumber(dist, 1)} km`,
        series: [{ label: 'Altitude (m) por km', values: pts.map((p) => p[1]), decimals: 0 }],
        note: `${fmtNumber(profile.gain_m, 0)} m de subida e ${fmtNumber(profile.loss_m, 0)} m de descida, do GPX do percurso.`,
      }}
      data-testid="course-elevation-chart"
    >
      <Line data={data} options={options} />
    </ChartFrame>
  );
}
