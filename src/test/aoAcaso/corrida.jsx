/* Registo de corrida ao acaso (revisão do print trocado, 3.ª ronda): sequências de toques geradas de uma semente fixa,
   comparadas, passo a passo, com um modelo escrito da regra e não do código. Partiu da sonda do revisor (rev20p).

   A regra, como está no modelo:
   - cada campo tem uma origem: vazio, alvo (do plano ou da prova), lido (de um print) ou escrito (por ele);
   - o que ele escreveu fica sempre; a leitura substitui os lidos, os alvos e os vazios;
   - tirar um print lido larga logo todos os lidos (voltam ao alvo ou a vazios), mesmo com outros prints a ficar, que
     passam a estar por ler;
   - trocar de treino do plano ou de prova muda os alvos e os vazios, nunca os lidos nem os escritos; os alvos da prova
     substituem todos os do treino (a duração fica vazia) e o treino deixa de estar ligado;
   - «Seguir sem os prints» larga os lidos, e o «Anular» devolve os prints e o que saiu e continua igual;
   - o «Anular» de um print tirado e o do «Seguir sem os prints» valem só enquanto nada mudou nos prints: juntar um
     print, começar uma leitura ou «Seguir sem os prints» tiram-nos (revisão de 7674f3f8); dois tirados seguidos dão
     um só aviso, que repõe os dois;
   - recarregar guarda tudo; o que se guarda é o que está no ecrã, e nunca um valor de um print que já saiu;
   - as parciais lidas são lidas como os outros campos: tirar o print de onde vieram, ou «Seguir sem os prints», tira-as;
   - o treino do plano que se conclui é o ligado (o do «Registar» no Início, ou o escolhido em «Usar o plano»); escolher uma
     prova desliga-o, também depois de recarregar; a hora gravada é a do ecrã. */
import React from 'react';
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react';
import { useAppStore } from '../../store';
import RunRegistration from '../../components/Run/RunRegistration';
import { ToastProvider } from '../../components/shared/ToastProvider';
import { setDesignV2 } from '../../utils/designV2';
import { todayISO } from '../../lib/utils';
import { draftMediaStore } from '../../utils/draftMediaPersistence';
import { formatDuration } from '../../utils/run';

export const media = new Map();
draftMediaStore.load = async (k) => media.get(k);
draftMediaStore.save = async (k, v) => { media.set(k, v); };
draftMediaStore.remove = async (k) => { media.delete(k); };
draftMediaStore.entriesFor = async (k) => [...media.entries()].filter(([x]) => x.startsWith(k + '::'));
draftMediaStore.removeAllFor = async (k) => { for (const x of [...media.keys()]) if (x.startsWith(k + '::')) media.delete(x); };
draftMediaStore.clearAll = async () => media.clear();

const T = (ms = 0) => act(() => new Promise((r) => setTimeout(r, ms)));
const HOJE = todayISO();
const IT = {
  A: { id: 'itA', plan_id: 'p1', planned_date: HOJE, kind: 'corrida', training_type: 'longo', status: 'pendente', title: 'Longo', target_distance_km: 15, target_duration: 5400, elevation_gain_m: 120 },
  B: { id: 'itB', plan_id: 'p1', planned_date: HOJE, kind: 'corrida', training_type: 'recuperacao', status: 'pendente', title: 'Leve', target_distance_km: 8 },
};
const PR = {
  A: { id: 'ra', name: 'Meia A', date: HOJE, distance_km: 21.1, elevation_gain_m: 200, start_time: '00:09:00', race_type: 'estrada', race_priority: 'a', target_time: '1:52:00', status: 'agendada' },
  B: { id: 'rb', name: 'Dez B', date: HOJE, distance_km: 10, race_type: 'estrada', race_priority: 'a', target_time: '0:50:00', status: 'agendada' },
};
const alvoPlano = (i) => ({ dist: String(i.target_distance_km), dur: i.target_duration ? formatDuration(i.target_duration) : '', dplus: i.elevation_gain_m ? String(i.elevation_gain_m) : '', tipo: i.training_type, hora: '' });
const alvoProva = (r) => ({ dist: String(r.distance_km), dur: '', dplus: r.elevation_gain_m ? String(r.elevation_gain_m) : '', hora: r.start_time ? r.start_time.slice(0, 5) : '', tipo: '' });
const SEM = { dist: '', dur: '', dplus: '', hora: '', tipo: 'continuo' };
export const IDS = { dist: ['rr-distancia'], dur: ['rr-duracao'], dplus: ['rr-desnivel-subida-m'], fc: ['rr-fc-media-bpm'], hora: ['rr-hora-da-corrida', 'rr-hora-da-prova'], tipo: ['rr-tipo-de-treino'], of: ['rr-tempo-oficial'], pos: ['rr-posicao'] };
const RK = { dist: 'distance_km', dur: 'duration_seconds', dplus: 'elevation_gain_m', fc: 'avg_heart_rate_bpm', of: 'official_time_seconds', pos: 'position', hora: 'start_time', tipo: 'training_type' };
const el = (f) => IDS[f].map((i) => document.getElementById(i)).find(Boolean) || null;
const nrm = (v) => String(v ?? '').replace(',', '.');
export const ver = (f) => { const e = el(f); return e ? nrm(e.value) : null; };
const fmtRead = (f, v) => (f === 'dur' || f === 'of' ? formatDuration(v) : String(v));
const btn = (re) => screen.queryAllByRole('button', { name: re, hidden: true }).find((b) => !b.disabled) || null;
/* Abre só o que o passo precisa, como ele faria (revisão de e3847db8): «Preencher à mão» se os campos não estão no ecrã,
   e a secção fechada onde está o campo a escrever. Antes abria tudo a cada passo, e o passo do print e as secções
   fechadas nunca se viam. */
