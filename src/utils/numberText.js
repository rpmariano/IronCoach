/* O número como se escreve em português (revisão da 11.ª crítica): a vírgula é o decimal. Um
   <input type="number"> só a aceita num browser em português; por isso os campos decimais são texto,
   e aqui é que o texto passa a número. */

/** «1.200» e «1 200» num campo de metros inteiros são mil e duzentos, não 1,2. O resto fica igual. */
export function joinThousands(text) {
  const t = String(text ?? '').trim();
  return /^[1-9]\d{0,2}(?:[.\s]\d{3})+$/.test(t) ? t.replace(/[.\s]/g, '') : t;
}

// «1,200» num campo de inteiros tanto pode ser 1200 (à inglesa) como 1,2: pergunta-se, não se adivinha.
const AMBIGUOUS_RE = /^[1-9]\d{0,2},\d{3}$/;
const isAmbiguous = (kind, text) => kind === 'metros' && AMBIGUOUS_RE.test(String(text ?? '').trim());

/** O texto em formato de código («10,5» → «10.5»), '' se vazio, ou null se não é um número.
 *  `kind`: 'decimal' ou 'metros' (inteiros com milhares: metros, calorias, passos, mililitros). */
export function numberFromText(kind, text) {
  if (isAmbiguous(kind, text)) return null;
  const t = (kind === 'metros' ? joinThousands(text) : String(text ?? '').trim()).replace(',', '.');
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

/** O valor guardado, como se mostra no campo. Nos inteiros, no máximo uma casa: um 450.125 gravado não
 *  pode aparecer como «450,125», que o próprio campo não lê. */
export function textFromNumber(value, kind) {
  if (value === null || value === undefined) return '';
  const short = kind === 'metros' && /\.\d{2,}$/.test(String(value)) ? Math.round(Number(value) * 10) / 10 : value;
  return String(short).replace('.', ',');
}
