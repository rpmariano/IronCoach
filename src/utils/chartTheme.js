import { cssVar, cssVarRgba } from './cssVars';

/* As cores dos gráficos (Chart.js desenha num canvas, que não lê var()): o texto, as marcas dos
   eixos, a grelha e as linhas «neutras» (a tendência, a média, as pesagens) saem dos tokens do
   tema ativo. Os valores de recurso são os da Ardósia, o tema padrão. */

const ARDOSIA = { ink: '#f3f6f9', ink2: '#c6cfda', tick: '#a9b4c1' };

function isLight() {
  try {
    return document.documentElement.getAttribute('data-ui-theme') === 'claro';
  } catch {
    return false;
  }
}

/** A tinta do tema com transparência: as linhas neutras dos gráficos (eram brancos rgba fixos). */
export function chartInk(alpha = 1) {
  return cssVarRgba('--v2-ink', alpha, ARDOSIA.ink);
}

/** A grelha: a tinta a 8% (10% no claro, onde 8% quase desaparece). */
export function chartGrid() {
  return chartInk(isLight() ? 0.1 : 0.08);
}

export function chartColors() {
  return {
    text: cssVar('--v2-ink2', ARDOSIA.ink2),
    tick: cssVar('--text-4', ARDOSIA.tick),
    grid: chartGrid(),
  };
}

/** Põe as cores do tema nos defaults do Chart.js e redesenha os gráficos que já estão no ecrã. */
export function applyChartTheme(ChartJS) {
  if (!ChartJS?.defaults) return;
  const c = chartColors();
  ChartJS.defaults.color = c.text;
  ChartJS.defaults.scale.grid.color = c.grid;
  ChartJS.defaults.scale.ticks.color = c.tick;
  Object.values(ChartJS.instances || {}).forEach((chart) => {
    try {
      chart.update('none');
    } catch {
      /* gráfico a meio de ser destruído */
    }
  });
}
