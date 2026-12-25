/* Registo de ginásio ao acaso (revisão do print trocado, 3.ª ronda): sequências de toques geradas de uma semente fixa,
   comparadas, passo a passo, com um modelo escrito da regra e não do código. Partiu da sonda do revisor (rev20p).

   A regra, como está no modelo:
   - o que ele escreveu fica sempre; um campo lido é substituído pela leitura seguinte, um campo alvo (a duração do
     plano) também;
   - tirar um print lido larga logo tudo o que veio de leituras e ninguém mudou (os campos voltam ao alvo ou a vazios,
     os blocos intactos saem), mesmo com outros prints a ficar, que passam a estar por ler; os blocos lidos que ele
     mudou ficam, com o lugar, e a leitura seguinte é «com print saído»;
   - cada bloco lido tem um lugar (o valor de quando foi lido e a ordem); a leitura nova casa primeiro pelo valor lido
     e só o que sobra pela ordem, e só sem print saído. Num lugar intacto entra o novo; num que ele mudou fica o dele.
     Com um print saído o novo que sobra entra e o lugar intacto que não veio sai; sem print saído fica;
   - «Seguir sem os prints» larga o mesmo que tirar um print lido, e o «Anular» devolve o que saiu e continua igual;
   - recarregar guarda tudo (os lugares e o print saído também). */
import React from 'react';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import { useAppStore } from '../../store';
import GymRegistration from '../../components/Gym/GymRegistration';
import { ToastProvider } from '../../components/shared/ToastProvider';
import { todayISO } from '../../lib/utils';
import { parseDurationInput } from '../../utils/gymSets';
import { media } from './corrida';

const T = (ms = 0) => act(() => new Promise((r) => setTimeout(r, ms)));
const HOJE = todayISO();
const IT = {
  A: { id: 'gA', plan_id: 'pg', kind: 'ginasio', planned_date: HOJE, status: 'pendente', title: 'Força A', target_duration_min: 50, prescription: null },
  B: { id: 'gB', plan_id: 'pg', kind: 'ginasio', planned_date: HOJE, status: 'pendente', title: 'Força B', target_duration_min: 35, prescription: null },
};
const IDS = { dur: 'gr-duracao-ex-43m', cal: 'gr-calorias-kcal', fcm: 'gr-fc-media-bpm', nome: 'gr-nome-da-sessao-opcional-ex' };
const F = Object.keys(IDS);
const el = (f) => document.getElementById(IDS[f]);
const ver = (f) => { const e = el(f); return e ? (f === 'dur' ? (parseDurationInput(e.value) || '') : e.value) : null; };
const btn = (re) => screen.queryAllByRole('button', { name: re, hidden: true }).find((b) => !b.disabled) || null;
const abre = () => { const b = btn(/^Preencher à mão$/); if (b) fireEvent.click(b); };
const rasc = () => {
  window.dispatchEvent(new Event('pagehide'));
  for (const k of Object.keys(localStorage)) {
    try { const j = JSON.parse(localStorage.getItem(k)); if (j && j.readExercises) return j; } catch { /* outra chave */ }
  }
  return null;
};
const blocos = () => (rasc()?.exercises || []).map((e) => ({ key: e.key, nome: e.name, v: Number(e.sets[0]?.durationMin || 0), set: e.sets[0]?.key }));
const lista = (bs) => bs.map((b) => `${b.nome} ${b.v}`).sort().join(', ');
const valor = (f, v) => (f === 'dur' ? parseDurationInput(v) || '' : v);
// Um bloco lido que ninguém mudou: tem lugar e o valor é o de quando foi lido.
const intacto = (b) => b.lv != null && b.v === b.lv;
const clone = (x) => JSON.parse(JSON.stringify(x));