const abre = (f = null) => {
  const b = btn(/^Preencher à mão$/); if (b) fireEvent.click(b);
  const d = f && el(f)?.closest('details:not([open])'); if (d) d.open = true;
};
const aVista = (f) => { const x = el(f); return !!x && !x.closest('details:not([open])'); };

/* op: { t: tipo, ... }. Devolve null se tudo certo, ou a primeira falha. O modelo (m) é escrito da regra. */
export async function corre(mocks, cenario, ops, { log = null } = {}) {
  cleanup(); media.clear(); localStorage.clear(); act(() => setDesignV2(true));
  mocks.updates.length = 0; mocks.invoke.mockReset(); mocks.lento = false; if (mocks.lentos) mocks.lentos.length = 0;
  // Prints escolhidos com a compressão pendente (revisão de b3283fdb): entram em «entra», ou antes de uma op que não os espera.
  const espera = [];
  // As secções que ele fechou à mão: o que lá está é escolha dele. Um alvo novo esquece-as (o D+ abre outra vez).
  /* Pelo data-testid, e não pelo elemento: trocar de treino para prova volta a montar a secção, e o estado dela (fechada
     por ele) fica. */
  let fechadasAMao = new Set();
  const chave = (d) => d.dataset.testid || d.className;
  let pend = null; let modoFalha = false; const envios = [];
  mocks.invoke.mockImplementation((fn, o) => {
    if (fn === 'analyze-diploma') return Promise.resolve({ data: { reading: mocks.diploma }, error: null });
    if (o.body.mode === 'preview') return new Promise((res) => { pend = res; });
    envios.push(o.body);
    if (modoFalha) return Promise.resolve({ data: null, error: 'x', status: 500 });
    return Promise.resolve({ data: { run: { id: 'r1', date: o.body.date, kind: o.body.kind, name: o.body.name, training_type: o.body.training_type, distance_km: 10, duration_seconds: 3000, details: {}, photo_paths: [] } }, error: null });
  });
  const prefill = {};
  if (cenario === 'inicio') prefill.planItemPrefill = IT.A;
  if (cenario === 'hub') prefill.runRacePrefill = { raceId: 'ra' };
  const concluidos = [];
  const completePlanItem = (id, o = {}) => { concluidos.push([id, o.source || null]); return Promise.resolve(true); };
  const base = { profile: { id: 'user-1' }, runs: [], shoes: [], raceEvents: [PR.A, PR.B], coachPlans: [{ id: 'p1', status: 'aceite', period_start: '2026-01-01', period_end: '2028-01-30' }], coachPlanItems: [IT.A, IT.B, { id: 'itP', plan_id: 'p1', planned_date: HOJE, kind: 'corrida', training_type: 'prova', status: 'pendente', title: 'Prova' }], runRacePrefill: null, planItemPrefill: null, navGuard: null, completePlanItem, reopenPlanItem: () => Promise.resolve(true) };
  const monta = () => { useAppStore.setState({ ...base, ...prefill }); return render(<ToastProvider><RunRegistration onClose={() => {}} /></ToastProvider>); };
  let r = monta(); await T(5);

  const prova0 = cenario === 'hub' ? 'A' : null;
  const alvos0 = () => (cenario === 'inicio' ? { ...alvoPlano(IT.A) } : cenario === 'hub' ? { ...alvoProva(PR.A) } : { ...SEM });
  const novo = () => {
    const a = alvos0(); const c = {};
    for (const f of Object.keys(IDS)) c[f] = a[f] ? { v: a[f], o: 'alvo', p: null } : { v: '', o: 'vazio', p: null };
    return { alvos: a, c, fotos: [], lidos: null, saiu: false, prova: prova0, kind: prova0 ? 'prova' : 'treino', plano: null, livre: false, leitura: null, tentou: false, lida: false, ligado: cenario === 'inicio' ? 'A' : null, parc: null };
  };
  let m = novo(); let sujo = false; let prints = 0; let anula = null; let desfaz = null;
  const larga = (keys) => { for (const f of keys) { if (m.c[f].o !== 'lido') continue; const a = m.alvos[f] || (f === 'tipo' ? 'continuo' : ''); m.c[f] = { v: a, o: a ? 'alvo' : 'vazio', p: null }; } };
  const troca = (n) => {
    // As secções fechadas à mão só se esquecem quando o alvo do D+ muda mesmo (revisão de 1a2d781f, 8e: falsos alarmes
    // nas sementes 900035, 900092 e 900107); é só aí que o registo as abre outra vez.
    const dplusAntes = m.c.dplus.o === 'alvo' ? m.c.dplus.v : null;
    const novos = { dist: '', dur: '', dplus: '', hora: '', tipo: '', ...n };
    for (const f of ['dist', 'dur', 'dplus', 'hora', 'tipo']) {
      const o = m.c[f].o; if (o !== 'alvo' && o !== 'vazio') continue;
      const a = novos[f] || (f === 'tipo' ? 'continuo' : ''); m.c[f] = { v: a, o: a ? 'alvo' : 'vazio', p: null };
    }
    m.alvos = novos;
    const dplusDepois = m.c.dplus.o === 'alvo' ? m.c.dplus.v : null;
    if (dplusDepois && dplusDepois !== dplusAntes) fechadasAMao = new Set();
  };
  const visiveis = () => Object.keys(IDS).filter((f) => { if (f === 'tipo') return m.kind === 'treino'; if (f === 'of' || f === 'pos') return m.kind === 'prova'; return true; });
  const nParc = () => { let n = 0; while (document.getElementById(`rr-parcial-km-${n}`)) n += 1; return n; };
  const compara = (op) => {
    // No passo do print, sem campos à vista: só se nada foi lido ou escrito (o que ele escreveu nunca se esconde).
    if (!el('dist')) {
      const esc = Object.keys(IDS).filter((f) => m.c[f].o === 'lido' || m.c[f].o === 'escrito');
      return esc.length ? `${op}: campos escondidos com ${esc.map((f) => `${f} ${m.c[f].o}`).join(', ')}` : null;
    }
    const np = nParc(); const esp = m.parc ? m.parc.n : 0;
    if (np !== esp) return `${op}: ${np} parciais no ecrã, pela regra ${esp}${m.parc ? ` (do print ${m.parc.p})` : ''}`;
    for (const f of visiveis()) {
      const s = ver(f);
      if (s === null) return `${op}: campo ${f} não está no ecrã`;
      if (s !== nrm(m.c[f].v)) return `${op}: ${f} no ecrã «${s}», pela regra «${nrm(m.c[f].v)}» (${m.c[f].o})`;
    }
    return null;
  };
  const fotosNoEcra = () => screen.queryAllByRole('button', { name: /^Remover print \d+$/ }).length;
  /* A imagem pendente entra (revisão de b3283fdb; bloqueava): fica no fim, os prints passam a estar por ler, e os
     «Anular» saem, também o que nasceu durante a compressão. */
  const entra = async (nome) => {
    const E = espera.shift(); mocks.lentos.shift()(); await T(5);
    m.fotos.push(E); m.lida = false; m.tentou = false; sujo = true; anula = null; desfaz = null;
    if (fotosNoEcra() !== m.fotos.length) return `${nome}: prints ${fotosNoEcra()} em vez de ${m.fotos.length} depois de entrar`;
    if (btn(/^Anular$/)) return `${nome}: o «Anular» ficou depois de o print entrar`;
    return null;
  };
  const COM_ESPERA = ['escreve', 'mesmo', 'tira', 'anula', 'desfaz', 'segue', 'junta', 'entra'];

  for (const op of ops) {
    const nome = JSON.stringify(op);
    if (op.t === 'entra') { if (espera.length) { const e = await entra(nome); if (e) return e; } continue; }
    if (!COM_ESPERA.includes(op.t)) while (espera.length) { const e = await entra(`${nome} (antes, a pendente)`); if (e) return e; }
    if (op.t === 'escreve' || op.t === 'mesmo') abre(op.f);
    else if (['plano', 'prova', 'treino', 'diploma'].includes(op.t)) abre();
    if (op.t === 'escreve' || op.t === 'mesmo') {
      const e = el(op.f); if (!e || !visiveis().includes(op.f)) continue;
      const alvo = op.t === 'mesmo' ? m.c[op.f].v : op.v;
      if (op.t === 'mesmo') {
        if (!alvo) continue;
        const outro = { tipo: 'fartlek', hora: '01:01', dur: '9:59', of: '9:59' }[op.f] || '7';
        fireEvent.change(e, { target: { value: outro } }); await T(0);
      }
      const e2 = el(op.f); if (nrm(e2.value) !== nrm(alvo)) fireEvent.change(e2, { target: { value: alvo } });
      await T(0);
      const igual = op.t === 'escreve' && nrm(m.c[op.f].v) === nrm(alvo); // o browser não dá evento: não mexeu
      if (!igual) m.c[op.f] = alvo === '' ? { v: '', o: 'vazio', p: null } : { v: alvo, o: 'escrito', p: null };
      sujo = true;
    }
    if (op.t === 'junta') {
      if (m.fotos.length + espera.length >= 4) continue;
      prints += 1; const pid = prints; const n = m.fotos.length;
      mocks.lento = !!op.lento;
      fireEvent.change(document.querySelector('input[type="file"]'), { target: { files: [new File([`p${pid}`], `p${pid}.jpg`, { type: 'image/jpeg' })] } });
      mocks.lento = false;
      // Com a compressão pendente, ainda não entrou, e nada muda (o «Anular» também fica).
      if (op.lento) { await T(5); if (fotosNoEcra() !== n) return `${nome}: entrou antes de comprimir`; espera.push({ pid, c: op.c }); continue; }
      await T(5); if (fotosNoEcra() !== n + 1) return `${nome}: print não entrou (${fotosNoEcra()})`;
      m.fotos.push({ pid, c: op.c }); m.lida = false; m.tentou = false; sujo = true;
      anula = null; desfaz = null; // juntar um print tira os dois «Anular»
    }
    if (op.t === 'tira') {
      if (!m.fotos.length) continue;
      const i = op.i % m.fotos.length; const f = m.fotos[i];
      const antesTira = JSON.parse(JSON.stringify(m));
      fireEvent.click(screen.getByRole('button', { name: `Remover print ${i + 1}` })); await T(5);
      m.fotos.splice(i, 1); m.lida = false; m.tentou = false; m.leitura = null; pend = null; sujo = true;
      // Regra (print trocado, 3.ª ronda, 3): tirar um print lido larga logo todos os lidos; os que ficam passam a estar por ler.
      const foi = [];
      if (m.lidos && m.lidos.includes(f.pid)) {
        const eram = Object.fromEntries(Object.keys(IDS).map((k) => [k, m.c[k].o]));
        larga(Object.keys(IDS)); m.lidos = null; m.saiu = false; m.parc = null;
        for (const k of Object.keys(IDS)) if (eram[k] === 'lido') foi.push([k, m.c[k].v]);
      }
      // Dois tirados seguidos: um só aviso, que repõe os dois (o de antes do primeiro).
      desfaz = desfaz ? { antes: desfaz.antes, foi: [...desfaz.foi, ...foi] } : { antes: antesTira, foi };
    }
    if (op.t === 'ler') {
      if (!m.fotos.length || m.leitura) continue;
      const b = btn(/Ler e preencher|Ler os prints|Reler|Ler outra vez|Ler de novo|Tentar outra vez/); if (!b) continue;
      fireEvent.click(b); await T(0); if (!pend) return `${nome}: não pediu a leitura`;
      m.leitura = { fotos: m.fotos.map((x) => ({ ...x })), op };
      anula = null; desfaz = null; // começar uma leitura tira os dois «Anular»
    }
    if (op.t === 'fim' || (op.t === 'ler' && op.ja)) {
      if (!m.leitura || !pend) continue;
      const L = m.leitura; const res = pend; pend = null; m.leitura = null;
      const so = {};
      let parc = null;
      if (!L.op.vazia) for (const ph of L.fotos) for (const [f, v] of Object.entries(ph.c)) {
        if ((L.op.menos || []).includes(f)) continue;
        if (f === 'parc') parc = { n: v, p: ph.pid }; else so[f] = { v, p: ph.pid };
      }
      if (L.op.erro) {
        await act(async () => { res({ data: null, error: 'x', status: 500 }); await new Promise((q) => setTimeout(q, 5)); });
        m.tentou = L.fotos.length === m.fotos.length; m.lida = false;
      } else {
        const preview = Object.fromEntries(Object.entries(so).map(([f, x]) => [RK[f], x.v]));
        if (parc) preview.splits = Array.from({ length: parc.n }, () => ({ distance_km: 1, minutes: '5:00' }));
        await act(async () => { res({ data: { preview }, error: null }); await new Promise((q) => setTimeout(q, 5)); });
        // Os valores da leitura entram: nenhum «Anular» fica à vista (revisão de b6fe3542).
        anula = null; desfaz = null;
        if (btn(/^Anular$/)) return 'ler: «Anular» à vista depois de a leitura entrar';
        const efetivos = Object.keys(so).filter((f) => !(f === 'tipo' && (m.kind !== 'treino' || m.plano || m.livre || cenario === 'inicio')));
        if (efetivos.length || parc) {
          if (parc) m.parc = parc;
          if (m.saiu) larga(Object.keys(IDS).filter((f) => !efetivos.includes(f)));
          for (const f of efetivos) if (m.c[f].o !== 'escrito') m.c[f] = { v: fmtRead(f, so[f].v), o: 'lido', p: so[f].p };
          m.lidos = L.fotos.map((x) => x.pid); m.saiu = false;
        }
        m.lida = L.fotos.length === m.fotos.length; m.tentou = m.lida; sujo = true;
      }
    }
    if (op.t === 'plano') {
      if (m.kind !== 'treino' || cenario === 'inicio' || cenario === 'hub') continue;
      if (m.plano || m.livre) {
        const b = btn(/^Mudar$/); if (!b) return `${nome}: sem Mudar`;
        fireEvent.click(b); await T(0); if (m.plano) troca(SEM); m.plano = null; m.livre = false; m.ligado = null;
        const c = compara('Mudar'); if (c) return c;
      }
      if (op.q === 'livre') { const b = btn(/^Treino livre$/); if (!b) continue; fireEvent.click(b); await T(0); m.livre = true; }
      else if (op.q) {
        const b = screen.queryAllByRole('button', { name: /^Usar o plano: / })[op.q === 'A' ? 0 : 1]; if (!b) return `${nome}: sem botão do plano`;
        fireEvent.click(b); await T(0); troca(alvoPlano(IT[op.q])); m.plano = op.q; m.ligado = op.q; sujo = true;
      }
    }
    if (op.t === 'prova') {
      if (cenario === 'hub') continue;
      if (m.prova) {
        const b = btn(/^Trocar de prova$/); if (!b) return `${nome}: sem «Trocar de prova» com a prova ${m.prova} escolhida`;
        fireEvent.click(b); await T(0); troca({}); m.prova = null; const c = compara('Trocar'); if (c) return c;
      }
      /* Regra fechada: uma corrida registada como prova só conclui um dia de prova do plano. O botão «Prova» não desliga o
         treino (revisão de 8fd41e9c, 1): só gravar como prova; ao voltar a «Treino», conclui-se o treino ligado. */
      if (m.kind !== 'prova') { const b = btn(/^Prova$/); if (!b) return 'sem chip Prova'; fireEvent.click(b); await T(0); m.kind = 'prova'; }
      if (op.q) {
        const s = document.getElementById('rr-qual-prova'); if (!s) return `${nome}: sem Qual prova`;
        // Regra (3.ª ronda, 5): os alvos da prova substituem todos os do treino; o treino do plano deixa de estar ligado.
        fireEvent.change(s, { target: { value: PR[op.q].id } }); await T(0); troca(alvoProva(PR[op.q])); m.prova = op.q; m.plano = null; m.ligado = null;
      }
      sujo = true;
    }
    if (op.t === 'treino') {
      if (cenario !== 'livre' || m.kind === 'treino') continue;
      if (m.prova) { fireEvent.click(btn(/^Trocar de prova$/)); await T(0); troca({}); m.prova = null; }
      const b = btn(/^Treino$/); if (!b) return 'sem chip Treino';
      fireEvent.click(b); await T(0); m.kind = 'treino'; troca(m.plano ? alvoPlano(IT[m.plano]) : SEM);
    }
    if (op.t === 'recarrega') {
      if (!sujo) continue;
      await T(620); window.dispatchEvent(new Event('pagehide')); r.unmount(); m.leitura = null; pend = null; anula = null; desfaz = null;
      r = monta(); await T(10);
      if (fotosNoEcra() !== m.fotos.length) return `${nome}: prints ${fotosNoEcra()} em vez de ${m.fotos.length}`;
      m.tentou = false;
    }
    if (op.t === 'novo') {
      const b = btn(/^Começar de novo$/); if (!b) continue;
      await T(620); const antes = JSON.parse(JSON.stringify(m)); fireEvent.click(b); await T(15); m = novo(); pend = null; anula = null; desfaz = null;
      const c = compara('Começar de novo'); if (c) return c;
      if (fotosNoEcra()) return 'Começar de novo: ficaram prints';
      if (op.anula) {
        const a = btn(/^Anular$/); if (!a) return 'sem Anular';
        fireEvent.click(a); await T(20); m = antes; m.leitura = null; m.tentou = false; sujo = true;
        if (fotosNoEcra() !== m.fotos.length) return `Anular: prints ${fotosNoEcra()} em vez de ${m.fotos.length}`;
      }
    }
    if (op.t === 'segue') {
      if (m.leitura || !m.fotos.length) continue;
      const g = btn(/^Guardar (corrida|resultado)$/); if (!g) continue;
      modoFalha = true; fireEvent.click(g); await T(30); modoFalha = false;
      const s = btn(/Seguir sem os prints/); if (!s) continue;
      const antes = JSON.parse(JSON.stringify(m));
      fireEvent.click(s); await T(10);
      desfaz = null; // «Seguir sem os prints» tira o «Anular» do print tirado
      const eram = Object.fromEntries(Object.keys(IDS).map((f) => [f, m.c[f].o]));
      larga(Object.keys(IDS));
      const foi = Object.keys(IDS).filter((f) => eram[f] === 'lido').map((f) => [f, m.c[f].v]);
      m.fotos = []; m.lidos = null; m.saiu = false; m.lida = false; m.parc = null; sujo = true;
      anula = { antes, foi };
    }
    if (op.t === 'anula') {
      if (!anula) continue;
      const a = btn(/^Anular$/); if (!a) { anula = null; continue; }
      fireEvent.click(a); await T(10); const A = anula; anula = null;
      // Nada mudou nos prints desde então: volta exatamente o que havia; o que ele escreveu entretanto fica.
      for (const [f, v] of A.foi) if (nrm(m.c[f].v) === nrm(v) && m.c[f].o !== 'escrito') m.c[f] = { ...A.antes.c[f] };
      m.fotos = A.antes.fotos; m.lidos = A.antes.lidos; m.lida = A.antes.lida; m.tentou = A.antes.tentou; m.saiu = A.antes.saiu; m.leitura = null; m.parc = A.antes.parc;
      if (fotosNoEcra() !== m.fotos.length) return `Anular: prints ${fotosNoEcra()} em vez de ${m.fotos.length}`;
    }
    if (op.t === 'desfaz') {
      // O «Anular» do print tirado (revisão de 7674f3f8, 6).
      if (!desfaz) continue;
      const a = btn(/^Anular$/); if (!a) return `${nome}: sem o «Anular» do print tirado`;
      fireEvent.click(a); await T(10); const D = desfaz; desfaz = null;
      for (const [f, v] of D.foi) if (nrm(m.c[f].v) === nrm(v) && m.c[f].o !== 'escrito') m.c[f] = { ...D.antes.c[f] };
      m.fotos = D.antes.fotos; m.lidos = D.antes.lidos; m.lida = D.antes.lida; m.tentou = D.antes.tentou; m.saiu = D.antes.saiu; m.leitura = null; pend = null; m.parc = D.antes.parc;
      if (fotosNoEcra() !== m.fotos.length) return `Anular do print: prints ${fotosNoEcra()} em vez de ${m.fotos.length}`;
      const c = compara('Anular do print'); if (c) return c;
    }
    /* Abrir e fechar uma secção à mão (revisão de fbad03ca, c): um alvo que chega depois abre-a outra vez, e o que vai
       no pedido tem de estar à vista. */
    if (op.t === 'secao') {
      const ds = op.id ? [document.querySelector(`[data-testid="${op.id}"]`)].filter(Boolean) : [...document.querySelectorAll('details.v2-runreg-more')]; if (!ds.length) continue;
      const d = ds[(op.i || 0) % ds.length]; d.open = !d.open; fireEvent(d, new Event('toggle')); await T(5);
      if (d.open) fechadasAMao.delete(chave(d)); else fechadasAMao.add(chave(d));
      continue;
    }
    if (op.t === 'diploma') {
      if (!m.prova) continue;
      mocks.diploma = { chip_time_seconds: op.of, position: op.pos };
      const inp = document.querySelector('input[type=file][accept*="pdf"]'); if (!inp) continue;
      fireEvent.change(inp, { target: { files: [new File(['d'], 'd.jpg', { type: 'image/jpeg' })] } }); await T(160);
      m.c.of = { v: formatDuration(op.of), o: 'escrito', p: null };
      if (op.pos) m.c.pos = { v: String(op.pos), o: 'escrito', p: null };
      sujo = true;
    }
    if (op.t === 'guarda') {
      if (m.leitura) continue;
      const c0 = compara('antes de guardar'); if (c0) return c0;
      const ecra = Object.fromEntries(visiveis().map((f) => [f, ver(f)]));
      // Nunca se envia o que não se vê (revisão de e3847db8): sem campos à vista, o «Guardar» não envia.
      if (!el('dist')) {
        /* No passo do print, também com alvos do plano ou da prova (revisão de fbad03ca, c): o «Guardar» está inativo e
           diz porquê, fora da prova sem prints e dos prints por ler. */
        const inativo = screen.queryAllByRole('button', { name: /^Guardar (corrida|resultado)$/ }).find((b) => b.disabled || b.getAttribute('aria-disabled') === 'true');
        const temAlvos = Object.keys(IDS).some((f) => m.c[f].o === 'alvo');
        if (temAlvos && m.fotos.length && (m.lida || m.tentou) && !inativo) return `guarda: no passo do print, com alvos, o «Guardar» não está inativo`;
        const g0 = btn(/^Guardar (corrida|resultado)$/);
        if (g0 && !g0.disabled && !(m.fotos.length && !m.lida && !m.tentou)) {
          const n0 = envios.length; fireEvent.click(g0); await T(60);
          if (envios.length > n0) return `guarda: enviou sem campos à vista ${JSON.stringify(envios[n0].typed || {})}`;
        }
        continue;
      }
      if (m.kind === 'prova' && !ecra.of) continue;
      if (!ecra.dist || (m.kind === 'treino' && !ecra.dur)) continue;
      /* Um campo com problema (o ritmo de um print a 2:39 /km, mais rápido do que a app aceita): nada se envia, e a frase
         desse campo está no ecrã (revisão da semente 976). O tempo mínimo sorteado fica como está, para o travão se ver. */
      const comProblema = [...document.querySelectorAll('input[data-problem]')].filter((x) => x.getAttribute('data-problem'));
      if (comProblema.length) {
        const g1 = btn(/^(Guardar (corrida|resultado)|Tentar de novo)$/);
        const n1 = envios.length; if (g1 && !g1.disabled) { fireEvent.click(g1); await T(60); }
        if (envios.length > n1) return `guarda: enviou com um campo com problema (${comProblema[0].id}: ${comProblema[0].getAttribute('data-problem')})`;
        const texto = document.body.textContent;
        const semFrase = comProblema.find((x) => !texto.includes(x.getAttribute('data-problem')));
        if (semFrase) return `guarda: ${semFrase.id} com problema, sem a frase no ecrã («${semFrase.getAttribute('data-problem')}»)`;
        continue;
      }
      const g = btn(/^(Guardar (corrida|resultado)|Tentar de novo)$/);
      if (!g) { if (m.fotos.length && !m.lida && !m.tentou) return null; return `guarda: sem botão (${[...document.querySelectorAll('button')].map((b) => b.textContent).filter((x) => /Guardar|Tentar/.test(x))}) lida ${m.lida}`; }
      /* À vista quando ele carrega. Um lido na secção fechada que o conta («1 dado lido do relógio») conta como visto:
         o desenho fecha-a por omissão e o resumo diz-o (P2a). Um alvo ali não (revisão de e3847db8, 3). */
      // «N preenchidos» também anuncia o valor (revisão de fbad03ca, c: a semente 700000, «livre», falhava sempre).
      const contado = (f) => m.c[f].o === 'lido' && /lidos? do relógio|preenchidos?\b/.test(el(f)?.closest('details')?.querySelector('summary')?.textContent || '');
      const aMao = (f) => { const d = el(f)?.closest('details:not([open])'); return !!d && fechadasAMao.has(chave(d)); };
      const vistos = Object.fromEntries(Object.keys(IDS).map((f) => [f, aVista(f) || contado(f) || aMao(f)]));
      const n = envios.length; mocks.updates.length = 0; concluidos.length = 0; fireEvent.click(g); await T(60);
      const segue = btn(/Prosseguir sem estas métricas/); if (segue) { fireEvent.click(segue); await T(60); }
      const e = envios[n]; if (!e) return `guarda: não enviou (${[...document.querySelectorAll('[role=alert]')].map((x) => x.textContent.slice(0, 90))})`;
      // A guardar, nenhum «Anular» à vista (revisão de b6fe3542).
      if (btn(/^Anular$/)) return 'guarda: «Anular» à vista a guardar';
      anula = null; desfaz = null;
      const typed = e.typed || (e.mode === 'manual' ? e : {});
      const seg = (s) => s.split(':').map(Number).reduce((a, b) => a * 60 + b, 0) || null;
      const esp = { dist: Number(ecra.dist) || null, dur: ecra.dur ? seg(ecra.dur) : null, dplus: Number(ecra.dplus) || null, fc: Number(ecra.fc) || null, of: ecra.of ? seg(ecra.of) : null, pos: Number(ecra.pos) || null };
      for (const f of Object.keys(esp)) {
        if (!visiveis().includes(f)) continue;
        const env = typed[RK[f]] ?? null;
        if (env !== esp[f]) return `guarda: ${f} no ecrã ${esp[f]} (${m.c[f].o}), no pedido ${env} [${e.mode || (e.reviewed ? 'prints revistos' : 'prints por ler')}]`;
        const p = m.c[f].p;
        if (p && !m.fotos.some((x) => x.pid === p)) return `guarda: ${f} ${env} veio de um print que já saiu [${e.mode || (e.reviewed ? 'prints revistos' : 'prints por ler')}]`;
      }
      if (m.kind === 'treino' && e.training_type !== ecra.tipo) return `guarda: tipo ${e.training_type} em vez de ${ecra.tipo}`;
      // Tudo o que vai no pedido está à vista: no ecrã e fora de uma secção fechada (o tipo de omissão não conta).
      for (const [f, k] of Object.entries(RK)) {
        const v = typed[k] ?? e[k] ?? null;
        if (v === null || v === '' || f === 'hora' || (f === 'tipo' && v === 'continuo')) continue;
        if (!vistos[f]) return `guarda: ${f} ${v} foi no pedido sem estar à vista`;
      }
      const hr = mocks.updates.filter(([t, p]) => t === 'runs' && 'start_time' in p).at(-1);
      if ((hr ? String(hr[1].start_time || '').slice(0, 5) : '') !== (ecra.hora || '')) return `guarda: hora ${hr && hr[1].start_time} em vez de ${ecra.hora}`;
      // A conclusão do treino chega depois de gravada: espera por ela (até 600 ms).
      for (let k = 0; k < 12 && !concluidos.length; k++) await T(50);
      // O treino do plano que se conclui: o ligado, com source 'plano'; com uma prova, nenhum treino do plano.
      const doPlano = concluidos.filter(([, src]) => src === 'plano').map(([id]) => id);
      const ligado = m.kind === 'prova' ? null : m.ligado;
      if (ligado && !doPlano.includes(IT[ligado].id)) return `guarda: o treino ${IT[m.ligado].id} não ficou concluído (${JSON.stringify(concluidos)})`;
      if (concluidos.some(([id]) => id !== 'itP' && id !== (ligado && IT[ligado].id) && (ligado || m.kind === 'prova'))) return `guarda: concluiu ${JSON.stringify(concluidos)} em vez de ${ligado ? IT[ligado].id : 'nenhum treino'}`;
      if (log) log(`GUARDOU ${JSON.stringify(Object.fromEntries(Object.entries(typed).filter(([k, v]) => v !== null && Object.values(RK).includes(k))))} hora ${hr && hr[1].start_time}`);
      return null;
    }
    if (log) log(`${nome} | ${Object.keys(IDS).map((f) => `${f}=${ver(f)}(${m.c[f].o})`).join(' ')}`);
    const c = compara(nome); if (c) return c;
  }
  return null;
}

