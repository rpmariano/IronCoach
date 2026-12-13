import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Link2, FlaskConical, AlertTriangle, Bell } from 'lucide-react';
import PremiumModal from '../../shared/PremiumModal';
import {
  listRounds, listTeams, listSyncState, listRoundPublication, listAliases, linkAlias,
  listSyncAlerts, markRoundPublished, updateEditionLinks, setEditionSyncMode, setEditionNotifications,
  runCupSync, runCupEnsaio, ensaioLinks, editionTodayISO,
} from '../../../utils/cupAdmin';
import { CUP_ADAPTER_URLS, cupResultsUrlError } from '@formulas/cupResults.ts';
import '../../../styles/v2-folhas.css';
import '../../../styles/v2-admin.css';
import { reportServerError } from '../../../utils/serverError';

/* O sub-separador "Classificação" da edição (specs/trofeu.md §6.4 e §7,
   Fase 4). 2026-09-27.

   1. O link da classificação geral (cup_editions.standings_url) — só no
      formato do adaptador (CUP_ADAPTER_URLS; o job re-valida).
   2. A leitura automática: Desligada / Observar / Publicar. Escolher não
      grava — "Guardar" grava; Publicar pede confirmação (é o que mostra a
      cada inscrito a linha dele). Sem a M2, fica desligada com o porquê.
   3. "Ler agora" (com Observar/Publicar) e o resumo da volta.
   4. O estado de cada jornada (cup_sync_state + cup_round_publication):
      pronta, estável, lida, ou o código da falha em português; e
      "Classificação publicada" à mão nas que já passaram sem ela.
   5. Os clubes vistos na geral, por ligar — "Ligar".
   6. Os dorsais repetidos entre inscrições (não ligados), em número.
   7. Os alertas recentes do job.
   8. O ensaio sem gravar (ex.: a 33.ª inteira): só números. Só o admin o
      corre (a função exige o JWT dele; o cron nunca), e corre sem a M2 —
      não grava nada que um atleta leia (1 registo agregado em app_logs).
   9. Fase 5 (§8): os avisos aos inscritos (notifications_enabled). Ligar
      pede confirmação (começa a mandar notificações e muda a véspera das
      jornadas a quem os escolheu); desligar grava logo.

   PRIVACIDADE. Nada aqui mostra atletas: o estado do job e os alertas só têm
   códigos e contagens (o job nunca guarda nomes, dorsais ou clubes de
   ninguém), os clubes por ligar são nomes de organizações (a coluna Equipa
   da geral), e o ensaio devolve só agregados. Numa edição encerrada, tudo
   fica só de consulta. */

const inputCls = 'v2-adm-input';
const cardCls = 'v2-adm-sec';
const titleCls = 'v2-sec-h';
const noteCls = 'v2-adm-small';
// Sem valor para mostrar: texto, nunca um travessão (regra do v2).
const SEM = 'sem valor';
const SPIN = <span className="v2-adm-spin is-current" aria-hidden="true" />;

const SYNC_MODE_OPTIONS = [
  { value: 'desligado', label: 'Desligada', hint: 'O job não lê nada desta edição.' },
  { value: 'observar', label: 'Observar', hint: 'Lê e valida; guarda só o estado e os alertas, nada que os atletas vejam.' },
  { value: 'publicar', label: 'Publicar', hint: 'Guarda a linha de cada inscrito com dorsal e mostra-lha ("És tu?").' },
];

/** Os códigos do job, em português (C.2, B.3 do desenho da Fase 4). */
export const SYNC_CODE_LABEL = {
  ok: 'ok',
  invariante: 'invariante',
  rede: 'sem resposta do site',
  regressao: 'regressão (em espera)',
  robots: 'robots.txt',
  sem_url: 'sem link de resultados',
  orcamento: 'tempo da volta esgotado',
  adaptador: 'adaptador desconhecido',
  bib_scope: 'dorsal por jornada (só observa)',
  pagina_erro: 'página de erro',
  titulo: 'título',
  data_da_pagina: 'data da página',
  epoca_da_pagina: 'época da página',
  sem_tabelas: 'sem tabelas',
  colunas: 'colunas',
  genero: 'género',
  posicoes: 'posições',
  posicoes_com_saltos: 'lugares em falta nas posições',
  sem_lugar: 'atletas sem lugar no fim da tabela',
  marca: 'marcas ilegíveis',
  marca_parcial: 'algumas marcas ilegíveis',
  dorsal: 'dorsais ilegíveis',
  dorsal_parcial: 'alguns dorsais ilegíveis',
  escalao_desconhecido: 'escalão desconhecido',
  linhas_implausiveis: 'linhas implausíveis',
  total_soma: 'total ≠ soma',
  ranking: 'ranking',
  ano: 'ano de nascimento',
  pontos_fora_da_tabela: 'pontos fora da tabela',
  distancia: 'distância',
  dorsal_repetido_pagina: 'dorsal repetido na página',
  escalao_em_duas_tabelas: 'escalão em duas tabelas',
  nome_da_prova: 'nome da prova',
  legenda_em_falta: 'legenda em falta',
  legenda_sem_jornada: 'legenda sem jornada',
  pontos_soma_escalao: 'soma dos pontos do escalão',
  colunas_p_vs_jornadas: 'colunas P ≠ jornadas',
  url: 'link inválido',
  http: 'erro HTTP',
  tipo: 'não é HTML',
  tamanho: 'página grande demais',
  m2_por_aplicar: 'M2 por aplicar',
  a_correr: 'já há uma volta a correr',
};
const codeLabel = (c) => SYNC_CODE_LABEL[c] || String(c);