export async function corre(mocks, cenario, ops, { log = null } = {}) {
  cleanup(); media.clear(); localStorage.clear(); mocks.invoke.mockReset(); mocks.lento = false; if (mocks.lentos) mocks.lentos.length = 0;
  // Prints escolhidos com a compressão pendente (revisão de b3283fdb): entram em «entra», ou antes de uma op que não os espera.
  const espera = [];
  let pend = null; let falha = false; const envios = [];
  mocks.invoke.mockImplementation((fn, o) => {
    if (o.body.mode === 'preview') return new Promise((res) => { pend = res; });
    envios.push(o.body);
    if (falha) return Promise.resolve({ data: null, error: 'x', status: 500 });
    return Promise.resolve({ data: { session: { id: 's1', date: o.body.date }, sets: [{ id: 1 }] }, error: null });
  });
  const monta = () => {
    useAppStore.setState({ profile: { id: 'user-1' }, gymSessions: [], exerciseLocker: [], coachPlans: [{ id: 'pg', status: 'aceite' }], coachPlanItems: [IT.A, IT.B], planItemPrefill: cenario === 'inicio' ? IT.A : null, navGuard: null });
    return render(<ToastProvider><GymRegistration onClose={() => {}} /></ToastProvider>);
  };
  let r = monta(); await T(5); abre(); await T(0);
  const novo = () => {
    const c = {};
    for (const f of F) c[f] = { v: '', o: 'vazio', p: null };
    if (cenario === 'inicio') c.dur = { v: 3000, o: 'alvo', p: null };
    return { c, alvo: cenario === 'inicio' ? 3000 : '', b: [], fotos: [], lidos: null, gone: false, lida: false, tentou: false, plano: null, leitura: null };
  };
  let m = novo(); let prints = 0; let sujo = false; let anula = null; let desfaz = null; let manuais = 0;
  const largaCampos = (keys) => {
    const foi = [];
    for (const f of keys) {
      if (m.c[f].o !== 'lido') continue;
      const a = f === 'dur' ? m.alvo : '';
      m.c[f] = { v: a, o: a ? 'alvo' : 'vazio', p: null }; foi.push(f);
    }
    return foi;
  };
  // Larga os lidos: os campos e os blocos intactos saem; os blocos mudados guardam o lugar; a leitura seguinte é com print saído.
  const largaTudo = () => {
    const foi = largaCampos(F);
    const bs = m.b.filter(intacto);
    m.b = m.b.filter((b) => !intacto(b));
    m.lidos = null; m.gone = m.b.some((b) => b.lv != null);
    return { foi, bs };
  };
  const troca = (n) => { if (m.c.dur.o === 'alvo' || m.c.dur.o === 'vazio') m.c.dur = { v: n, o: n ? 'alvo' : 'vazio', p: null }; m.alvo = n; };
  const nf = () => screen.queryAllByRole('button', { name: /^Remover print \d+$/ }).length;
  const compara = (op) => {
    abre();
    for (const f of F) {
      const s = ver(f);
      if (s === null) return `${op}: campo ${f} não está no ecrã`;
      if (String(s) !== String(m.c[f].v)) return `${op}: ${f} no ecrã «${s}», pela regra «${m.c[f].v}» (${m.c[f].o})`;
    }
    const e = lista(blocos()); const x = lista(m.b);
    if (e !== x) return `${op}: blocos no ecrã «${e}», pela regra «${x}»`;
    return null;
  };
  // A leitura nova dos blocos, pela regra dos lugares.
  const casa = (ex) => {
    const lugares = m.b.filter((b) => b.lv != null).sort((a, b) => a.ord - b.ord);
    const livres = [...lugares]; const semPar = [];
    const junta = (x, k, p) => {
      livres.splice(livres.indexOf(p), 1);
      if (intacto(p)) Object.assign(p, { v: x.v, lv: x.v, ord: k, p: x.p });
      else p.ord = k;
    };
    ex.forEach((x, k) => { const p = livres.find((b) => b.lv === x.v); if (p) junta(x, k, p); else semPar.push([x, k]); });
    for (const [x, k] of semPar) {
      if (!m.gone && livres.length) { junta(x, k, livres[0]); continue; }
      m.b.push({ nome: 'Passadeira', v: x.v, lv: x.v, ord: k, p: x.p });
    }
    livres.forEach((p, i) => {
      if (m.gone && intacto(p)) m.b.splice(m.b.indexOf(p), 1);
      else p.ord = ex.length + i;
    });
  };

  /* A imagem pendente entra (revisão de b3283fdb; bloqueava): fica no fim, os prints passam a estar por ler, e os
     «Anular» saem, também o que nasceu durante a compressão. */
  const entra = async (nome) => {
    const E = espera.shift(); mocks.lentos.shift()(); await T(5);
    m.fotos.push(E); m.lida = false; m.tentou = false; sujo = true; anula = null; desfaz = null;
    if (nf() !== m.fotos.length) return `${nome}: prints ${nf()} em vez de ${m.fotos.length} depois de entrar`;
    if (btn(/^Anular$/)) return `${nome}: o «Anular» ficou depois de o print entrar`;
    return null;
  };
  const COM_ESPERA = ['escreve', 'mesmo', 'tira', 'anula', 'desfaz', 'segue', 'junta', 'entra'];

  for (const op of ops) {
    const nome = JSON.stringify(op); abre();
    if (op.t === 'entra') { if (espera.length) { const e = await entra(nome); if (e) return e; } continue; }
    if (!COM_ESPERA.includes(op.t)) while (espera.length) { const e = await entra(`${nome} (antes, a pendente)`); if (e) return e; }
    if (op.t === 'escreve' || op.t === 'mesmo') {
      const e = el(op.f); const alvo = op.t === 'mesmo' ? e.value : op.v;
      if (op.t === 'mesmo' && !alvo) continue;
      if (op.t === 'mesmo') { fireEvent.change(e, { target: { value: op.f === 'nome' ? 'zz' : '77' } }); await T(0); }
      const igual = el(op.f).value === alvo;
      if (!igual) fireEvent.change(el(op.f), { target: { value: alvo } });
      await T(0);
      if (!igual) m.c[op.f] = alvo === '' ? { v: '', o: 'vazio', p: null } : { v: valor(op.f, alvo), o: 'escrito', p: null };
      sujo = true;
    }
    if (op.t === 'bloco') {
      const bs = blocos().filter((b) => b.nome === 'Passadeira'); if (!bs.length) continue;
      const b = bs[op.i % bs.length];
      const inp = document.getElementById(`gs-cardio-min-${b.set}`); if (!inp) return `${nome}: sem campo do bloco`;
      const mb = m.b.find((x) => x.nome === b.nome && x.v === b.v); if (!mb) return `${nome}: bloco fora do modelo`;
      fireEvent.change(inp, { target: { value: String(op.v) } }); await T(0);
      mb.v = op.v; sujo = true;
    }
    if (op.t === 'manual') {
      fireEvent.click(document.querySelector('[data-testid="exed-add"]')); await T(0);
      const b = blocos()[0]; manuais += 1; const n = `Remada ${String.fromCharCode(64 + manuais)}`;
      fireEvent.change(document.getElementById(`gs-name-${b.key}`), { target: { value: n } }); await T(0);
      m.b.push({ nome: n, v: 0, lv: null, ord: 0, p: null }); sujo = true;
    }
    if (op.t === 'junta') {
      if (m.fotos.length + espera.length >= 4) continue;
      prints += 1; const n = m.fotos.length;
      mocks.lento = !!op.lento;
      fireEvent.change(document.querySelector('input[type="file"]'), { target: { files: [new File(['p'], `p${prints}.jpg`, { type: 'image/jpeg' })] } });
      mocks.lento = false; await T(5);
      // Com a compressão pendente, ainda não entrou, e nada muda (o «Anular» também fica).
      if (op.lento) { if (nf() !== n) return `${nome}: entrou antes de comprimir`; espera.push({ pid: prints, c: op.c, ex: op.ex }); continue; }
      if (nf() !== n + 1) return `${nome}: print não entrou`;
      m.fotos.push({ pid: prints, c: op.c, ex: op.ex }); m.lida = false; m.tentou = false; sujo = true;
      anula = null; desfaz = null; // juntar um print tira os dois «Anular» (revisão de 7674f3f8)
    }
    if (op.t === 'tira') {
      if (!m.fotos.length) continue;
      const i = op.i % m.fotos.length; const f = m.fotos[i];
      const antesTira = clone(m);
      fireEvent.click(screen.getByRole('button', { name: `Remover print ${i + 1}` })); await T(5);
      m.fotos.splice(i, 1); m.lida = false; m.tentou = false; m.leitura = null; pend = null; sujo = true;
      let foi = []; let bs = [];
      if (m.lidos && m.lidos.includes(f.pid)) { const l = largaTudo(); foi = l.foi.map((k) => [k, m.c[k].v]); bs = clone(l.bs); }
      // Dois tirados seguidos: um só aviso, que repõe os dois (o de antes do primeiro).
      desfaz = desfaz ? { antes: desfaz.antes, foi: [...desfaz.foi, ...foi], bs: [...desfaz.bs, ...bs] } : { antes: antesTira, foi, bs };
    }
    if (op.t === 'ler') {
      if (!m.fotos.length || m.leitura) continue;
      const b = btn(/Ler e preencher|Ler os prints|Reler|Ler outra vez|Ler de novo|Tentar outra vez/); if (!b) continue;
      fireEvent.click(b); await T(0);
      if (!pend) return `${nome}: não pediu a leitura`;
      m.leitura = { fotos: m.fotos.map((x) => ({ ...x })), op };
      anula = null; desfaz = null; // começar uma leitura tira os dois «Anular»
    }
    if (op.t === 'fim' || (op.t === 'ler' && op.ja)) {
      if (!m.leitura || !pend) continue;
      const L = m.leitura; const res = pend; pend = null; m.leitura = null; const so = {}; let ex = [];
      if (!L.op.vazia) {
        for (const ph of L.fotos) {
          for (const [f, v] of Object.entries(ph.c)) if (!(L.op.menos || []).includes(f)) so[f] = { v, p: ph.pid };
          ex.push(...(ph.ex || []).map((v) => ({ v, p: ph.pid })));
        }
      }
      if (L.op.menosEx) ex = ex.filter((_, k) => k !== L.op.menosEx - 1);
      if (L.op.erro) {
        await act(async () => { res({ data: null, error: 'x', status: 500 }); await new Promise((q) => setTimeout(q, 5)); });
        m.tentou = L.fotos.length === m.fotos.length; m.lida = false;
      } else {
        const metrics = {};
        if (so.dur) metrics.duration_seconds = so.dur.v;
        if (so.cal) metrics.calories_kcal = so.cal.v;
        if (so.fcm) metrics.avg_hr = so.fcm.v;
        const preview = { exercises: ex.map((x) => ({ name: 'Passadeira', type: 'cardio', sets: [{ duration_seconds: x.v * 60 }] })), metrics, categories: [], class_types: [], session_name: so.nome ? so.nome.v : '' };
        const algum = Object.keys(so).length + ex.length > 0;
        await act(async () => { res({ data: { preview, readable: algum, questions: [] }, error: null }); await new Promise((q) => setTimeout(q, 5)); });
        // Os valores da leitura entram: nenhum «Anular» fica à vista (revisão de b6fe3542).
        anula = null; desfaz = null;
        if (btn(/^Anular$/)) return 'ler: «Anular» à vista depois de a leitura entrar';
        if (algum) {
          if (m.gone) largaCampos(F.filter((f) => !so[f]));
          for (const f of Object.keys(so)) if (m.c[f].o !== 'escrito') m.c[f] = { v: so[f].v, o: 'lido', p: so[f].p };
          casa(ex);
          m.lidos = L.fotos.map((x) => x.pid); m.gone = false; sujo = true;
        }
        m.lida = algum && L.fotos.length === m.fotos.length; m.tentou = L.fotos.length === m.fotos.length;
      }
    }
    if (op.t === 'plano') {
      if (cenario === 'inicio') continue;
      if (m.plano) {
        const b = btn(/^Mudar$/); if (!b) return 'sem Mudar';
        fireEvent.click(b); await T(0); troca(''); m.plano = null;
        const c = compara('Mudar'); if (c) return c;
      }
      if (op.q) {
        const b = screen.queryAllByRole('button', { name: /^Usar o plano: / })[op.q === 'A' ? 0 : 1]; if (!b) return 'sem Usar';
        fireEvent.click(b); await T(0); troca(IT[op.q].target_duration_min * 60); m.plano = op.q; sujo = true;
      }
    }
    if (op.t === 'recarrega') {
      if (!sujo) continue;
      await T(650); rasc(); r.unmount(); m.leitura = null; pend = null; anula = null; desfaz = null;
      r = monta(); await T(10); abre(); await T(0);
      if (nf() !== m.fotos.length) return `${nome}: prints ${nf()} em vez de ${m.fotos.length}`;
    }
    if (op.t === 'novo') {
      const b = btn(/^Começar de novo$/); if (!b) continue;
      await T(650); rasc(); const antes = clone(m);
      fireEvent.click(b); await T(15); abre(); m = novo(); pend = null; anula = null; desfaz = null; sujo = false;
      const c = compara('Começar de novo'); if (c) return c;
      if (nf()) return 'Começar de novo: ficaram prints';
      if (op.anula) {
        const a = btn(/^Anular$/); if (!a) return 'sem Anular';
        fireEvent.click(a); await T(20); abre(); await T(0);
        m = antes; m.leitura = null; m.tentou = false; m.lida = false; sujo = true;
        if (nf() !== m.fotos.length) return `Anular do começar: prints ${nf()} em vez de ${m.fotos.length}`;
      }
    }
    if (op.t === 'segue') {
      if (m.leitura || !m.fotos.length) continue;
      const g = btn(/^Guardar treino$/); if (!g) continue;
      falha = true; fireEvent.click(g); await T(5);
      const a = btn(/^Guardar assim$/); if (a) fireEvent.click(a);
      await T(30); falha = false;
      const s = btn(/^Seguir sem os prints$/); if (!s) continue;
      const antes = clone(m);
      fireEvent.click(s); await T(10);
      desfaz = null; // «Seguir sem os prints» tira o «Anular» do print tirado
      const { foi, bs } = largaTudo();
      m.fotos = []; m.lida = false; sujo = true;
      anula = { antes, foi: foi.map((f) => [f, m.c[f].v]), bs: clone(bs) };
    }
    if (op.t === 'anula') {
      if (!anula) continue;
      const a = btn(/^Anular$/); if (!a) { anula = null; continue; }
      fireEvent.click(a); await T(10); const A = anula; anula = null;
      // Nada mudou nos prints desde então: volta exatamente o que havia; o que ele mudou entretanto fica.
      for (const [f, v] of A.foi) if (String(m.c[f].v) === String(v) && m.c[f].o !== 'escrito') m.c[f] = { ...A.antes.c[f] };
      m.b.push(...A.bs);
      m.lidos = A.antes.lidos; m.lida = A.antes.lida; m.fotos = A.antes.fotos; m.gone = A.antes.gone; m.leitura = null;
      if (nf() !== m.fotos.length) return `Anular: prints ${nf()} em vez de ${m.fotos.length}`;
    }
    if (op.t === 'desfaz') {
      // O «Anular» do print tirado (revisão de 7674f3f8, 6).
      if (!desfaz) continue;
      const a = btn(/^Anular$/); if (!a) return `${nome}: sem o «Anular» do print tirado`;
      fireEvent.click(a); await T(10); const D = desfaz; desfaz = null;
      for (const [f, v] of D.foi) if (String(m.c[f].v) === String(v) && m.c[f].o !== 'escrito') m.c[f] = { ...D.antes.c[f] };
      m.b.push(...D.bs);
      m.lidos = D.antes.lidos; m.lida = D.antes.lida; m.tentou = D.antes.tentou; m.fotos = D.antes.fotos; m.gone = D.antes.gone; m.leitura = null; pend = null;
      if (nf() !== m.fotos.length) return `Anular do print: prints ${nf()} em vez de ${m.fotos.length}`;
      const c = compara('Anular do print'); if (c) return c;
    }
    if (op.t === 'guarda') {
      if (m.leitura) continue;
      const c0 = compara('antes de guardar'); if (c0) return c0;
      if (m.b.some((b) => b.nome !== 'Passadeira') || F.every((f) => m.c[f].v === '')) continue;
      const g = btn(/^(Guardar treino|Tentar de novo)$/);
      if (!g) return m.fotos.length && !m.lida && !m.tentou ? null : 'guarda: sem botão';
      const n = envios.length; fireEvent.click(g); await T(5);
      const a = btn(/^Guardar assim$/); if (a) fireEvent.click(a);
      await T(40);
      const e = envios[n]; if (!e) return `guarda: não enviou (${[...document.querySelectorAll('[role=alert]')].map((x) => x.textContent.slice(0, 90))})`;
      // A guardar, nenhum «Anular» à vista (revisão de b6fe3542).
      if (btn(/^Anular$/)) return 'guarda: «Anular» à vista a guardar';
      anula = null; desfaz = null;
      const env = { dur: e.duration_seconds ?? '', cal: e.calories_kcal ?? '', fcm: e.avg_hr ?? '', nome: e.name ?? '' };
      for (const f of F) {
        if (String(env[f]) !== String(m.c[f].v)) return `guarda: ${f} no ecrã ${m.c[f].v}, no pedido ${env[f]}`;
        const p = m.c[f].p;
        if (p && !m.fotos.some((x) => x.pid === p)) return `guarda: ${f} ${env[f]} veio de um print que já saiu`;
      }
      const s = (e.sets || []).map((x) => x.duration_seconds / 60).sort((x, y) => x - y).join();
      const q = m.b.map((b) => b.v).sort((x, y) => x - y).join();
      if (s !== q) return `guarda: séries no pedido «${s}», no ecrã «${q}»`;
      const orf = m.b.find((b) => intacto(b) && b.p && !m.fotos.some((x) => x.pid === b.p));
      if (orf) return `guarda: o bloco ${orf.v} veio de um print que já saiu`;
      if (log) log(`GUARDOU ${JSON.stringify(env)} blocos ${s}`);
      return null;
    }
    if (log) log(`${nome} | ${F.map((f) => `${f}=${ver(f)}(${m.c[f].o})`).join(' ')} | ${lista(blocos())}`);
    const c = compara(nome); if (c) return c;
  }
  return null;
}

