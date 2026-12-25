import { describe, it, expect } from 'vitest';
import { origemDe, abertoALeitura, podar, marcar, largarLidos, trocarAlvos, alvosParaEscritos } from './fieldOrigins';

/* Revisão do bloco A, print trocado, 2.ª ronda: a regra das origens, em tabela. Cada campo começa numa origem e
   passa por uma sequência de operações; o que ele escreveu nunca se perde e nenhum valor de um print tirado fica. */
const ALVO = '15';
const ALVO_NOVO = '8';
const LIDO = '14.2';
const ESCRITO = '16';

// O estado de um campo: { marks, valor, alvos }.
const inicio = (origem) => {
  const alvos = { d: origem === 'vazio' || origem === 'escrito' ? '' : ALVO };
  if (origem === 'vazio') return { marks: {}, valor: '', alvos };
  if (origem === 'alvo') return { marks: marcar({}, 'd', 'alvo', ALVO), valor: ALVO, alvos };
  if (origem === 'lido') return { marks: marcar(marcar({}, 'd', 'alvo', ALVO), 'd', 'lido', LIDO), valor: LIDO, alvos };
  return { marks: {}, valor: ESCRITO, alvos };
};
const OPS = {
  ler: (st, v = '9.9') => (abertoALeitura(st.marks, 'd', st.valor) ? { ...st, marks: marcar(st.marks, 'd', 'lido', v), valor: v } : st),
  // juntar um print e ler: a leitura nova traz outro valor
  juntar: (st) => OPS.ler(st, '10.1'),
  tirar: (st) => { const r = largarLidos(st.marks, { d: st.valor }, st.alvos); return { ...st, marks: r.marks, valor: 'd' in r.sets ? r.sets.d : st.valor }; },
  mudar: (st) => { const r = trocarAlvos(st.marks, { d: st.valor }, { d: ALVO_NOVO }, ['d']); return { marks: r.marks, valor: 'd' in r.sets ? r.sets.d : st.valor, alvos: { d: ALVO_NOVO } }; },
  recarregar: (st) => ({ ...JSON.parse(JSON.stringify(st)) }),
  escrever: (st) => { const valor = '17'; return { ...st, valor, marks: podar(st.marks, { d: valor }) }; },
};
const NOMES = Object.keys(OPS).filter((n) => n !== 'escrever');
const seqs = [];
for (const a of NOMES) for (const b of NOMES) seqs.push([a, b]);
for (const a of NOMES) for (const b of NOMES) for (const c of ['tirar', 'ler']) seqs.push([a, b, c]);

describe('fieldOrigins: a regra das origens', () => {
  it('a origem de cada campo', () => {
    expect(origemDe({}, 'd', '')).toBe('vazio');
    expect(origemDe({}, 'd', '3')).toBe('escrito');
    expect(origemDe(marcar({}, 'd', 'alvo', '15'), 'd', '15')).toBe('alvo');
    expect(origemDe(marcar({}, 'd', 'lido', '14'), 'd', '14')).toBe('lido');
    expect(origemDe(marcar({}, 'd', 'lido', '14'), 'd', '15')).toBe('escrito');
  });

  it('mexer num campo marcado passa-o a escrito, mesmo que volte ao valor de antes', () => {
    const m = marcar({}, 'd', 'lido', '14');
    const p = podar(m, { d: '15' });
    expect(origemDe(p, 'd', '14')).toBe('escrito');
    expect(podar(m, { d: '14' })).toBe(m);
  });

  it('os alvos passam a escritos quando o registo é gravado com eles', () => {
    const m = marcar(marcar({}, 'a', 'alvo', '15'), 'b', 'lido', '3');
    expect(alvosParaEscritos(m)).toEqual({ b: { o: 'lido', v: '3' } });
  });

  for (const origem of ['vazio', 'alvo', 'lido', 'escrito']) {
    it.each(seqs.map((s) => [s.join(' → '), s]))(`${origem}: %s`, (_n, seq) => {
      let st = inicio(origem);
      const lidosPostos = new Set(origem === 'lido' ? [LIDO] : []);
      for (const op of seq) {
        const antes = st;
        st = OPS[op](st);
        if (st.marks.d?.o === 'lido') lidosPostos.add(st.valor);
        // O escrito nunca se perde.
        if (origemDe(antes.marks, 'd', antes.valor) === 'escrito') expect(st.valor).toBe(antes.valor);
        // Depois de tirar o print, nenhum valor lido fica: vale o alvo em vigor ou fica vazio.
        if (op === 'tirar' && origemDe(antes.marks, 'd', antes.valor) === 'lido') {
          expect(lidosPostos.has(st.valor) && st.valor !== st.alvos.d).toBe(false);
          expect(st.valor).toBe(st.alvos.d || '');
        }
        // Trocar de treino: um alvo ou um vazio passam ao alvo novo; um lido fica.
        if (op === 'mudar') {
          const o = origemDe(antes.marks, 'd', antes.valor);
          if (o === 'alvo' || o === 'vazio') expect(st.valor).toBe(ALVO_NOVO);
          if (o === 'lido') expect(st.valor).toBe(antes.valor);
        }
        // Recarregar não muda nada.
        if (op === 'recarregar') expect(origemDe(st.marks, 'd', st.valor)).toBe(origemDe(antes.marks, 'd', antes.valor));
      }
    });
  }

  it('escrever a meio: o que ele escreveu fica em todas as operações seguintes', () => {
    for (const origem of ['vazio', 'alvo', 'lido']) {
      for (const seq of seqs) {
        let st = OPS.escrever(inicio(origem));
        for (const op of seq) st = OPS[op](st);
        expect(st.valor).toBe('17');
      }
    }
  });
});
