/* A origem de cada campo de um registo lido de prints (revisão do bloco A, print trocado, 2.ª ronda): uma regra só,
   comum à corrida e ao ginásio, em vez de um remendo por caso.

   Cada campo tem uma origem, e só uma: vazio, alvo, lido ou escrito.
   · Ele mexe no campo → escrito, mesmo que acabe num valor igual ao alvo ou ao lido.
   · A leitura preenche vazio, alvo e lido → lido. Nunca toca num escrito.
   · O print sai → os lidos dele voltam ao alvo em vigor, se houver, como alvo; senão, vazios.
   · Trocar de treino do plano ou de prova → os alvos passam a ser os novos: os campos alvo (e os vazios) mudam
     para eles; os lidos e os escritos ficam.
   · O que se grava é o que está no ecrã.

   `marks` é `{ campo: { o: 'alvo' | 'lido', v: 'valor posto' } }` e vai no rascunho. Um campo com marca e o mesmo
   valor tem essa origem; sem marca, ou com outro valor, é escrito (ou vazio, se estiver em branco). Quando ele muda
   o valor, a marca sai (`podar`), e voltar ao valor de antes não a devolve. Um rascunho antigo sem marcas conta
   tudo como escrito. */

const texto = (v) => (v === null || v === undefined ? '' : String(v));

/** A origem do campo `key` com o valor `value`. */
export function origemDe(marks, key, value) {
  const m = marks?.[key];
  const s = texto(value);
  if (m && s === m.v) return m.o;
  return s === '' ? 'vazio' : 'escrito';
}

/** A leitura pode escrever neste campo? (vazio, alvo ou lido) */
export const abertoALeitura = (marks, key, value) => origemDe(marks, key, value) !== 'escrito';

/** As marcas sem as dos campos que ele mudou. Devolve o mesmo objeto se nada mudou. */
export function podar(marks, valores) {
  let out = marks;
  for (const [k, m] of Object.entries(marks || {})) {
    if (texto(valores?.[k]) !== m.v) {
      if (out === marks) out = { ...marks };
      delete out[k];
    }
  }
  return out;
}

/** Marca `key` com a origem e o valor que a app lá pôs. */
export function marcar(marks, key, o, valor) {
  return { ...(marks || {}), [key]: { o, v: texto(valor) } };
}

/** O valor de um campo lido que sai: o alvo em vigor (como alvo), senão vazio. `vazio` é o valor em branco desse
 *  campo (para um campo que nunca está em branco, como o tipo de treino, o de omissão). */
function voltaAoAlvo(marks, key, alvos, vazio) {
  const alvo = texto(alvos?.[key]);
  if (alvo) return { marks: marcar(marks, key, 'alvo', alvo), valor: alvo };
  const out = { ...marks };
  delete out[key];
  return { marks: out, valor: vazio };
}

/** Os lidos (de `keys`, ou todos) saem: voltam ao alvo ou a vazio. Devolve `{ marks, sets: { campo: valor } }`. */
export function largarLidos(marks, valores, alvos, { keys = null, vazios = {} } = {}) {
  let out = marks || {};
  const sets = {};
  for (const k of keys || Object.keys(out)) {
    if (origemDe(out, k, valores?.[k]) !== 'lido') continue;
    const r = voltaAoAlvo(out, k, alvos, vazios[k] ?? '');
    out = r.marks;
    sets[k] = r.valor;
  }
  return { marks: out, sets };
}

/** Os alvos novos (outro treino do plano, outra prova): os campos alvo e os vazios passam para eles (um alvo
 *  que o novo não tem fica vazio); os lidos e os escritos ficam. `keys`: os campos que um alvo pode ter. */
export function trocarAlvos(marks, valores, alvosNovos, keys, { vazios = {} } = {}) {
  let out = { ...(marks || {}) };
  const sets = {};
  for (const k of keys) {
    const o = origemDe(out, k, valores?.[k]);
    if (o !== 'alvo' && o !== 'vazio') continue;
    const novo = texto(alvosNovos?.[k]);
    if (novo) { out = marcar(out, k, 'alvo', novo); sets[k] = novo; }
    else if (o === 'alvo') { delete out[k]; sets[k] = vazios[k] ?? ''; }
  }
  return { marks: out, sets };
}

/** Os alvos passam a valores dele (o registo foi gravado com eles). */
export function alvosParaEscritos(marks) {
  const out = {};
  for (const [k, m] of Object.entries(marks || {})) if (m.o !== 'alvo') out[k] = m;
  return out;
}
