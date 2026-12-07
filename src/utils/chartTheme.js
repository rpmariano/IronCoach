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

/* Os valores de recurso dos acentos e das superfícies (Ardósia): só valem sem o CSS carregado. */
const ACCENT_FALLBACK = {
  '--v2-panel': '#2a3441',
  '--v2-rule': '#475466',
  '--v2-bg': '#1b222c',
  '--gym': '#9ec3d2',
  '--ok': '#34d399',
  '--warn': '#ff8f63',
  '--danger': '#ff8585',
  '--nutrition': '#d08cff',
  '--body': '#ff7dba',
  '--v2-run': '#c2a252',
  '--race': '#fbbf24',
  '--coach': '#22d3ee',
};

/** Um token de cor do tema (um acento: --gym, --ok, --body…) para o canvas, com transparência. */
export function chartAccent(token, alpha = 1) {
  return cssVarRgba(token, alpha, ACCENT_FALLBACK[token] || ARDOSIA.ink);
}

/** O mesmo token, sem transparência (o valor do tema, tal como está no CSS). */
export function chartAccentHex(token) {
  return cssVar(token, ACCENT_FALLBACK[token] || ARDOSIA.ink);
}

/** As cores do tooltip do Chart.js: o painel do tema, a tinta do tema e a régua como contorno
    (eram rgba(15,23,42,.9) e #f8fafc fixos, ilegíveis no Claro). */
export function chartTooltip() {
  const ink = cssVar('--v2-ink', ARDOSIA.ink);
  return {
    backgroundColor: chartAccentHex('--v2-panel'),
    titleColor: ink,
    bodyColor: ink,
    borderColor: chartAccentHex('--v2-rule'),
    borderWidth: 1,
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
