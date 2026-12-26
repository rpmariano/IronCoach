import React from 'react';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

/* O peso das séries (21.ª crítica, n.º 11, decisão do Rui): o sugerido entra no campo quando se escrevem as
   repetições, à vista e corrigível; apagado de propósito, fica vazio. O que se grava é o que está no campo, por isso
   aqui prova-se pelo pedido enviado. No fim, sequências de toques ao acaso, de sementes fixas, comparadas a cada passo
   com um modelo escrito da regra e, ao guardar, o pedido com o ecrã. Para correr muitas: PESO_N=300. */
vi.setConfig({ testTimeout: 60000 });
vi.mock('../../utils/firstRecord', () => ({ firstRecordMoment: () => null }));
const mocks = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('../../lib/supabase', () => {
  const chain = () => { const c = { select: () => c, eq: () => c, order: () => c, limit: () => c, in: () => c, update: () => c, then: (r) => Promise.resolve({ data: [], error: null }).then(r) }; return c; };
  return { supabase: { from: chain }, invokeEdgeFunctionWithTimeout: (...a) => mocks.invoke(...a) };
});

import { useAppStore } from '../../store';
import { todayISO } from '../../lib/utils';
import { ToastProvider } from '../shared/ToastProvider';
import { rnd } from '../../test/aoAcaso/corrida';
import GymRegistration from './GymRegistration';

const HOJE = todayISO();
const PLANO = { id: 'it1', plan_id: 'p1', kind: 'ginasio', planned_date: HOJE, status: 'pendente', categories: ['Pernas'], prescription: { blocks: [{ type: 'forca', name: 'Prensa', sets: 3, reps: 12 }] } };
// Gravado: a 1.ª série sem peso, a 2.ª com 30 kg.
const GRAVADO = {
  id: 's1', date: HOJE, name: 'Pernas', kind: 'forca', categories: ['Pernas'], class_types: [], notes: null, photo_paths: [], duration_seconds: 2700,
  workout_session_sets: [{ id: 'a', exercise_name: 'Prensa', set_index: 0, reps: 10, weight: null }, { id: 'b', exercise_name: 'Prensa', set_index: 1, reps: 10, weight: 30 }],
};
const espera = (ms = 0) => act(() => new Promise((r) => { setTimeout(r, ms); }));
const botao = (nome) => screen.queryAllByRole('button', { name: nome, hidden: true }).find((b) => !b.disabled) || null;
const toca = (nome) => { const b = botao(nome); if (!b) throw new Error(`sem botão ${nome}`); fireEvent.click(b); };

let vista;
const monta = (edita) => { vista = render(<ToastProvider><GymRegistration onClose={() => {}} sessionIdToEdit={edita ? 's1' : undefined} /></ToastProvider>); };
const recarrega = async (edita) => { await espera(20); act(() => { window.dispatchEvent(new Event('pagehide')); }); vista.unmount(); monta(edita); await espera(5); };

/** As séries como se veem: os campos, ou a linha verde da série feita. */
const ecra = () => [...document.querySelectorAll('.v2-exed-set, [data-testid="serie-feita"]')].map((s) => {
  if (!s.dataset.testid) return { reps: s.querySelector('[id^="gs-reps-"]').value, kg: s.querySelector('[id^="gs-kg-"]').value.replace('.', ','), feita: false };
  const t = s.textContent;
  return { reps: t.match(/(\d+) reps/)?.[1] || '', kg: t.match(/([\d,]+) kg/)?.[1] || '', feita: true };
});
const serie = (i) => document.querySelectorAll('.v2-exed-set, [data-testid="serie-feita"]')[i];
const campo = (i, qual) => serie(i).querySelector(`[id^="gs-${qual}-"]`);
const escreve = (i, qual, v) => fireEvent.change(campo(i, qual), { target: { value: v } });
const passo = (i, qual, sinal) => fireEvent.click(serie(i).querySelectorAll(`button[aria-label^="${sinal < 0 ? 'Menos' : 'Mais'}"]`)[qual === 'reps' ? 0 : 1]);
const visto = (i) => fireEvent.click(serie(i).querySelector('[aria-pressed]'));
const resumo = () => screen.queryByTestId('exercicio-resumo')?.textContent || '';
const num = (v) => (v === '' ? null : Number(String(v).replace(',', '.')));
/** O que o pedido tem de levar, lido do ecrã: uma série sem nada não vai. */
const doEcra = () => ecra().map((s, i) => ({ set_index: i, reps: num(s.reps), weight: num(s.kg) })).filter((s) => s.reps !== null || s.weight !== null);

