import React from 'react';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

/* O peso e as repetições das séries (21.ª crítica, n.º 11, decisão do Rui): o sugerido de um entra no campo quando se
   escreve o outro, à vista e corrigível; apagado de propósito, fica vazio. Uma série sem valores nunca fica feita. O
   que se grava é o que está no campo, por isso aqui prova-se pelo pedido enviado. No fim, sequências de toques ao
   acaso, de sementes fixas, comparadas a cada passo com um modelo escrito da regra e, ao guardar, o pedido com o ecrã. Para correr muitas: PESO_N=300. */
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
const ecra = (onde = document) => [...onde.querySelectorAll('.v2-exed-set, [data-testid="serie-feita"]')].map((s) => {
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

describe('Ginásio · as repetições sugeridas entram com o peso', () => {
  it('do plano, só com o peso escrito: o 12 entra no campo, à vista, e vai no pedido', async () => {
    await doPlano();
    escreve(0, 'kg', '45'); passo(1, 'kg', 1);
    expect(ecra().slice(0, 2)).toEqual([{ reps: '12', kg: '45', feita: false }, { reps: '12', kg: '47,5', feita: false }]);
    expect(await guarda()).toEqual([{ set_index: 0, reps: 12, weight: 45 }, { set_index: 1, reps: 12, weight: 47.5 }]);
  });
  it('apagado o peso, sai o 12 que entrou sozinho, também depois de reabrir o rascunho', async () => {
    await doPlano();
    escreve(0, 'kg', '45'); escreve(1, 'kg', '45');
    await recarrega();
    escreve(0, 'kg', '');
    expect(ecra()[0]).toMatchObject({ reps: '', kg: '' });
    expect(await guarda()).toEqual([{ set_index: 1, reps: 12, weight: 45 }]);
  });
  it('o contrário: repetições escritas pela pessoa ficam, com o peso apagado', async () => {
    await doPlano();
    escreve(0, 'kg', '45'); escreve(0, 'reps', '8'); escreve(0, 'kg', '');
    expect(await guarda()).toEqual([{ set_index: 0, reps: 8, weight: null }]);
  });
  it('apagadas de propósito, ficam vazias, sem nada a cinzento, e o peso não as traz de volta', async () => {
    await doPlano();
    escreve(0, 'kg', '45'); escreve(0, 'reps', ''); escreve(0, 'kg', '50');
    expect(ecra()[0]).toMatchObject({ reps: '', kg: '50' });
    expect(campo(0, 'reps')).toHaveAttribute('placeholder', 'Reps');
    expect(await guarda()).toEqual([{ set_index: 0, reps: null, weight: 50 }]);
  });
  it('a editar um treino gravado, nada entra', async () => {
    useAppStore.setState({ gymSessions: [{ ...GRAVADO, workout_session_sets: [{ id: 'a', exercise_name: 'Prensa', set_index: 0, reps: 10, weight: 30 }, { id: 'b', exercise_name: 'Prensa', set_index: 1, reps: null, weight: 30 }] }] });
    monta(true); await espera(5);
    escreve(1, 'kg', '35');
    expect(await guarda(true)).toEqual([{ set_index: 0, reps: 10, weight: 30 }, { set_index: 1, reps: null, weight: 35 }]);
  });
  it('sem nenhuma repetição sugerida, fica como está', async () => {
    useAppStore.setState({ exerciseLocker: [] });
    await livre(); escreve(0, 'kg', '35');
    expect(await guarda()).toEqual([{ set_index: 0, reps: null, weight: 35 }]);
  });
  it('num exercício em segundos, entram os segundos do plano', async () => {
    useAppStore.setState({ coachPlanItems: [{ ...PLANO, prescription: { blocks: [{ type: 'forca', name: 'Prancha', sets: 1, reps: 30, goal: '30 s' }] } }] });
    await doPlano(); escreve(0, 'kg', '10');
    expect(campo(0, 'reps')).toHaveValue('30');
  });
});

describe('Ginásio · o ✓ numa série vazia não a dá como feita', () => {
  it('a editar, «Juntar série» e ✓: fica por fazer, com o foco nas repetições, e as outras contam', async () => {
    useAppStore.setState({ gymSessions: [GRAVADO] });
    monta(true); await espera(5);
    toca(/^\+?\s*Série$/); await espera(5);
    visto(0); visto(2);
    expect(campo(2, 'reps')).toHaveFocus();
    expect(ecra().map((s) => s.feita)).toEqual([true, false, false]);
    expect(resumo()).toMatch(/1\/3 feitas$/);
  });
  it('num treino novo sem historial: nenhuma feita, e ao guardar aparece o aviso', async () => {
    useAppStore.setState({ exerciseLocker: [] });
    await livre(); visto(0);
    expect(campo(0, 'reps')).toHaveFocus();
    expect(resumo()).not.toMatch(/feitas/);
    const g = botao(/^Guardar treino$/);
    if (g) { fireEvent.click(g); await espera(5); expect(screen.getByTestId('gr-unfinished-dialog')).toBeInTheDocument(); }
    expect(mocks.invoke).not.toHaveBeenCalled();
  });
  it('um rascunho de antes com um ✓ vazio não o mostra feito', async () => {
    useAppStore.setState({ exerciseLocker: [] });
    await livre(); escreve(0, 'reps', '8'); visto(0); await espera(700);
    act(() => { window.dispatchEvent(new Event('pagehide')); }); vista.unmount();
    const k = Object.keys(localStorage).find((x) => localStorage.getItem(x)?.includes('"exercises"'));
    localStorage.setItem(k, localStorage.getItem(k).replace('"reps":"8"', '"reps":""'));
    monta(); await espera(5);
    expect(ecra()).toEqual([{ reps: '', kg: '', feita: false }]);
    expect(resumo()).not.toMatch(/feitas/);
  });
  it('em segundos e em cardio: o mesmo, com o foco nos segundos e no tempo; com valor, fica feita', async () => {
    useAppStore.setState({ exerciseLocker: [] });
    await livre();
    fireEvent.change(screen.getByPlaceholderText('Nome do exercício'), { target: { value: 'Prancha' } }); await espera();
    visto(0); expect(campo(0, 'reps')).toHaveFocus(); expect(resumo()).not.toMatch(/feitas/);
    escreve(0, 'reps', '30'); visto(0); expect(resumo()).toMatch(/1\/1 feitas/);
    toca(/Adicionar exercício/); await espera();
    const nome = document.querySelectorAll('[id^="gs-name-"]')[0];
    fireEvent.change(nome, { target: { value: 'Passadeira' } }); await espera(5);
    const linha = () => document.querySelector('.v2-exed-cardio');
    const min = () => linha().querySelector('[id^="gs-cardio-min-"]');
    const v = () => linha().querySelector('[aria-pressed]');
    fireEvent.click(v()); expect(min()).toHaveFocus(); expect(v()).toHaveAttribute('aria-pressed', 'false');
    fireEvent.change(min(), { target: { value: '0' } }); fireEvent.click(v()); expect(v()).toHaveAttribute('aria-pressed', 'false');
    fireEvent.change(min(), { target: { value: '20' } }); fireEvent.click(v()); expect(v()).toHaveAttribute('aria-pressed', 'true');
    fireEvent.change(min(), { target: { value: '' } }); expect(v()).toHaveAttribute('aria-pressed', 'false');
    const dist = linha().querySelector('[id^="gs-cardio-dist-"]') || (toca(/^\+ (km|metros)$/), linha().querySelector('[id^="gs-cardio-dist-"]'));
    fireEvent.change(dist, { target: { value: '3' } });
    if (v().getAttribute('aria-pressed') === 'false') fireEvent.click(v());
    expect(v()).toHaveAttribute('aria-pressed', 'true');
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
/* A regra, escrita à parte do código. `o` e `ro` são a origem do peso e das repetições: 'sozinho', 'mao', 'apagado' ou
   null. `ex` é o exercício da série. */
const LOCKER = { Prensa: { reps: '10', kg: '40' }, Supino: { reps: '9', kg: '22.5' } }; // «Remada» não tem historial
const nova = (ex, plano = false) => ({ ex, reps: '', kg: '', o: null, ro: null, plano, feita: false });
const vazia = (s) => s.reps === '' && s.kg === '';
const sugere = (m, i) => {
  if (m.edita) return { reps: '', kg: '' }; // a editar não há sugestões
  const s = m.series[i];
  const antes = m.series.slice(0, i).filter((x) => x.ex === s.ex).reverse();
  if (s.plano) return { reps: '12', kg: antes.find((x) => x.kg !== '')?.kg || '40' };
  const a = antes.find((x) => !vazia(x));
  return a ? { reps: a.reps, kg: a.kg } : LOCKER[s.ex] || { reps: '', kg: '' };
};
/** O que se vê a cinzento: as repetições só sem peso escrito, o peso só sem repetições escritas e se não foi apagado. */
const cinzento = (m, i) => {
  const s = m.series[i]; const sug = sugere(m, i);
  return { reps: vazia(s) ? sug.reps : '', kg: vazia(s) && s.o !== 'apagado' ? sug.kg : '' };
};
const mudaReps = (m, i, v) => {
  const s = m.series[i]; const sug = sugere(m, i);
  s.reps = v; s.ro = v === '' ? 'apagado' : 'mao';
  if (v === '' && s.o === 'sozinho') { s.kg = ''; s.o = null; }
  if (v !== '' && s.kg === '' && s.o !== 'apagado' && sug.kg !== '') { s.kg = sug.kg; s.o = 'sozinho'; }
};
const mudaKg = (m, i, v) => {
  const s = m.series[i]; const sug = sugere(m, i);
  s.kg = v; s.o = v === '' ? 'apagado' : 'mao';
  if (v === '' && s.ro === 'sozinho') { s.reps = ''; s.ro = null; }
  if (v !== '' && s.reps === '' && s.ro !== 'apagado' && sug.reps !== '') { s.reps = sug.reps; s.ro = 'sozinho'; }
};
/** O ✓: fica com o que mostra; sem nada, não fica feita. */
const marca = (s, c) => {
  if (c.kg !== '') { s.kg = c.kg; s.o = 'sozinho'; }
  if (c.reps !== '') s.reps = c.reps;
  s.feita = !vazia(s);
};
const bloco = (nome) => [...document.querySelectorAll('[data-testid="exercicio-bloco"]')].find((b) => b.querySelector('[id^="gs-name-"]').value === nome);
/** Junta à mão um exercício: entra no topo da lista. */
const juntaExercicio = async (nome) => {
  toca(/Adicionar exercício/); await espera();
  fireEvent.change(document.querySelector('[id^="gs-name-"]'), { target: { value: nome } }); await espera();
};
/** As séries do ecrã, com o exercício e a posição nele: o que o pedido tem de levar. */
const pedidoDoEcra = () => [...document.querySelectorAll('[data-testid="exercicio-bloco"]')].flatMap((b) => ecra(b).map((s, k) => (
  { exercise_name: b.querySelector('[id^="gs-name-"]').value, set_index: k, reps: num(s.reps), weight: num(s.kg) }))).filter((s) => s.reps !== null || s.weight !== null);

async function corre(cenario, ops, fim = 'assim') {
  cleanup(); localStorage.clear();
  const m = { edita: cenario === 'edita', series: [] };
  useAppStore.setState({
    gymSessions: m.edita ? [GRAVADO] : [], coachPlanItems: [PLANO], planItemPrefill: null,
    exerciseLocker: Object.entries(LOCKER).map(([name, l]) => ({ name, name_key: name.toLowerCase(), block_type: 'forca', last_weight: Number(l.kg), last_reps: Number(l.reps) })),
  });
  if (cenario === 'plano' || cenario === 'plano e à mão') { await doPlano(); m.series = [1, 2, 3].map(() => nova('Prensa', true)); }
  if (cenario === 'livre') { await livre(); m.series = [nova('Prensa')]; }
  if (cenario === 'sem historial') { await livre(); fireEvent.change(document.querySelector('[id^="gs-name-"]'), { target: { value: 'Remada' } }); await espera(); m.series = [nova('Remada')]; }
  if (cenario === 'edita') { monta(true); await espera(5); m.series = [{ ...nova('Prensa'), reps: '10' }, { ...nova('Prensa'), reps: '10', kg: '30', o: 'mao' }]; }
  const compara = (op) => {
    const e = JSON.stringify(ecra()); const x = JSON.stringify(m.series.map((s) => ({ reps: s.reps, kg: s.kg.replace('.', ','), feita: s.feita })));
    if (e !== x) return `${op}: no ecrã ${e}, pela regra ${x}`;
    for (const nome of new Set(m.series.map((s) => s.ex))) {
      const b = bloco(nome); const texto = b.querySelector('[data-testid="exercicio-resumo"]')?.textContent || '';
      const minhas = m.series.filter((s) => s.ex === nome); const feitas = minhas.filter((s) => s.feita).length;
      if ((texto.match(/(\d+\/\d+) feitas/)?.[1] || '') !== (feitas ? `${feitas}/${minhas.length}` : '')) return `${op}: ${nome}, ${feitas} feitas, e o resumo diz «${texto}»`;
      const kgs = minhas.map((s) => num(s.kg)).filter((v) => v !== null).sort((a, c) => a - c);
      const fmt = (v) => String(v).replace('.', ',');
      const diz = texto.match(/([\d,–]+) kg/)?.[1] || '';
      const quer = !kgs.length ? '' : kgs[0] === kgs.at(-1) ? fmt(kgs[0]) : `${fmt(kgs[0])}–${fmt(kgs.at(-1))}`;
      if (diz !== quer) return `${op}: o resumo diz «${texto}», os campos têm «${quer}» kg`;
    }
    return null;
  };
  for (const op of ops) {
    const nome = JSON.stringify(op); const i = (op.i || 0) % m.series.length; const s = m.series[i];
    const mexe = ['reps', 'kg', 'passoReps', 'passoKg'].includes(op.t);
    if (mexe && s.feita) continue;
    if (op.t === 'reps' && s.reps !== op.v) { escreve(i, 'reps', op.v); mudaReps(m, i, op.v); }
    if (op.t === 'kg' && s.kg !== op.v) { escreve(i, 'kg', op.v); mudaKg(m, i, op.v); }
    if (op.t === 'passoReps' || op.t === 'passoKg') {
      const qual = op.t === 'passoReps' ? 'reps' : 'kg'; const d = op.d * (qual === 'reps' ? 1 : 2.5);
      const base = Number(s[qual] || cinzento(m, i)[qual] || 0); // só parte do que está à vista
      passo(i, qual, op.d);
      if (op.d > 0 || base > 0) (qual === 'reps' ? mudaReps : mudaKg)(m, i, base + d > 0 ? String(base + d) : '');
    }
    if (op.t === 'visto') {
      visto(i);
      if (s.feita) s.feita = false; else {
        marca(s, cinzento(m, i));
        if (!s.feita && document.activeElement !== campo(i, 'reps')) return `${nome}: o ✓ numa série vazia não levou o foco às repetições`;
      }
    }
    if (op.t === 'junta' && m.series.length < 7) {
      const b = bloco(s.ex); const fimDoBloco = m.series.findLastIndex((x) => x.ex === s.ex);
      fireEvent.click(b.querySelector('[data-testid="exed-add-set"]')); m.series.splice(fimDoBloco + 1, 0, nova(s.ex));
    }
    if (op.t === 'exercicio' && !m.edita) {
      const novo = op.v; if (m.series.some((x) => x.ex === novo)) continue;
      await juntaExercicio(novo); m.series.unshift(nova(novo));
    }
    if (op.t === 'recarrega') await recarrega(m.edita);
    await espera();
    const mal = compara(nome); if (mal) return mal;
  }
  const tudo = m.series.every((s) => vazia(s)) && !(fim === 'marca' && m.series.some((s) => s.plano));
  if (tudo) return null;
  if (m.edita && !botao(/^Guardar alterações$/)) return null; // nada mudou
  // O diálogo do plano só aparece com uma série dele por mexer; «Marcar todas» leva tudo o que mostra números.
  const marcaTodas = fim === 'marca' && m.series.some((s) => s.plano && !s.feita && vazia(s));
  if (marcaTodas) {
    const vistas = m.series.map((_, i) => cinzento(m, i));
    m.series.forEach((s, i) => { if (!s.feita) marca(s, vistas[i]); });
    mocks.invoke.mockClear();
    toca(/^Guardar treino$/); await espera(5);
    toca(/^Marcar todas como feitas e guardar$/); await espera(20);
    const sobra = m.series.some((s) => !s.feita);
    const aviso = !!screen.queryByTestId('gr-unfinished-dialog');
    if (sobra !== aviso) return `marcar todas: ${sobra ? 'sobrou uma série vazia e não avisou' : 'avisou sem sobrar nada'}`;
    if (sobra) {
      if (mocks.invoke.mock.calls.length) return 'marcar todas: gravou antes da resposta ao aviso';
      const mal = compara('marcar todas'); if (mal) return mal;
      toca(/^Guardar assim$/); await espera(20);
    }
    const daRegra = JSON.stringify([...new Set(m.series.map((s) => s.ex))].flatMap((ex) => m.series.filter((s) => s.ex === ex)
      .map((s, k) => ({ exercise_name: ex, set_index: k, reps: num(s.reps), weight: num(s.kg) }))).filter((s) => s.reps !== null || s.weight !== null));
    const pedido = mocks.invoke.mock.calls.find(([fn]) => fn === 'analyze-gym');
    if (!pedido) return 'marcar todas: não enviou';
    const foi = JSON.stringify(pedido[1].body.sets.map(({ exercise_name, set_index, reps, weight }) => ({ exercise_name, set_index, reps, weight })));
    return foi === daRegra ? null : `marcar todas: pela regra ${daRegra}, no pedido ${foi}`;
  }
  const quer = JSON.stringify(pedidoDoEcra().map(({ set_index, reps, weight }) => ({ set_index, reps, weight })));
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
    const i = Math.floor(R() * 7);
    return de([
      { t: 'reps', i, v: de(['12', '8', '1']) }, { t: 'reps', i, v: de(['12', '8', '1']) }, { t: 'reps', i, v: '' },
      { t: 'kg', i, v: de(['50', '2.5', '22.5']) }, { t: 'kg', i, v: de(['50', '2.5', '22.5']) }, { t: 'kg', i, v: '' }, { t: 'passoReps', i, d: de([1, -1]) }, { t: 'passoKg', i, d: de([1, -1]) },
      { t: 'visto', i }, { t: 'visto', i }, { t: 'junta', i }, { t: 'recarrega' }, { t: 'exercicio', v: de(['Supino', 'Remada']) },
    ]);
  });
};

describe('Ginásio · as séries ao acaso: o pedido é igual ao ecrã', () => {
  const N = Number(process.env.PESO_N || 8);
  it.each(['plano', 'plano e à mão', 'livre', 'sem historial', 'edita'])('%s', async (cenario) => {
    for (let s = 1; s <= N; s += 1) {
      const ops = gera(rnd(s * 7919), 4 + (s % 14));
      if (cenario === 'plano e à mão') ops.unshift({ t: 'exercicio', v: s % 3 ? 'Supino' : 'Remada' });
      const mal = await corre(cenario, ops, s % 2 || cenario === 'plano e à mão' ? 'marca' : 'assim');
      if (mal) throw new Error(`semente ${s}: ${mal}\n${JSON.stringify(ops)}`);
    }
  }, 600000);

  it('«Marcar todas» leva o Supino juntado à mão, com os números a cinzento, e a série a mais de um exercício já com ✓', async () => {
    expect(await corre('plano', [{ t: 'exercicio', v: 'Supino' }], 'marca')).toBeNull();
    expect(await corre('plano', [{ t: 'exercicio', v: 'Supino' }, { t: 'visto', i: 0 }, { t: 'junta', i: 0 }], 'marca')).toBeNull();
    expect(mocks.invoke.mock.calls.at(-1)[1].body.sets.map((x) => [x.exercise_name, x.reps, x.weight]))
      .toEqual([['Supino', 9, 22.5], ['Supino', 9, 22.5], ['Prensa', 12, 40], ['Prensa', 12, 40], ['Prensa', 12, 40]]);
  });
  it('«Marcar todas» com um exercício sem número nenhum: o aviso que já existe, antes de gravar', async () => {
    expect(await corre('plano', [{ t: 'exercicio', v: 'Remada' }], 'marca')).toBeNull();
  });
});
