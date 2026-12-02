/* Os nomes das fases do plano no Design v2 (4.ª crítica, P2): sem inglês nem «&», com maiúsculas à
   portuguesa. Só a apresentação: o motor (racePlanEngine.js) e a v1 continuam com os de sempre. */

export const PHASE_LABEL_V2 = {
  'Polimento (Taper)': 'Afinação',
  'Prova & Recuperação': 'Prova e recuperação',
};

/** O nome de uma fase como o v2 o mostra. */
export function phaseLabelV2(name) {
  return PHASE_LABEL_V2[name] || name;
}

/** Uma frase com o nome de uma fase dentro («Estás no Polimento (Taper), semana 9 de 10»), no v2. */
export function phaseTextV2(text) {
  if (!text) return text;
  return String(text)
    .replace(/\bno Polimento \(Taper\)/g, 'na afinação')
    .replace(/\bna Prova & Recuperação/g, 'na prova e recuperação')
    .replace(/Polimento \(Taper\)/g, 'Afinação')
    .replace(/Prova & Recuperação/g, 'Prova e recuperação');
}