async function guarda(edita = false) {
  mocks.invoke.mockClear();
  toca(edita ? /^Guardar alterações$/ : /^Guardar treino$/);
  await espera(5);
  const so = botao(/^(Guardar só as confirmadas|Guardar assim)$/);
  if (so) { fireEvent.click(so); await espera(5); }
  await espera(20);
  const pedido = mocks.invoke.mock.calls.find(([fn]) => fn === 'analyze-gym');
  if (!pedido) throw new Error('não enviou');
  return pedido[1].body.sets.map(({ set_index, reps, weight }) => ({ set_index, reps, weight }));
}
const doPlano = async () => { monta(); await espera(5); toca(/^Usar o plano/); await espera(); };
const livre = async () => {
  monta(); await espera(5);
  const m = botao(/^Preencher à mão$/); if (m) fireEvent.click(m);
  toca(/Adicionar exercício/); await espera();
  fireEvent.change(screen.getByPlaceholderText('Nome do exercício'), { target: { value: 'Prensa' } });
  await espera();
};

beforeEach(() => {
  localStorage.clear();
  mocks.invoke.mockReset().mockImplementation((_, o) => Promise.resolve({ data: { session: { id: 's1', date: o.body.date }, sets: [{ id: 1 }] }, error: null }));
  useAppStore.setState({
    profile: { id: 'user-1' }, session: { user: { id: 'user-1' } }, gymSessions: [], planItemPrefill: null, navGuard: null,
    coachPlans: [{ id: 'p1', status: 'aceite', period_start: HOJE, period_end: HOJE }], coachPlanItems: [PLANO],
    exerciseLocker: [{ name: 'Prensa', name_key: 'prensa', block_type: 'forca', last_weight: 40, last_reps: 10 }],
    loadExerciseLocker: vi.fn(), loadInitialData: vi.fn(async () => {}),
  });
});
afterEach(cleanup);

