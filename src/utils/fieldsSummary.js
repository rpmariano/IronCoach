/* O resumo dos campos por corrigir, na barra do guardar (13.ª crítica, P2): com vários, diz quais são, pela
   ordem do ecrã. Era só a conta («3 campos por corrigir»), e obrigava a procurá-los.
   `items`: [{ name: 'tempo', missing: true }], sem artigo: os nomes vêm das etiquetas, e o estilo é um só. Com mais de três, os dois primeiros «e mais N». */
export function joinNames(names) {
  if (names.length > 3) return `${names[0]}, ${names[1]} e mais ${names.length - 2}`;
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}` : names[0] || '';
}

export function fieldsSummary(items, { evenOne = false } = {}) {
  if (!items || items.length < (evenOne ? 1 : 2)) return null;
  const list = joinNames(items.map((i) => i.name));
  // Com dois pontos, como «Por corrigir: …» (revisão do 16.º lote): «Falta nome da prova.» lia-se sem artigo.
  if (items.every((i) => i.missing)) return items.length === 1 ? `Falta: ${list}.` : `Faltam: ${list}.`;
  return `Por corrigir: ${list}.`;
}

/** O nome de um campo a meio de uma frase, a partir da etiqueta: «FC média (bpm)» → «FC média», «Duração» → «duração». */
export function labelInSentence(label) {
  const text = String(label || '').replace(/\s*\([^)]*\)/g, '').replace(/,\s*(por exemplo|ex\.).*$/i, '').trim();
  return /^\p{Lu}[\p{Lu}\d]/u.test(text) ? text : text.charAt(0).toLowerCase() + text.slice(1);
}
