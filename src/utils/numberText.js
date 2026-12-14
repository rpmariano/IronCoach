/* O número como se escreve em português (revisão da 11.ª crítica): a vírgula é o decimal. Um
   <input type="number"> só a aceita num browser em português; por isso os campos decimais são texto,
   e aqui é que o texto passa a número. */

/** «1.200» e «1 200» num campo de metros inteiros são mil e duzentos, não 1,2. O resto fica igual. */
export function joinThousands(text) {
  const t = String(text ?? '').trim();
  return /^[1-9]\d{0,2}(?:[.\s]\d{3})+$/.test(t) ? t.replace(/[.\s]/g, '') : t;
}

/** O texto em formato de código («10,5» → «10.5»), '' se vazio, ou null se não é um número.
 *  `kind`: 'decimal' ou 'metros' (inteiros, com milhares). */
export function numberFromText(kind, text) {
  const t = (kind === 'metros' ? joinThousands(text) : String(text ?? '').trim()).replace(',', '.');
  if (!t) return '';
  return /^-?(?:\d+\.?\d*|\.\d+)$/.test(t) ? t.replace(/\.$/, '') : null;
}

/** O valor guardado, como se mostra no campo. */
export const textFromNumber = (value) => (value === null || value === undefined ? '' : String(value).replace('.', ','));