describe('Ginásio · o peso que se grava é o que está no campo', () => {
  it('1) do plano: 12 repetições e o peso apagado vão sem peso, e o resumo não diz nenhum', async () => {
    await doPlano();
    for (const i of [0, 1, 2]) { escreve(i, 'reps', '12'); expect(campo(i, 'kg')).toHaveValue('40'); escreve(i, 'kg', ''); }
    expect(resumo()).toBe('3 séries × 12 reps');
    expect(await guarda()).toEqual([0, 1, 2].map((set_index) => ({ set_index, reps: 12, weight: null })));
  });

  it('1) o contrário: sem o apagar, vai o peso sugerido, que está no campo', async () => {
    await doPlano();
    [0, 1, 2].forEach((i) => escreve(i, 'reps', '12'));
    expect(resumo()).toBe('3 séries × 12 reps × 40 kg');
    expect(await guarda()).toEqual([0, 1, 2].map((set_index) => ({ set_index, reps: 12, weight: 40 })));
  });

  it.each([['fora do plano', livre, 11], ['no plano', doPlano, 13]])('2) os botões das repetições põem o peso no campo, como escrever: %s', async (_, abre, reps) => {
    await abre();
    passo(0, 'reps', 1);
    expect(ecra()[0]).toMatchObject({ reps: String(reps), kg: '40' });
    expect((await guarda())[0]).toEqual({ set_index: 0, reps, weight: 40 });
  });

  it.each([['a escrever', () => escreve(0, 'reps', '12')], ['com o botão', () => { passo(0, 'reps', 1); passo(0, 'reps', 1); }]])('3) a editar um treino gravado, corrigir as repetições de uma série sem peso não lhe mete peso: %s', async (_, corrige) => {
    useAppStore.setState({ gymSessions: [GRAVADO] });
    monta(true); await espera(5);
    corrige();
    expect(ecra()[0]).toMatchObject({ reps: '12', kg: '' });
    expect(await guarda(true)).toEqual([{ set_index: 0, reps: 12, weight: null }, { set_index: 1, reps: 10, weight: 30 }]);
  });

  it('3) a editar, o ✓ numa série gravada sem peso também não lho mete', async () => {
    useAppStore.setState({ gymSessions: [GRAVADO] });
    monta(true); await espera(5);
    escreve(1, 'kg', '35'); visto(0);
    expect(serie(0)).toHaveTextContent('Série 1 · 10 reps');
    expect(serie(0)).not.toHaveTextContent('kg');
    expect((await guarda(true))[0]).toEqual({ set_index: 0, reps: 10, weight: null });
  });

  it('uma série nova a editar não mostra sugestão nenhuma, nem a cinzento', async () => {
    useAppStore.setState({ gymSessions: [{ ...GRAVADO, workout_session_sets: [{ id: 'a', exercise_name: 'Prensa', set_index: 0, reps: 10, weight: 32.5 }] }] });
    monta(true); await espera(5);
    toca(/^\+?\s*Série$/); await espera(5);
    expect(campo(1, 'reps')).toHaveAttribute('placeholder', 'Reps');
    expect(campo(1, 'kg')).toHaveAttribute('placeholder', 'kg');
    escreve(1, 'reps', '8');
    expect(await guarda(true)).toEqual([{ set_index: 0, reps: 10, weight: 32.5 }, { set_index: 1, reps: 8, weight: null }]);
  });

  it('por gravar, o peso sugerido a cinzento leva vírgula, como o escrito', async () => {
    useAppStore.setState({ exerciseLocker: [{ name: 'Prensa', name_key: 'prensa', block_type: 'forca', last_weight: 32.5, last_reps: 10 }] });
    await doPlano();
    expect(campo(0, 'kg')).toHaveAttribute('placeholder', '32,5');
    escreve(0, 'reps', '12');
    expect(campo(0, 'kg')).toHaveValue('32,5');
  });

  it('«Marcar todas» com uma série a mais do que o plano grava o que se via nela', async () => {
    await doPlano();
    toca(/^\+?\s*Série$/); await espera(5);
    expect(campo(3, 'reps')).toHaveAttribute('placeholder', '10');
    mocks.invoke.mockClear();
    toca(/^Guardar treino$/); await espera(5);
    fireEvent.click(botao(/^Marcar todas/)); await espera(30);
    const { sets } = mocks.invoke.mock.calls.find(([fn]) => fn === 'analyze-gym')[1].body;
    expect(sets.map((s) => [s.reps, s.weight])).toEqual([[12, 40], [12, 40], [12, 40], [10, 40]]);
  });

  it.each([['apagadas', () => escreve(0, 'reps', '')], ['a descer até 0', () => { escreve(0, 'reps', '1'); passo(0, 'reps', -1); }]])('4) repetições %s: o peso que entrou sozinho sai com elas', async (_, tira) => {
    await doPlano();
    escreve(0, 'reps', '12'); escreve(1, 'reps', '12'); tira();
    expect(ecra()[0]).toMatchObject({ reps: '', kg: '' });
    expect(await guarda()).toEqual([{ set_index: 1, reps: 12, weight: 40 }]);
  });

  it('4) o contrário: um peso escrito pela pessoa fica', async () => {
    await doPlano();
    escreve(0, 'reps', '12'); escreve(0, 'kg', '45'); escreve(0, 'reps', '');
    expect(await guarda()).toEqual([{ set_index: 0, reps: null, weight: 45 }]);
  });

  it('5) o peso apagado não volta ao reabrir o rascunho e mexer nas repetições', async () => {
    await doPlano();
    escreve(0, 'reps', '12'); escreve(0, 'kg', '');
    await recarrega();
    escreve(0, 'reps', '10'); passo(0, 'reps', 1);
    expect(ecra()[0]).toMatchObject({ reps: '11', kg: '' });
    expect(await guarda()).toEqual([{ set_index: 0, reps: 11, weight: null }]);
  });

  it('5) o que entrou sozinho continua a sair com as repetições depois de reabrir o rascunho', async () => {
    await doPlano();
    escreve(0, 'reps', '12'); escreve(1, 'reps', '12');
    await recarrega();
    escreve(0, 'reps', '');
    expect(await guarda()).toEqual([{ set_index: 1, reps: 12, weight: 40 }]);
  });

  it('5) o peso descido até 0 com «−» fica apagado, e o ✓ não o repõe', async () => {
    await doPlano();
    escreve(0, 'reps', '12'); escreve(0, 'kg', '2.5'); passo(0, 'kg', -1);
    expect(ecra()[0].kg).toBe('');
    escreve(0, 'reps', '10'); visto(0);
    expect(serie(0)).toHaveTextContent('Série 1 · 10 reps');
    expect(serie(0)).not.toHaveTextContent('kg');
    expect(await guarda()).toEqual([{ set_index: 0, reps: 10, weight: null }]);
  });
});