export function rnd(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const VAL = {
  dist: (R) => String(Math.round((9 + R() * 15) * 10) / 10), dur: (R) => formatDuration(3700 + Math.floor(R() * 2500)), dplus: (R) => String(10 + Math.floor(R() * 400)), fc: (R) => String(110 + Math.floor(R() * 60)),
  hora: (R) => `00:${10 + Math.floor(R() * 49)}`, tipo: (R) => ['tempo', 'subidas', 'longo', 'continuo', 'trail'][Math.floor(R() * 5)], of: (R) => formatDuration(3700 + Math.floor(R() * 2500)), pos: (R) => String(1 + Math.floor(R() * 900)),
};
const LID = { parc: (R) => 2 + Math.floor(R() * 3), dist: (R) => Math.round((9 + R() * 15) * 10) / 10, dur: (R) => 3700 + Math.floor(R() * 2500), dplus: (R) => 10 + Math.floor(R() * 400), fc: (R) => 110 + Math.floor(R() * 60), hora: VAL.hora, tipo: VAL.tipo, of: (R) => 3700 + Math.floor(R() * 2500), pos: (R) => 1 + Math.floor(R() * 900) };
export function gera(R, cenario, n, { sem = [] } = {}) {
  const F = ['dist', 'dur', 'dplus', 'fc', 'hora', 'tipo', ...(cenario === 'hub' || cenario === 'provas' ? ['of', 'pos'] : [])];
  const pick = (a) => a[Math.floor(R() * a.length)];
  const cont = () => { const c = {}; for (const f of F) if (R() < 0.55) c[f] = LID[f](R); if (R() < 0.3) c.parc = LID.parc(R); return c; };
  const pesos = [['escreve', 4], ['apaga', 1], ['mesmo', 1.5], ['junta', 4], ['tira', 3], ['ler', 6], ['fim', 5], ['recarrega', 1], ['novo', 0.4], ['segue', 0.8], ['anula', 1], ['desfaz', 1.5], ['lenta', 1.5], ['entra', 1.5], ['secao', 1.5],
    ...(cenario === 'planos' ? [['plano', 3]] : cenario === 'provas' ? [['prova', 3]] : cenario === 'livre' ? [['plano', 1.5], ['prova', 1.5], ['treino', 1]] : cenario === 'inicio' ? [['prova', 1]] : []),
    ...(cenario === 'hub' ? [['diploma', 1.5]] : [])].filter(([t]) => !sem.includes(t));
  const tot = pesos.reduce((a, b) => a + b[1], 0); const out = [];
  if (cenario === 'provas') out.push({ t: 'prova', q: 'A' });
  if (cenario === 'planos') out.push({ t: 'plano', q: 'A' });
  for (let i = 0; i < n; i++) {
    let x = R() * tot; const t = pesos.find(([, w]) => (x -= w) < 0)[0]; const f = pick(F);
    if (t === 'escreve') out.push({ t, f, v: VAL[f](R) });
    else if (t === 'apaga') { if (f !== 'tipo') out.push({ t: 'escreve', f, v: '' }); }
    else if (t === 'mesmo') out.push({ t, f });
    else if (t === 'junta') out.push({ t, c: cont() });
    else if (t === 'lenta') out.push({ t: 'junta', c: cont(), lento: true });
    else if (t === 'entra') out.push({ t });
    else if (t === 'secao') out.push({ t, i: Math.floor(R() * 4) });
    else if (t === 'tira') out.push({ t, i: Math.floor(R() * 4) });
    else if (t === 'ler') { const o = { t, ja: R() < 0.7 }; if (R() < 0.35) o.menos = F.filter(() => R() < 0.4); if (!sem.includes('vazia') && R() < 0.06) o.vazia = true; if (!sem.includes('erro') && R() < 0.06) o.erro = true; out.push(o); }
    else if (t === 'plano') out.push({ t, q: pick(['A', 'B', 'livre', null]) });
    else if (t === 'prova') out.push({ t, q: pick(['A', 'B', null]) });
    else if (t === 'novo') out.push({ t, anula: R() < 0.5 });
    else if (t === 'diploma') out.push({ t, of: LID.of(R), pos: R() < 0.6 ? LID.pos(R) : null });
    else out.push({ t });
  }
  out.push({ t: 'fim' }, { t: 'ler', ja: true }, { t: 'guarda' });
  return out;
}
export const tipoDe = (s) => s && s.replace(/^\{.*?\}: /, '').replace(/«[^»]*»/g, '«»').replace(/\d+([.:]\d+)*/g, 'N').slice(0, 70);
export async function encolhe(corre1, ops, falha) {
  let cur = ops; let mudou = true; let ult = falha; const alvo = tipoDe(falha);
  while (mudou) {
    mudou = false;
    for (let i = cur.length - 1; i >= 0; i--) {
      const t = cur.filter((_, j) => j !== i); const f = await corre1(t).catch(() => null);
      if (f && tipoDe(f) === alvo) { cur = t; ult = f; mudou = true; }
    }
  }
  for (let i = 0; i < cur.length; i++) {
    for (const campo of ['c', 'ex']) {
      if (!cur[i][campo]) continue;
      const chaves = Array.isArray(cur[i][campo]) ? cur[i][campo].map((_, k) => k).reverse() : Object.keys(cur[i][campo]);
      for (const k of chaves) {
        const c = Array.isArray(cur[i][campo]) ? cur[i][campo].filter((_, j) => j !== k) : { ...cur[i][campo] };
        if (!Array.isArray(c)) delete c[k];
        const t = cur.map((o, j) => (j === i ? { ...o, [campo]: c } : o)); const f = await corre1(t).catch(() => null);
        if (f && tipoDe(f) === alvo) { cur = t; ult = f; }
      }
    }
  }
  return { ops: cur, falha: ult };
}