const pad = (n) => String(n).padStart(2, '0');
/** "06/12 18:37" (ou "06/12" sem hora) na hora de Lisboa. */
export function diaHora(iso, { hora = true } = {}) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  try {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Lisbon', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(d).map((p) => [p.type, p.value]));
    return hora ? `${parts.day}/${parts.month} ${parts.hour}:${parts.minute}` : `${parts.day}/${parts.month}`;
  } catch {
    return hora ? `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}` : `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
  }
}
const diaDe = (date) => (typeof date === 'string' && date.length >= 10 ? `${date.slice(8, 10)}/${date.slice(5, 7)}` : null);

/** A frase do estado de uma jornada: "J1 Padroeira · 06/12 · pronta 06/12
 *  18:37 · estável 08/12 · lida 08/12 18:37 ✓", ou com a falha. Pura. */
export function roundStateLine(round, state, publication) {
  const parts = [`J${round.round_no ?? '?'} ${round.name || ''}`.trim()];
  const dia = diaDe(round.date);
  if (dia) parts.push(dia);
  const pronta = publication?.results_ready_at || state?.ready_at || null;
  if (pronta) parts.push(`pronta ${diaHora(pronta)}${publication?.source === 'manual' ? ' (à mão)' : ''}`);
  const estavel = publication?.stable_at || state?.stable_at || null;
  if (estavel) parts.push(`estável ${diaHora(estavel, { hora: false })}`);
  if (state?.last_checked_at) parts.push(`lida ${diaHora(state.last_checked_at)}`);
  let fim = '';
  if (state?.last_status === 'ok') fim = ' ✓';
  else if (state?.last_status) {
    const codes = (state.last_codes || []).map(codeLabel);
    fim = ` · ${codeLabel(state.last_status)}${codes.length ? `: ${codes.join(', ')}` : ''}`;
  } else if (!state) fim = ' · ainda não lida';
  return `${parts.join(' · ')}${fim}`;
}

const numero = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);

/** Os dorsais repetidos entre inscrições (a linha 'edicao' do job). */
function dorsaisRepetidos(stateRows) {
  const ed = (stateRows || []).find((r) => r.target === 'edicao');
  const s = ed?.summary || null;
  return numero(s?.dorsais_repetidos_inscricoes ?? s?.dorsais_repetidos ?? null);
}

/* O resumo de uma volta ("Ler agora"): o que a função devolver, só números
   e códigos (o job nunca devolve conteúdo das páginas). */
function ResumoVolta({ data }) {
  if (!data) return null;
  if (data.skipped) {
    return <p className={noteCls} role="status" data-testid="cup-sync-resumo">Nada lido: {codeLabel(data.skipped)}.</p>;
  }
  const jornadas = Array.isArray(data.jornadas) ? data.jornadas : [];
  return (
    <div className="v2-adm-stack is-tight" role="status" data-testid="cup-sync-resumo">
      {jornadas.map((j, i) => (
        <p key={j.round_id || j.url || i} className={noteCls}>
          {[j.jornada || (j.round_no != null ? `J${j.round_no}` : null) || `Página ${i + 1}`,
            j.estado ? codeLabel(j.estado) : null,
            (j.falhas || []).length ? `falhas: ${(j.falhas || []).map(codeLabel).join(', ')}` : null,
            j.linhas != null ? `${j.linhas} linhas` : null,
            j.escritas != null ? `${j.escritas} escritas` : null].filter(Boolean).join(' · ')}
        </p>
      ))}
      {data.geral && (
        <p className={noteCls}>
          {['Geral', data.geral.estado ? codeLabel(data.geral.estado) : null,
            (data.geral.falhas || []).length ? `falhas: ${data.geral.falhas.map(codeLabel).join(', ')}` : null,
            data.geral.linhas != null ? `${data.geral.linhas} linhas` : null].filter(Boolean).join(' · ')}
        </p>
      )}
      {!jornadas.length && !data.geral && <p className={noteCls}>Volta feita{data.estado ? `: ${codeLabel(data.estado)}` : ''}.</p>}
    </div>
  );
}

/* O relatório do ensaio (C.6): por página, a geral e o cruzamento por k —
   só números. */
function RelatorioEnsaio({ data }) {
  if (!data) return null;
  const jornadas = Array.isArray(data.jornadas) ? data.jornadas : [];
  const cruz = Array.isArray(data.cruzamento) ? data.cruzamento : [];
  const pct = (a, b) => (numero(b) ? `${Math.round((numero(a) / numero(b)) * 100)}%` : SEM);
  const sim = (v) => (v === true ? 'sim' : v === false ? 'não' : SEM);
  const n = 'v2-num';
  return (
    <div className="v2-adm-scroll" data-testid="cup-ensaio-relatorio">
      {/* Só o aviso de que chegou é anunciado; as tabelas lêem-se ao navegar. */}
      <p role="status" className="sr-only">Relatório do ensaio pronto.</p>
      <table className="v2-adm-table">
        <caption>Por página</caption>
        <thead><tr><th>Prova</th><th>Estado</th><th>Data</th><th>k</th><th>Tabelas</th><th>Linhas</th><th>Falhas</th></tr></thead>
        <tbody>
          {jornadas.map((j, i) => (
            <tr key={j.url || i}>
              <td>{String(j.url || '').replace(/^https?:\/\/(www\.)?/, '') || `Página ${i + 1}`}</td>
              <td>{j.estado ? codeLabel(j.estado) : SEM}</td>
              <td className={n}>{diaDe(j.data) || SEM}</td>
              <td className={n}>{j.k ?? SEM}</td>
              <td className={n}>{Array.isArray(j.tabelas) ? j.tabelas.length : (j.tabelas ?? SEM)}</td>
              <td className={n}>{j.linhas ?? SEM}</td>
              <td>{[...(j.falhas || []), ...(j.avisos || [])].map(codeLabel).join(', ') || SEM}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {data.geral && (
        <table className="v2-adm-table">
          <caption>Geral</caption>
          <tbody>
            <tr><th scope="row">Estado</th><td>{data.geral.estado ? codeLabel(data.geral.estado) : SEM}{(data.geral.falhas || []).length ? ` (${data.geral.falhas.map(codeLabel).join(', ')})` : ''}</td></tr>
            <tr><th scope="row">Tabelas · linhas</th><td className={n}>{data.geral.tabelas ?? SEM} · {data.geral.linhas ?? SEM}</td></tr>
            <tr><th scope="row">Colunas P</th><td className={n}>{data.geral.colunas_p ?? SEM}</td></tr>
            <tr><th scope="row">Total = soma</th><td className={n}>{data.geral.total_igual_soma ?? SEM} de {data.geral.linhas ?? SEM}</td></tr>
            <tr><th scope="row">Ranking certo</th><td className={n}>{data.geral.ranking_ok ?? SEM} de {data.geral.tabelas ?? SEM} tabelas</td></tr>
            <tr><th scope="row">Equipas por ligar</th><td className={n}>{data.geral.equipas_por_ligar ?? SEM}</td></tr>
          </tbody>
        </table>
      )}
      {cruz.length > 0 && (
        <table className="v2-adm-table">
          <caption>Cruzamento (pontos da geral × página da prova)</caption>
          <thead><tr><th>k</th><th>Escalões que batem (só com pontos / todos)</th><th>Base</th><th>Os de fora ocupam lugar</th><th>Chave da geral</th><th>Coletiva (elegíveis)</th></tr></thead>
          <tbody>
            {cruz.map((c, i) => (
              <tr key={c.k ?? i}>
                <td className={n}>{c.k ?? SEM}</td>
                <td className={n}>{c.escaloes_que_batem_so_com_pontos ?? SEM} / {c.escaloes_que_batem_todos ?? SEM}{c.escaloes != null ? ` de ${c.escaloes}` : ''}</td>
                <td>{c.base_provavel || SEM}</td>
                <td>{sim(c.fora_ocupam_lugar)}</td>
                <td data-testid="cup-ensaio-chave-geral">
                  {pct(c.chave_da_geral?.com_par_unico_na_pagina, c.chave_da_geral?.linhas_com_pontos)}
                  {c.chave_da_geral?.ligam_exata != null && (
                    <>
                      {' · '}ligam pela exata {c.chave_da_geral.ligam_exata}, pela alternativa {c.chave_da_geral.ligam_alternativa ?? 0}
                      {' (por confirmar)'}, não ligam {c.chave_da_geral.nao_ligam ?? 0}
                    </>
                  )}
                </td>
                <td className={n}>{c.coletiva?.equipas_elegiveis ?? SEM}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

export default function ClassificationPanel({ edition, readOnly = false, onEditionChanged }) {
  // O formato dos links é o do adaptador, só quando a edição lê por ele (o
  // mesmo critério do RoundForm).
  const adapter = edition.results_source === 'adaptador' ? edition.results_adapter || null : null;
  const exemploGeral = adapter ? CUP_ADAPTER_URLS[adapter]?.exemploGeral || null : null;
  const exemploJornada = adapter ? CUP_ADAPTER_URLS[adapter]?.exemploJornada || null : null;

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [rounds, setRounds] = useState([]);
  const [teams, setTeams] = useState([]);
  const [stateRows, setStateRows] = useState([]);
  const [m2Missing, setM2Missing] = useState(false);
  const [publication, setPublication] = useState({});
  const [aliases, setAliases] = useState([]);
  const [alerts, setAlerts] = useState([]);

  const [standingsUrl, setStandingsUrl] = useState(edition.standings_url || '');
  const [urlError, setUrlError] = useState(null);
  const [savingUrl, setSavingUrl] = useState(false);
  const [urlSaved, setUrlSaved] = useState(false);

  const savedMode = edition.sync_mode || 'desligado';
  const [mode, setMode] = useState(savedMode);
  const [confirmPublicar, setConfirmPublicar] = useState(false);
  const [savingMode, setSavingMode] = useState(false);
  const [modeError, setModeError] = useState(null);

  const [running, setRunning] = useState(false);
  const [runResult, setRunResult] = useState(null);
  const [runError, setRunError] = useState(null);

  const [publishing, setPublishing] = useState(null); // round id
  const [publishError, setPublishError] = useState(null);
  const [aliasChoice, setAliasChoice] = useState({}); // alias id → team id
  const [linking, setLinking] = useState(null);
  const [linkError, setLinkError] = useState(null);

  const [ensaioJornadas, setEnsaioJornadas] = useState('');
  const [ensaioGeral, setEnsaioGeral] = useState('');
  const [ensaioError, setEnsaioError] = useState(null);
  const [ensaioRunning, setEnsaioRunning] = useState(false);
  const [ensaioResult, setEnsaioResult] = useState(null);

  const avisosOn = edition.notifications_enabled === true;
  const [confirmAvisos, setConfirmAvisos] = useState(false);
  const [savingAvisos, setSavingAvisos] = useState(false);
  const [avisosError, setAvisosError] = useState(null);

  useEffect(() => { setStandingsUrl(edition.standings_url || ''); }, [edition.standings_url]);
  useEffect(() => { setMode(edition.sync_mode || 'desligado'); }, [edition.sync_mode]);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const [roundsRes, teamsRes, stateRes, aliasesRes, alertsRes] = await Promise.all([
      listRounds(edition.id), listTeams(edition.id), listSyncState(edition.id), listAliases(edition.id), listSyncAlerts(),
    ]);
    if (!roundsRes.ok) { setLoadError(reportServerError(roundsRes.error, 'admin_cup_classificationpanel', 'Falha ao carregar as jornadas.')); setLoading(false); return; }
    const rs = roundsRes.data || [];
    setRounds(rs);
    setTeams(teamsRes.ok ? teamsRes.data : []);
    setM2Missing(!stateRes.ok && !!stateRes.m2Missing);
    setStateRows(stateRes.ok ? stateRes.data : []);
    setAliases(aliasesRes.ok ? aliasesRes.data : []);
    // Só os alertas desta edição.
    setAlerts((alertsRes.ok ? alertsRes.data : []).filter((a) => !a?.meta?.edition_id || a.meta.edition_id === edition.id));
    const pubRes = await listRoundPublication(rs.map((r) => r.id));
    const pub = {};
    for (const p of (pubRes.ok ? pubRes.data : [])) pub[p.round_id] = p;
    setPublication(pub);
    setLoading(false);
  }, [edition.id]);

  useEffect(() => { load(); }, [load]);

  // ── 1. O link da geral
  const checkUrl = () => {
    const err = cupResultsUrlError(adapter, 'geral', standingsUrl);
    setUrlError(err);
    return err;
  };
  const saveUrl = async () => {
    setUrlSaved(false);
    if (checkUrl()) return;
    setSavingUrl(true);
    const res = await updateEditionLinks(edition.id, { standings_url: standingsUrl }, { adapter });
    setSavingUrl(false);
    if (!res.ok) { setUrlError(reportServerError(res.error, 'admin_cup_classificationpanel', 'Falha ao guardar o link.')); return; }
    setUrlSaved(true);
    onEditionChanged?.({ ...edition, ...res.data });
  };

  // ── 2. O modo
  const gravarModo = async () => {
    setSavingMode(true);
    setModeError(null);
    const res = await setEditionSyncMode(edition.id, mode);
    setSavingMode(false);
    setConfirmPublicar(false);
    if (!res.ok) { setModeError(reportServerError(res.error, 'admin_cup_classificationpanel', 'Falha ao guardar o modo.')); return; }
    onEditionChanged?.({ ...edition, ...res.data });
  };
  const guardarModo = () => {
    if (mode === savedMode) return;
    if (mode === 'publicar') { setConfirmPublicar(true); return; }
    gravarModo();
  };

  // ── 9. Os avisos aos inscritos (Fase 5)
  const gravarAvisos = async (on) => {
    setSavingAvisos(true);
    setAvisosError(null);
    const res = await setEditionNotifications(edition.id, on);
    setSavingAvisos(false);
    setConfirmAvisos(false);
    if (!res.ok) { setAvisosError(reportServerError(res.error, 'admin_cup_classificationpanel', 'Falha ao guardar os avisos.')); return; }
    onEditionChanged?.({ ...edition, ...res.data });
  };
  const mudarAvisos = (on) => {
    if (on === avisosOn) return;
    if (on) { setAvisosError(null); setConfirmAvisos(true); return; }
    gravarAvisos(false);
  };

  // ── 3. Ler agora
  const lerAgora = async () => {
    setRunning(true);
    setRunError(null);
    setRunResult(null);
    const res = await runCupSync(edition.id);
    setRunning(false);
    if (!res.ok) { setRunError(reportServerError(res.error, 'admin_cup_classificationpanel', 'A leitura falhou.')); return; }
    setRunResult(res.data || {});
    load();
  };

  // ── 4. Classificação publicada (à mão)
  const publicar = async (roundId) => {
    setPublishing(roundId);
    setPublishError(null);
    const res = await markRoundPublished(roundId);
    setPublishing(null);
    if (!res.ok) { setPublishError(reportServerError(res.error, 'admin_cup_classificationpanel', 'Falha ao marcar a classificação.')); return; }
    setPublication((p) => ({ ...p, [roundId]: res.data }));
  };

  // ── 5. Ligar um clube visto
  const ligar = async (alias) => {
    const teamId = aliasChoice[alias.id];
    if (!teamId) return;
    setLinking(alias.id);
    setLinkError(null);
    const res = await linkAlias(alias.id, teamId);
    setLinking(null);
    if (!res.ok) { setLinkError(reportServerError(res.error, 'admin_cup_classificationpanel', 'Falha ao ligar o clube.')); return; }
    setAliases((as) => as.map((a) => (a.id === alias.id ? { ...a, ...res.data } : a)));
  };

  // ── 8. Ensaio
  const correrEnsaio = async () => {
    setEnsaioResult(null);
    const v = ensaioLinks({ jornadas: ensaioJornadas, geral: ensaioGeral }, adapter || 'trofeu_cascais');
    if (v.erro) { setEnsaioError(v.erro); return; }
    setEnsaioError(null);
    setEnsaioRunning(true);
    const table = Array.isArray(edition.points_table) && edition.points_table.length ? edition.points_table : null;
    const res = await runCupEnsaio({ jornadas: v.jornadas, geral: v.geral, pointsTable: table, adapter: adapter || 'trofeu_cascais' });
    setEnsaioRunning(false);
    if (!res.ok) { setEnsaioError(reportServerError(res.error, 'admin_cup_classificationpanel', 'O ensaio falhou.')); return; }
    setEnsaioResult(res.data || {});
  };

  if (loading && !rounds.length && !loadError) {
    return <p className="v2-adm-loading" role="status"><span className="v2-adm-spin" aria-hidden="true" /> A carregar a classificação…</p>;
  }
  if (loadError) return <p role="alert" className="v2-adm-err v2-adm-center">{loadError}</p>;

  const today = editionTodayISO(edition.time_zone);
  const stateOf = (roundId) => stateRows.find((r) => r.target === `jornada:${roundId}` || r.round_id === roundId) || null;
  const geralState = stateRows.find((r) => r.target === 'geral') || null;
  const porLigar = aliases.filter((a) => !a.team_id);
  const repetidos = dorsaisRepetidos(stateRows);
  const semAdaptador = edition.results_source !== 'adaptador' || !adapter;
  const podeLer = !readOnly && !m2Missing && savedMode !== 'desligado';
  // Todos os clubes da edição (o "Individual" incluído: "Individual" na
  // coluna Equipa liga a ele).
  const clubes = teams;

  return (
    <div className="v2-adm-stack" data-testid="cup-classification-panel" aria-busy={loading || undefined}>
      {/* 1. O link da geral */}
      <section className={cardCls} aria-labelledby="cup-class-link-titulo">
        <h3 id="cup-class-link-titulo" className={titleCls}>Link da classificação geral</h3>
        <p className={noteCls}>É a página que o job lê para a geral (sem dorsal): cola o link da época, tal como está no site.</p>
        <div className="v2-adm-inline">
          <input
            aria-label="Link da classificação geral"
            data-testid="cup-standings-url"
            className={inputCls}
            value={standingsUrl}
            onChange={(e) => { setStandingsUrl(e.target.value); setUrlSaved(false); if (urlError) setUrlError(null); }}
            onBlur={checkUrl}
            disabled={readOnly}
            placeholder={exemploGeral ? `Ex.: ${exemploGeral}` : 'https://…'}
            aria-invalid={urlError ? true : undefined}
            aria-describedby={urlError ? 'cup-standings-url-erro' : undefined}
          />
          {!readOnly && (
            <button type="button" className="v2-adm-btn is-primary" onClick={saveUrl} disabled={savingUrl} data-testid="cup-standings-url-guardar">
              {savingUrl ? 'A guardar…' : 'Guardar'}
            </button>
          )}
        </div>
        {urlError && <p id="cup-standings-url-erro" role="alert" className="v2-adm-err">{urlError}</p>}
        {urlSaved && <p role="status" className="v2-adm-okmsg">Link guardado.</p>}
      </section>

      {/* 2. O modo */}
      <section className={cardCls} aria-labelledby="cup-class-modo-titulo">
        <h3 id="cup-class-modo-titulo" className={titleCls}>Leitura automática</h3>
        {m2Missing && (
          <p className="v2-adm-warnmsg" id="cup-sync-m2" data-testid="cup-sync-m2">
            <AlertTriangle size={14} aria-hidden="true" />Precisa da migração M2 (por aplicar).
          </p>
        )}
        {semAdaptador && !m2Missing && (
          <p className={noteCls}>Esta edição não tem um adaptador de resultados: a leitura automática não faz nada.</p>
        )}
        <div role="radiogroup" aria-label="Modo da leitura automática" aria-describedby={m2Missing ? 'cup-sync-m2' : undefined} className="v2-adm-choices">
          {SYNC_MODE_OPTIONS.map((o) => (
            <label key={o.value} htmlFor={`cup-sync-${o.value}`} className="v2-adm-choice">
              <input
                id={`cup-sync-${o.value}`}
                data-testid={`cup-sync-${o.value}`}
                type="radio"
                name={`cup-sync-${edition.id}`}
                value={o.value}
                checked={mode === o.value}
                onChange={() => setMode(o.value)}
                disabled={readOnly || m2Missing}
              />
              <span>
                <span className="v2-adm-t">{o.label}{o.value === savedMode ? ' (atual)' : ''}</span>
                <span className="v2-adm-m">{o.hint}</span>
              </span>
            </label>
          ))}
        </div>
        {!readOnly && !m2Missing && mode !== savedMode && (
          <div>
            <button type="button" className="v2-adm-btn is-primary" onClick={guardarModo} disabled={savingMode} data-testid="cup-sync-guardar">
              {savingMode ? 'A guardar…' : `Guardar: ${SYNC_MODE_OPTIONS.find((o) => o.value === mode)?.label}`}
            </button>
          </div>
        )}
        {modeError && <p role="alert" className="v2-adm-err">{modeError}</p>}

        {/* 3. Ler agora */}
        {podeLer && (
          <div className="v2-adm-stack is-tight v2-adm-sep">
            <div>
              <button type="button" className="v2-adm-btn" onClick={lerAgora} disabled={running} data-testid="cup-sync-ler-agora">
                {running ? SPIN : <RefreshCw size={16} aria-hidden="true" />}
                {running ? 'A ler…' : 'Ler agora'}
              </button>
            </div>
            {runError && <p role="alert" className="v2-adm-err">{runError}</p>}
            <ResumoVolta data={runResult} />
          </div>
        )}
      </section>

      {/* 9. Os avisos aos inscritos (Fase 5, §8) */}
      <section className={cardCls} aria-labelledby="cup-class-avisos-titulo" data-testid="cup-avisos">
        <h3 id="cup-class-avisos-titulo" className={titleCls}>Avisos aos inscritos</h3>
        <p className={noteCls} id="cup-avisos-nota">
          Liga as notificações da competição (calendário, mudanças de data, prazo de inscrição, classificação) a quem as
          escolheu no Perfil. Com os avisos ligados, a véspera das jornadas deixa de ser notificada a esses atletas, nada
          lhes chega das jornadas a saltar e, das de trote, só o prazo de inscrição, e cada jornada tem no máximo 3
          notificações. Precisa da M3
          aplicada e do tick novo em produção.
        </p>
        <label htmlFor={`cup-avisos-${edition.id}`} className="v2-adm-choice">
          <input
            id={`cup-avisos-${edition.id}`}
            data-testid="cup-avisos-toggle"
            type="checkbox"
            role="switch"
            checked={avisosOn}
            onChange={(e) => mudarAvisos(e.target.checked)}
            disabled={readOnly || savingAvisos}
            aria-describedby="cup-avisos-nota"
            aria-busy={savingAvisos || undefined}
          />
          <span className="v2-adm-t">
            Enviar os avisos desta edição{savingAvisos ? ' (a guardar…)' : ''}
          </span>
        </label>
        {avisosError && <p role="alert" className="v2-adm-err">{avisosError}</p>}
      </section>

      {/* 4. Estado por jornada */}
      <section className={cardCls} aria-labelledby="cup-class-estado-titulo">
        <h3 id="cup-class-estado-titulo" className={titleCls}>Estado por jornada</h3>
        {rounds.length === 0 && <p className={noteCls}>Sem jornadas ainda.</p>}
        <ul className="v2-adm-rows">
          {rounds.map((r) => {
            const pub = publication[r.id] || null;
            const day = typeof r.date === 'string' ? r.date.slice(0, 10) : null;
            const passou = !!day && day < today && r.date_status !== 'cancelada';
            return (
              <li key={r.id} data-testid={`cup-class-jornada-${r.id}`}>
                <span className="v2-adm-p is-ink">{roundStateLine(r, stateOf(r.id), pub)}</span>
                {!readOnly && passou && !pub?.results_ready_at && (
                  <div>
                    <button type="button" className="v2-adm-btn" onClick={() => publicar(r.id)} disabled={publishing === r.id} data-testid={`cup-class-publicada-${r.id}`}
                      aria-label={`Marcar a classificação como publicada: jornada ${r.round_no ?? ''}`}>
                      {publishing === r.id ? 'A marcar…' : 'Marcar a classificação como publicada'}
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {geralState && (
          <p className={noteCls} data-testid="cup-class-geral">
            Geral: {[geralState.last_checked_at ? `lida ${diaHora(geralState.last_checked_at)}` : 'ainda não lida',
              geralState.last_status ? codeLabel(geralState.last_status) : null,
              (geralState.last_codes || []).length ? geralState.last_codes.map(codeLabel).join(', ') : null].filter(Boolean).join(' · ')}
          </p>
        )}
        {publishError && <p role="alert" className="v2-adm-err">{publishError}</p>}
        {/* 6. Dorsais repetidos */}
        {repetidos != null && (
          <p className={noteCls} data-testid="cup-class-repetidos">Dorsais repetidos entre inscrições (não ligados): {repetidos}</p>
        )}
      </section>

      {/* 5. Clubes por ligar */}
      <section className={cardCls} aria-labelledby="cup-class-clubes-titulo">
        <h3 id="cup-class-clubes-titulo" className={titleCls}>Clubes vistos na classificação, por ligar</h3>
        {porLigar.length === 0 ? (
          <p className={noteCls}>Nenhum por ligar.</p>
        ) : (
          <ul className="v2-adm-rows">
            {porLigar.map((a) => (
              <li key={a.id} data-testid={`cup-alias-${a.id}`}>
                <p className="v2-adm-t">{a.alias_norm}</p>
                <div className="v2-adm-inline">
                  <select
                    aria-label={`Clube para "${a.alias_norm}"`}
                    className={inputCls}
                    value={aliasChoice[a.id] || ''}
                    onChange={(e) => setAliasChoice((c) => ({ ...c, [a.id]: e.target.value }))}
                    disabled={readOnly}
                  >
                    <option value="">Escolhe o clube</option>
                    {clubes.map((t) => <option key={t.id} value={t.id}>{t.short_name ? `${t.short_name} · ${t.name}` : t.name}</option>)}
                  </select>
                  {!readOnly && (
                    <button type="button" className="v2-adm-btn" onClick={() => ligar(a)} disabled={!aliasChoice[a.id] || linking === a.id} data-testid={`cup-alias-ligar-${a.id}`}>
                      <Link2 size={16} aria-hidden="true" />
                      {linking === a.id ? 'A ligar…' : 'Ligar'}
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        {linkError && <p role="alert" className="v2-adm-err">{linkError}</p>}
      </section>

      {/* 7. Alertas */}
      <section className={cardCls} aria-labelledby="cup-class-alertas-titulo">
        <h3 id="cup-class-alertas-titulo" className={titleCls}>Alertas recentes</h3>
        {alerts.length === 0 ? (
          <p className={noteCls}>Sem alertas.</p>
        ) : (
          <ul className="v2-adm-rows">
            {alerts.map((a) => {
              const r = a.meta?.round_id ? rounds.find((x) => x.id === a.meta.round_id) : null;
              const codes = Array.isArray(a.meta?.codigos) ? a.meta.codigos.map(codeLabel).join(', ') : null;
              return (
                <li key={a.id} data-testid="cup-class-alerta">
                  <span className={`v2-adm-tag ${a.level === 'error' ? 'is-warn' : 'is-ok'}`}>{[diaHora(a.created_at), codeLabel(a.message), r ? `J${r.round_no}` : (a.meta?.alvo || null), codes].filter(Boolean).join(' · ')}</span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* 8. Ensaio sem gravar */}
      {!readOnly && (
        <section className={cardCls} aria-labelledby="cup-class-ensaio-titulo">
          <h3 id="cup-class-ensaio-titulo" className={titleCls}>Ensaio sem guardar</h3>
          <p className={noteCls} data-testid="cup-ensaio-dica">
            Lê e valida as páginas de uma época inteira (ex.: a 33.ª) e devolve só números: se o adaptador bate com os
            totais oficiais, a base dos pontos e se os atletas de fora ocupam lugar. Não guarda nada que os atletas vejam
            (só um registo agregado, para ti) e por isso corre mesmo sem a migração M2.
          </p>
          <label htmlFor="cup-ensaio-jornadas" className="v2-adm-label">Links das provas (um por linha)</label>
          <textarea
            id="cup-ensaio-jornadas"
            data-testid="cup-ensaio-jornadas"
            className={inputCls}
            value={ensaioJornadas}
            onChange={(e) => { setEnsaioJornadas(e.target.value); setEnsaioError(null); }}
            placeholder={exemploJornada ? `Ex.: ${exemploJornada}` : 'https://…'}
            aria-invalid={ensaioError ? true : undefined}
            aria-describedby={ensaioError ? 'cup-ensaio-erro' : undefined}
          />
          <label htmlFor="cup-ensaio-geral" className="v2-adm-label">Link da geral</label>
          <input
            id="cup-ensaio-geral"
            data-testid="cup-ensaio-geral"
            className={inputCls}
            value={ensaioGeral}
            onChange={(e) => { setEnsaioGeral(e.target.value); setEnsaioError(null); }}
            placeholder={exemploGeral ? `Ex.: ${exemploGeral}` : 'https://…'}
          />
          {ensaioError && <p id="cup-ensaio-erro" role="alert" className="v2-adm-err">{ensaioError}</p>}
          <div>
            <button type="button" className="v2-adm-btn is-primary" onClick={correrEnsaio} disabled={ensaioRunning} data-testid="cup-ensaio-correr">
              {ensaioRunning ? SPIN : <FlaskConical size={16} aria-hidden="true" />}
              {ensaioRunning ? 'A ler as páginas…' : 'Correr o ensaio'}
            </button>
          </div>
          <RelatorioEnsaio data={ensaioResult} />
        </section>
      )}

      {confirmAvisos && (
        <PremiumModal
          isOpen={confirmAvisos}
          onClose={() => !savingAvisos && setConfirmAvisos(false)}
          title="Ligar os avisos?"
          subtitle={`${edition.edition_no}.ª edição · ${edition.season_label || ''}`}
          icon={Bell}
          theme="warning"
          variant="dialog"
          maxWidth="max-w-sm"
        >
          <div className="v2-fol" data-testid="cup-avisos-ligar-dialog">
            <p className="v2-fol-p">
              Os inscritos com avisos ligados começam a recebê-los a partir da próxima hora. Só depois de a M3 estar aplicada.
            </p>
            <div className="v2-adm-actions is-fill">
              <button type="button" className="v2-fol-btn is-quiet" onClick={() => setConfirmAvisos(false)} disabled={savingAvisos}>Cancelar</button>
              <button type="button" className="v2-fol-btn" onClick={() => gravarAvisos(true)} disabled={savingAvisos} data-testid="cup-avisos-ligar-confirmar">
                {savingAvisos ? 'A guardar…' : 'Ligar os avisos'}
              </button>
            </div>
          </div>
        </PremiumModal>
      )}

      {confirmPublicar && (
        <PremiumModal
          isOpen={confirmPublicar}
          onClose={() => !savingMode && setConfirmPublicar(false)}
          title="Passar a Publicar?"
          subtitle={`${edition.edition_no}.ª edição · ${edition.season_label || ''}`}
          icon={AlertTriangle}
          theme="warning"
          variant="dialog"
          maxWidth="max-w-sm"
        >
          <div className="v2-fol" data-testid="cup-sync-publicar-dialog">
            <p className="v2-fol-p">
              Publicar guarda a linha de cada inscrito com dorsal e mostra-lha. Só com a autorização da DPAF e depois
              de o ensaio da 33.ª bater certo.
            </p>
            <p className="v2-fol-p" data-testid="cup-sync-publicar-releitura">
              As jornadas já lidas em Observar voltam a ser lidas nas próximas voltas: se a página não mudou, publicam-se
              logo; se mudou, quando estiver pronta (igual em duas leituras com 6 h).
            </p>
            <div className="v2-adm-actions is-fill">
              <button type="button" className="v2-fol-btn is-quiet" onClick={() => setConfirmPublicar(false)} disabled={savingMode}>Cancelar</button>
              <button type="button" className="v2-fol-btn" onClick={gravarModo} disabled={savingMode} data-testid="cup-sync-publicar-confirmar">
                {savingMode ? 'A guardar…' : 'Passar a Publicar'}
              </button>
            </div>
          </div>
        </PremiumModal>
      )}
    </div>
  );
}