/* 21.ª crítica, n.º 69: «Remover» o que ainda não está guardado. A editar, o toque só o tira do formulário: o treino
   gravado só muda ao guardar. */
describe('Ginásio · remover um exercício', () => {
  it.each([['num treino por gravar', false], ['a editar um treino gravado', true]])('%s: «Remover», e nada se apaga no toque', async (_, edita) => {
    if (edita) { useAppStore.setState({ gymSessions: [GRAVADO] }); monta(true); await espera(5); } else await livre();
    if (!botao('Mais opções, Prensa')) toca(/^Prensa/);
    toca('Mais opções, Prensa');
    expect(botao(/^Eliminar/)).toBeNull();
    toca('Remover Prensa'); await espera(5);
    expect(screen.getByText('Prensa removido.')).toBeInTheDocument();
    expect(ecra()).toEqual([]);
    expect(mocks.invoke).not.toHaveBeenCalled();
    expect(useAppStore.getState().gymSessions).toEqual(edita ? [GRAVADO] : []);
  });
});

// ── Ao acaso ────────────────────────────────────────────────────────────
/* A regra, escrita à parte do código. `o` é a origem do peso: 'sozinho', 'mao', 'apagado' ou null. */
const nova = (plano) => ({ reps: '', kg: '', o: null, plano, feita: false });
const sugere = (m, i) => {
  if (m.edita) return { reps: '', kg: '' }; // a editar não há sugestões
  const antes = m.series.slice(0, i).reverse();
  if (m.series[i].plano) return { reps: '12', kg: antes.find((s) => s.kg !== '')?.kg || '40' };
  const a = antes.find((s) => s.reps !== '' || s.kg !== '');
  return a ? { reps: a.reps, kg: a.kg } : { reps: '10', kg: '40' };
};
const mudaReps = (m, i, v) => {
  const s = m.series[i]; const sug = sugere(m, i);
  s.reps = v;
  if (v === '' && s.o === 'sozinho') { s.kg = ''; s.o = null; }
  if (v !== '' && s.kg === '' && s.o !== 'apagado' && !m.edita && sug.kg !== '') { s.kg = sug.kg; s.o = 'sozinho'; }
};
const mudaKg = (m, i, v) => Object.assign(m.series[i], { kg: v, o: v === '' ? 'apagado' : 'mao' });

