/* Os nomes das fases do plano no Design v2 (4.ª crítica, P2): sem inglês nem «&», com maiúsculas à
   portuguesa. Só a apresentação: o motor (racePlanEngine.js) e a v1 continuam com os de sempre. */

export const PHASE_LABEL_V2 = {
  'Polimento (Taper)': 'Afinação',
  'Prova & Recuperação': 'Prova e recuperação',
  'Base Aeróbica': 'Base aeróbica',
  'Construção Específica': 'Construção específica',
  'Pico de Carga': 'Pico de carga',
};

/** O nome de uma fase como o v2 o mostra. */
export function phaseLabelV2(name) {
  return PHASE_LABEL_V2[name] || name;
}

/** «Ajuste Recomendado», «Muito Bom»: as notas das fases vêm da fórmula partilhada assim; aqui, maiúscula só no início. */
export function sentenceCase(text) {
  return text ? text.charAt(0) + text.slice(1).toLowerCase() : text;
}

/** Uma frase com o nome de uma fase dentro («Estás no Polimento (Taper), semana 9 de 10»), no v2. */
export function phaseTextV2(text) {
  if (!text) return text;
  return String(text)
    // Sem olhar a maiúsculas (3.ª revisão): o motor passou a dar «no Polimento (taper)» e já não se trocava.
    .replace(/\bno Polimento \(Taper\)/gi, 'na afinação')
    .replace(/\bna Prova & Recuperação/gi, 'na prova e recuperação')
    .replace(/Polimento \(Taper\)/gi, 'Afinação')
    .replace(/Prova & Recuperação/gi, 'Prova e recuperação');
}
