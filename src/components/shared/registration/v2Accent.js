/* A cor do módulo no Design v2. Os registos passam ainda as cores antigas (--mod-*-to), fixas e iguais
   nos três temas; no v2 cada módulo tem o seu token por tema (v2.css), que passa AA no Claro. */
const MAP = {
  '--mod-ginasio-to': '--gym',
  '--mod-corrida-to': '--v2-run',
  '--mod-nutricao-to': '--nutrition',
  '--mod-corpo-to': '--body',
};

export function v2Accent(accent, fallback = 'var(--v2-ink)') {
  if (!accent) return fallback;
  const m = /^var\((--[a-z0-9-]+)\)$/.exec(accent.trim());
  return m && MAP[m[1]] ? `var(${MAP[m[1]]})` : accent;
}
