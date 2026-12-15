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

/* As unidades e os nomes delas (revisão do 16.º lote, B1): «12 kg» no campo dos km lia-se 12 km, e «800m»
   dava 800 km. Só passa a unidade do próprio campo; outra é um erro que a diz. */
const UNIT_NAMES = {
  km: ['km', 'quilómetros', 'quilometros'], kg: ['kg', 'quilos'], g: ['g', 'gramas'], m: ['m', 'metros'],
  cm: ['cm', 'centímetros', 'centimetros'], mm: ['mm', 'milímetros'], ms: ['ms', 'milissegundos'],
  min: ['min', 'mins', 'minutos'], s: ['s', 'seg', 'segs', 'segundos'], bpm: ['bpm', 'batimentos por minuto'],
  spm: ['spm', 'ppm', 'passos/min', 'passos / min', 'passos por minuto'], kcal: ['kcal', 'cal', 'calorias'],
  ml: ['ml', 'mililitros'], l: ['l', 'litros'], '%': ['%'], w: ['w', 'watts'], passos: ['passos'], reps: ['rep', 'reps', 'repetições'],
  anos: ['anos', 'ano'], dias: ['dias', 'dia'], lb: ['lb', 'lbs', 'libras'], mi: ['mi', 'milhas'],
};
const UNIT_OF = Object.fromEntries(Object.entries(UNIT_NAMES).flatMap(([k, names]) => names.map((n) => [n, k])));
/** A unidade de um nome («metros» → «m»), ou null. */
/* «g/dia» e «km/semana» (18.ª crítica, P2): a unidade é a da frente; o «por dia» não muda o número. */
export const unitKey = (word) => {
  const w = String(word ?? '').trim().toLowerCase();
  return UNIT_OF[w] || UNIT_OF[w.replace(/\s*(?:\/|por)\s*(?:dia|semana|mês|mes)$/, '')] || null;
};
const TAIL_RE = /(\d)\s*([^\d\s.,][^\d]*?)\.?\s*$/;
/** A unidade escrita a seguir ao número («800m» → «m»), ou null. */
export function writtenUnit(raw) {
  const m = String(raw ?? '').match(TAIL_RE);
  return m ? unitKey(m[2]) : null;
}
/** O texto sem a unidade do fim, se for uma que se conhece («72,5 kg» → «72,5»). */
export const stripUnit = (raw) => {
  const t = String(raw ?? '');
  return writtenUnit(t) ? t.replace(TAIL_RE, '$1') : t;
};
/** A unidade de um campo, pela etiqueta: «Distância (km)», «Desnível positivo (metros)», «Peso (kg, opcional)». */
export function unitFromLabel(label) {
  const m = String(label ?? '').match(/\(([^)]*)\)[^(]*$/);
  return m ? unitKey(m[1].split(',')[0]) : null;
}
const wrongUnit = (raw, unit) => {
  const w = writtenUnit(raw);
  return w && unit && w !== unit ? w : null;
};
// As que se convertem: diz-se a conta, e não se faz às escondidas.
const FACTOR = { 'm>km': 1 / 1000, 'km>m': 1000, 'g>kg': 1 / 1000, 'kg>g': 1000, 'cm>m': 1 / 100, 'm>cm': 100, 's>min': 1 / 60, 'min>s': 60, 'lb>kg': 0.45359237, 'mi>km': 1.609344, 'l>ml': 1000, 'ml>l': 1 / 1000 };
/* O exemplo da frase vem do próprio campo (17.ª crítica, P2): «3 dias» dava «por exemplo 1200», e «160 lb»
   na altura «por exemplo 10,5». Pela unidade; sem ela, pelo tipo de número. */
const EXAMPLE = { km: '10,5', kg: '72,5', g: '150', m: '1200', cm: '180', kcal: '1800', anos: '35', dias: '4', bpm: '150', spm: '170', min: '45', s: '30', '%': '18,5', ml: '500', l: '1,5', w: '250', passos: '8000', reps: '12' };
const exampleFor = (kind, unit) => EXAMPLE[unit] || (kind === 'metros' ? '1200' : '10,5');

// «1,200» num campo de inteiros tanto pode ser 1200 (à inglesa) como 1,2: pergunta-se, não se adivinha.
const AMBIGUOUS_RE = /^[1-9]\d{0,2},\d{3}$/;
const isAmbiguous = (kind, text) => kind !== 'decimal' && AMBIGUOUS_RE.test(String(text ?? '').trim());

/** O texto em formato de código («10,5» → «10.5»), '' se vazio, ou null se não é um número.
 *  `kind`: 'decimal'; 'metros' (inteiros com milhares: metros, calorias, passos, mililitros); ou 'carga'
 *  (decimais que chegam aos milhares: quilos na barra, gramas, km por semana). */
export function numberFromText(kind, raw, unit = null) {
  // Com a unidade de outro campo, não se lê (revisão do 16.º lote, B1).
  if (wrongUnit(raw, unit)) return null;
  // Colado com a unidade («12km», «72,5 kg», «45 min»): conta o número, em todos os campos (16.ª crítica, P1).
  const text = stripUnit(raw);
  if (isAmbiguous(kind, text)) return null;
  const t = (kind !== 'decimal' ? joinThousands(text) : String(text ?? '').trim()).replace(',', '.');
  if (!t) return '';
  return /^-?(?:\d+\.?\d*|\.\d+)$/.test(t) ? t.replace(/\.$/, '') : null;
}

/** A frase de um texto que não se lê como número. */
export function numberTextProblem(kind, text, unit = null) {
  const w = wrongUnit(text, unit);
  if (w) {
    const n = Number(stripUnit(text).trim().replace(',', '.'));
    const f = FACTOR[`${w}>${unit}`];
    if (f && Number.isFinite(n)) {
      const conta = textFromNumber(Math.round(n * f * 1000) / 1000);
      return `${textFromNumber(n)} ${w} são ${conta} ${unit}: escreve ${conta}.`;
    }
    return `Este campo é em ${unit}: escreve só o número, sem «${w}».`;
  }
  if (isAmbiguous(kind, text)) {
    const t = String(text).trim();
    return `Escreve ${t.replace(',', '')} ou ${textFromNumber(Number(t.replace(',', '.')))}: «${t}» tanto pode ser um como o outro.`;
  }
  return `Escreve só o número, por exemplo ${exampleFor(kind, unit)}.`;
}

/** O valor guardado, como se mostra no campo. Nos inteiros, no máximo uma casa, e na carga duas: um 450.125
 *  gravado não pode aparecer como «450,125», que o próprio campo não lê. */
export function textFromNumber(value, kind) {
  if (value === null || value === undefined) return '';
  const casas = { metros: 1, carga: 2 }[kind];
  const short = casas && (String(value).split('.')[1] || '').length > casas ? Number(Number(value).toFixed(casas)) : value;
  return String(short).replace('.', ',');
}
