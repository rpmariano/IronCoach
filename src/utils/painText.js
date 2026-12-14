/* Um motivo escrito em texto livre fala de dor, lesão ou doença? Lê-se sem acentos, e na dúvida diz
   que sim: no dia da prova, esconder uma dor é o erro que custa. Só uma negação clara («sem dores»,
   «não reportou dores») não conta. */

const SINAIS = [
  'dor(?:es)?', 'dorid[oa]s?', 'dolorid[oa]s?', 'doloros[oa]s?', 'doi', 'doem', 'doer(?:am)?', 'doeu', 'doiam?', 'doendo',
  'lesao', 'lesoes', 'lesion\\w*', 'mago(?:ei|ou|ad[oa]s?|ar)', 'desconfortos?', 'incomod\\w*', 'ardor(?:es)?', 'moid[oa]s?', 'inchacos?', 'inchad[oa]s?', 'pontadas?', 'fisgadas?',
  'entorses?', 'torcid[oa]s?', 'torc(?:i|eu)', 'torcao', 'torcoes', 'contraturas?', 'r[ou]turas?', 'fraturas?', 'tendinites?', 'tendinopatias?', 'fasceites?', 'canelites?',
  'cai?m?bras?', 'inflam\\w*', 'formigueiros?', 'dormenc\\w*', 'dormentes?', 'bolhas?', 'coxe\\w*',
  'febre\\w*', 'febril', 'gripes?', 'gripad[oa]s?', 'constipad[oa]s?', 'constipac\\w*', 'doentes?', 'doencas?', 'tonturas?', 'desmai\\w*',
].join('|');

/* «Queixa» sozinha não chega («Queixas de fome»), e «queixo» é uma parte da cara: só conta com uma
   parte do corpo a seguir, na mesma frase (a queixa de dor já conta pela dor). */
const CORPO = [
  'joelhos?', 'tornozelos?', 'pes?', 'dedos?', 'calcanhar(?:es)?', 'planta', 'aquiles', 'tendao', 'tendoes', 'gemeos?', 'canelas?',
  'tibias?', 'pernas?', 'coxas?', 'isquio\\w*', 'quadriceps', 'adutor(?:es)?', 'virilhas?', 'ancas?', 'quadril', 'gluteos?', 'costas',
  'lombar(?:es)?', 'coluna', 'ombros?', 'bracos?', 'cotovelos?', 'pulsos?', 'maos?', 'pescoco', 'cervical', 'cabeca', 'peito',
  'costelas?', 'barriga', 'estomago', 'musculos?', 'muscular(?:es)?', 'articulac\\w*', 'corpo',
].join('|');
const QUEIXA = `queix(?:o(?=-me\\b)|(?!os?\\b)\\w+)[^.;!?\\n]{0,40}?\\b(?:${CORPO})`;
// «O joelho a dar de si», «deu de si no tornozelo»: só com uma parte do corpo, porque uns ténis também dão de si.
const DAR_DE_SI = '(?:dar|da|deu|dava|dando|deram|dao) de si';
const CEDEU = `(?:${CORPO})\\b[^.;!?\\n]{0,40}?\\b${DAR_DE_SI}|${DAR_DE_SI}\\b[^.;!?\\n]{0,20}?\\b(?:${CORPO})`;
const FALA_DE_DOR = new RegExp(`\\b(?:${SINAIS}|${QUEIXA}|${CEDEU})\\b`);

const NOME = '(?:dor(?:es)?|lesao|lesoes|desconfortos?|incomodos?|ardor(?:es)?|queixas?|inchacos?|febre|cai?m?bras?|bolhas?|tonturas?|inflamac(?:ao|oes)|formigueiros?)';
const NOMES = `(?:qualquer |quaisquer |nenhum(?:a)? )?${NOME}(?: (?:nem|ou) (?:qualquer |de )?${NOME})*`;
const VERBO = '(?:reportou|relatou|referiu|mencionou|indicou|registou|marcou|apresentou|apresenta|sentiu|sente|senti|teve|tem|tenho|tive|ha|houve)';
// A negação acaba ali, ou segue para outra coisa. «Sem dores fortes» e «sem dor até ao km 10» não são claras.
const FIM = '(?=\\s*(?:$|[.,;:!?)»"\\n]|\\b(?:e|nem|ou|mas|no|na|nos|nas|hoje|ontem|durante)\\b))';
const NEGACAO = new RegExp(`\\b(?:(sem)|nao (?:lhe |se |me )?${VERBO}) ${NOMES}${FIM}`, 'g');
const ANTES_DUVIDOSO = /\b(?:nao|nunca|jamais|ja nao|deixou de|dificil|impossivel|raramente)\b/;
const DEPOIS_DUVIDOSO = /\b(?:inicio|comeco|primeir[oa]s?|ate|depois|so|apenas|quase|aparentemente)\b/;

function semNegacoesClaras(texto) {
  return texto.replace(NEGACAO, (trecho, sem, pos) => {
    // A frase à volta: «não corre sem dor» e «sem dor no início» ficam por tirar.
    const antes = texto.slice(0, pos).split(/[.,;:!?\n]/).pop();
    const depois = texto.slice(pos + trecho.length).split(/[.;!?\n]/)[0];
    if ((sem && ANTES_DUVIDOSO.test(antes)) || DEPOIS_DUVIDOSO.test(depois)) return trecho;
    return ' ';
  });
}

export function speaksOfPain(text) {
  const t = String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\S\n]+/g, ' ');
  return FALA_DE_DOR.test(semNegacoesClaras(t));
}
