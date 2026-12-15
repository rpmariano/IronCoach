/* O número como se escreve em português (revisão da 11.ª crítica): a vírgula é o decimal. Um
   <input type="number"> só a aceita num browser em português; por isso os campos decimais são texto,
   e aqui é que o texto passa a número. */

/** «1.200» e «1 200» num campo de metros inteiros são mil e duzentos, não 1,2. O resto fica igual. */
export function joinThousands(text) {
  const t = String(text ?? '').trim();
  return /^[1-9]\d{0,2}(?:[.\s]\d{3})+$/.test(t) ? t.replace(/[.\s]/g, '') : t;
}

/* A unidade escrita a seguir ao número sai: a do próprio campo, que já a diz ao lado. Só a do fim, e só
   depois de um algarismo, para «km» sozinho continuar a não ser um número. */
const UNIT_RE = /(\d)\s*(?:km|kg|g|m|cm|mm|min|mins|minutos|s|seg|segs|segundos|bpm|spm|ppm|kcal|cal|ml|l|%|w|watts|passos(?:\s*\/\s*min)?|reps?)\.?\s*$/i;
export const stripUnit = (raw) => String(raw ?? '').replace(UNIT_RE, '$1');

// «1,200» num campo de inteiros tanto pode ser 1200 (à inglesa) como 1,2: pergunta-se, não se adivinha.
const AMBIGUOUS_RE = /^[1-9]\d{0,2},\d{3}$/;
const isAmbiguous = (kind, text) => kind !== 'decimal' && AMBIGUOUS_RE.test(String(text ?? '').trim());

/** O texto em formato de código («10,5» → «10.5»), '' se vazio, ou null se não é um número.
 *  `kind`: 'decimal'; 'metros' (inteiros com milhares: metros, calorias, passos, mililitros); ou 'carga'
 *  (decimais que chegam aos milhares: quilos na barra, gramas, km por semana). */
export function numberFromText(kind, raw) {
  // Colado com a unidade («12km», «72,5 kg», «45 min»): conta o número, em todos os campos (16.ª crítica, P1).
  const text = stripUnit(raw);
  if (isAmbiguous(kind, text)) return null;
  const t = (kind !== 'decimal' ? joinThousands(text) : String(text ?? '').trim()).replace(',', '.');
  if (!t) return '';
  return /^-?(?:\d+\.?\d*|\.\d+)$/.test(t) ? t.replace(/\.$/, '') : null;
}

/** A frase de um texto que não se lê como número. */
export function numberTextProblem(kind, text) {
  if (isAmbiguous(kind, text)) {
    const t = String(text).trim();
    return `Escreve ${t.replace(',', '')} ou ${textFromNumber(Number(t.replace(',', '.')))}: «${t}» tanto pode ser um como o outro.`;
  }
  return `Escreve só o número, por exemplo ${kind === 'metros' ? '1200' : '10,5'}.`;
}

/** O valor guardado, como se mostra no campo. Nos inteiros, no máximo uma casa, e na carga duas: um 450.125
 *  gravado não pode aparecer como «450,125», que o próprio campo não lê. */
export function textFromNumber(value, kind) {
  if (value === null || value === undefined) return '';
  const casas = { metros: 1, carga: 2 }[kind];
  const short = casas && (String(value).split('.')[1] || '').length > casas ? Number(Number(value).toFixed(casas)) : value;
  return String(short).replace('.', ',');
}