export function gera(R, cen, n, sem = []) {
  const pick = (a) => a[Math.floor(R() * a.length)];
  const min = () => 2 + Math.floor(R() * 60) + Math.floor(R() * 10) / 10;
  const LID = { dur: () => 1800 + 60 * Math.floor(R() * 60), cal: () => 150 + Math.floor(R() * 500), fcm: () => 100 + Math.floor(R() * 60), nome: () => pick(['Peito', 'Costas', 'Pernas', 'Core', 'Braços']) };
  const VAL = { dur: () => String(20 + Math.floor(R() * 70)), cal: () => String(LID.cal()), fcm: () => String(LID.fcm()), nome: () => `Meu ${pick(['A', 'B', 'C', 'D'])}` };
  const pesos = [['escreve', 3], ['apaga', 1], ['mesmo', 1], ['bloco', 3], ['manual', 0.4], ['junta', 4], ['tira', 2.5], ['ler', 6], ['fim', 5], ['recarrega', 1], ['novo', 0.4], ['segue', 1], ['anula', 2], ['desfaz', 1.5], ['lenta', 1.5], ['entra', 1.5], ...(cen === 'planos' ? [['plano', 3]] : [])].filter(([t]) => !sem.includes(t));
  const tot = pesos.reduce((a, b) => a + b[1], 0);
  const out = cen === 'planos' ? [{ t: 'plano', q: 'A' }] : [];
  for (let i = 0; i < n; i++) {
    let x = R() * tot; const t = pesos.find(([, w]) => (x -= w) < 0)[0]; const f = pick(F);
    if (t === 'escreve') out.push({ t, f, v: VAL[f]() });
    else if (t === 'apaga') out.push({ t: 'escreve', f, v: '' });
    else if (t === 'mesmo') out.push({ t, f });
    else if (t === 'bloco') out.push({ t, i: Math.floor(R() * 4), v: min() });
    else if (t === 'junta' || t === 'lenta') { const c = {}; for (const g of F) if (R() < 0.5) c[g] = LID[g](); out.push({ t: 'junta', c, ex: sem.includes('ex') ? [] : Array.from({ length: Math.floor(R() * 3) }, min), ...(t === 'lenta' ? { lento: true } : {}) }); }
    else if (t === 'entra') out.push({ t });
    else if (t === 'tira') out.push({ t, i: Math.floor(R() * 4) });
    else if (t === 'ler') {
      const o = { t, ja: R() < 0.7 };
      if (R() < 0.35) o.menos = F.filter(() => R() < 0.4);
      if (!sem.includes('menosEx') && R() < 0.1) o.menosEx = 1 + Math.floor(R() * 3);
      if (!sem.includes('vazia') && R() < 0.06) o.vazia = true;
      if (!sem.includes('erro') && R() < 0.06) o.erro = true;
      out.push(o);
    }
    else if (t === 'plano') out.push({ t, q: pick(['A', 'B', null]) });
    else if (t === 'novo') out.push({ t, anula: R() < 0.5 });
    else out.push({ t });
  }
  out.push({ t: 'fim' }, { t: 'ler', ja: true }, { t: 'guarda' });
  return out;
}
