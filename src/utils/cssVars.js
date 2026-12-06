/* Ler um token de cor do tema (html.design-v2[data-ui-theme]) a partir do JavaScript: os gráficos
   (canvas) não percebem var(), por isso pedem aqui o valor já resolvido. Sem DOM, ou com o token
   por definir (os testes não carregam o v2.css), fica o valor de recurso. */

export function cssVar(name, fallback = '') {
  try {
    if (typeof document === 'undefined' || typeof getComputedStyle !== 'function') return fallback;
    const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return v || fallback;
  } catch {
    return fallback;
  }
}

/** '#c2a252' → '194, 162, 82'; '#fff' também. Outro formato: null. */
export function hexToRgb(hex) {
  const m = String(hex || '').trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).join(', ');
}

/** Um token de cor com transparência, para o canvas: rgba(r, g, b, a). */
export function cssVarRgba(name, alpha, fallbackHex) {
  const rgb = hexToRgb(cssVar(name, fallbackHex)) || hexToRgb(fallbackHex) || '255, 255, 255';
  return `rgba(${rgb}, ${alpha})`;
}