async function corre(cenario, ops) {
  cleanup(); localStorage.clear();
  const m = { edita: cenario === 'edita', series: [] };
  useAppStore.setState({ gymSessions: m.edita ? [GRAVADO] : [], coachPlanItems: [PLANO], planItemPrefill: null });
  if (cenario === 'plano') { await doPlano(); m.series = [nova(true), nova(true), nova(true)]; }
  if (cenario === 'livre') { await livre(); m.series = [nova(false)]; }
  if (cenario === 'edita') { monta(true); await espera(5); m.series = [{ ...nova(false), reps: '10' }, { ...nova(false), reps: '10', kg: '30', o: 'mao' }]; }
  const compara = (op) => {
    const e = JSON.stringify(ecra()); const x = JSON.stringify(m.series.map((s) => ({ reps: s.reps, kg: s.kg.replace('.', ','), feita: s.feita })));
    if (e !== x) return `${op}: no ecrã ${e}, pela regra ${x}`;
    const kgs = ecra().map((s) => num(s.kg)).filter((v) => v !== null).sort((a, b) => a - b);
    const fmt = (v) => String(v).replace('.', ',');
    const diz = resumo().match(/× ([\d,–]+) kg/)?.[1] || resumo().match(/^([\d,–]+) kg/)?.[1] || '';
    const quer = !kgs.length ? '' : kgs[0] === kgs.at(-1) ? fmt(kgs[0]) : `${fmt(kgs[0])}–${fmt(kgs.at(-1))}`;
    return diz === quer ? null : `${op}: o resumo diz «${resumo()}», os campos têm «${quer}» kg`;
  };
  for (const op of ops) {
    const nome = JSON.stringify(op); const i = (op.i || 0) % m.series.length; const s = m.series[i];
    const mexe = ['reps', 'kg', 'passoReps', 'passoKg'].includes(op.t);
    if (mexe && s.feita) continue;
    if (op.t === 'reps' && s.reps !== op.v) { escreve(i, 'reps', op.v); mudaReps(m, i, op.v); }
    if (op.t === 'kg' && s.kg !== op.v) { escreve(i, 'kg', op.v); mudaKg(m, i, op.v); }
    if (op.t === 'passoReps') {
      const base = Number(s.reps || sugere(m, i).reps || 0);
      passo(i, 'reps', op.d);
      if (op.d > 0 || base > 0) mudaReps(m, i, base + op.d > 0 ? String(base + op.d) : '');
    }
    if (op.t === 'passoKg') {
      // Só parte da sugestão que está à vista: com repetições escritas, ou apagado, o campo diz «kg».
      const base = Number(s.kg || (s.reps === '' && s.o !== 'apagado' ? sugere(m, i).kg : 0) || 0);
      passo(i, 'kg', op.d);
      if (op.d > 0 || base > 0) mudaKg(m, i, base + 2.5 * op.d > 0 ? String(base + 2.5 * op.d) : '');
    }
    if (op.t === 'visto') {
      visto(i);
      if (!s.feita && s.reps === '') {
        const sug = sugere(m, i);
        if (s.kg === '' && s.o !== 'apagado' && sug.kg !== '') { s.kg = sug.kg; s.o = 'sozinho'; s.reps = sug.reps; }
        else if (!m.edita || s.kg === '') s.reps = sug.reps;
      }
      s.feita = !s.feita;
    }
    if (op.t === 'junta' && m.series.length < 5) { toca(/^\+?\s*Série$/); m.series.push(nova(false)); }
    if (op.t === 'recarrega') await recarrega(m.edita);
    await espera();
    const mal = compara(nome); if (mal) return mal;
  }
  if (!doEcra().length) return null;
  if (m.edita && !botao(/^Guardar alterações$/)) return null; // nada mudou
  const quer = JSON.stringify(doEcra());
  /* Mexer e voltar ao que estava gravado: as séries não mudaram, e a app só grava a data e o nome, sem o pedido à
     Carol. Só aí é que não o ter mandado está certo. */
  if (m.edita && quer === JSON.stringify(GRAVADO.workout_session_sets.map(({ set_index, reps, weight }) => ({ set_index, reps, weight })))) {
    const enviou = await guarda(true).then(() => true, (e) => { if (e.message !== 'não enviou') throw e; return false; });
    return enviou ? `guardar: nada mudou (${quer}) e o pedido foi` : null;
  }
  const foi = JSON.stringify(await guarda(m.edita));
  return foi === quer ? null : `guardar: no ecrã ${quer}, no pedido ${foi}`;
}

const gera = (R, n) => {
  const de = (a) => a[Math.floor(R() * a.length)];
  return Array.from({ length: n }, () => {
    const i = Math.floor(R() * 5);
    return de([
      { t: 'reps', i, v: de(['12', '8', '1']) }, { t: 'reps', i, v: de(['12', '8', '1']) }, { t: 'reps', i, v: '' },
      { t: 'kg', i, v: de(['50', '2.5', '22.5']) }, { t: 'kg', i, v: '' }, { t: 'passoReps', i, d: de([1, -1]) }, { t: 'passoKg', i, d: de([1, -1]) },
      { t: 'visto', i }, { t: 'junta' }, { t: 'recarrega' },
    ]);
  });
};

describe('Ginásio · o peso ao acaso: o pedido é igual ao ecrã', () => {
  const N = Number(process.env.PESO_N || 8);
  it.each(['plano', 'livre', 'edita'])('%s', async (cenario) => {
    for (let s = 1; s <= N; s += 1) {
      const ops = gera(rnd(s * 7919), 4 + (s % 14));
      const mal = await corre(cenario, ops);
      if (mal) throw new Error(`semente ${s}: ${mal}\n${JSON.stringify(ops)}`);
    }
  }, 600000);
});
