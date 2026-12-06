import { isDesignV2 } from './designV2';
import { chartColors } from './chartTheme';

/* O eixo X das datas nos gráficos da Evolução no Design v2 (2.ª crítica, 2026-11-28): na v1 os
   gráficos de barras e de linhas não tinham eixo de datas (só os extremos do valor). No v2 mostram
   as datas curtas por baixo, como «3 nov», no máximo quatro, sem rodar. Na v1 fica como estava. */

const EN_PT = { jan: 'jan', feb: 'fev', mar: 'mar', apr: 'abr', may: 'mai', jun: 'jun', jul: 'jul', aug: 'ago', sep: 'set', oct: 'out', nov: 'nov', dec: 'dez' };
const PT = new Set(['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']);

/** «seg 3 nov» → «3 nov»; «03 Nov» → «3 nov»; «3 – 9 nov» → «3 nov» (o início). Outro texto fica. */
export function shortDateLabel(label) {
  const s = String(label ?? '').trim();
  const m = s.match(/(\d{1,2})\s*(?:[–-]\s*\d{1,2}\s+)?([A-Za-zçÇ]{3})/);
  if (!m) return s;
  const mon = m[2].toLowerCase();
  const pt = PT.has(mon) ? mon : EN_PT[mon];
  if (!pt) return s;
  return `${Number(m[1])} ${pt}`;
}

/** Os ticks do eixo X para um gráfico com rótulos de data: no v2, as datas curtas; na v1, null. */
export function v2DateTicks() {
  if (!isDesignV2()) return null;
  return {
    display: true,
    color: chartColors().tick,
    font: { size: 12 },
    maxRotation: 0,
    minRotation: 0,
    autoSkip: true,
    maxTicksLimit: 4,
    padding: 4,
    callback(value) {
      const label = typeof this?.getLabelForValue === 'function' ? this.getLabelForValue(value) : value;
      return shortDateLabel(label);
    },
  };
}
