import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useNumberText } from '../shared/registration/Field';
import '../../styles/v2-components.css';
import '../../styles/v2-admin.css';
import {
  aggregateCosts, COST_EVENT_MODULE, DEFAULT_USD_TO_EUR, localDay, moduleOf, pricingFor, pricingStats, suggestedPrice,
} from '../../utils/aiCosts';

/* Separador "Custos API" do Admin. Extraído de Admin.jsx na auditoria de
   custos de 2026-09-27 (ver o cabeçalho de utils/aiCosts.js): filtros por
   período, utilizador, módulo e função; custo por utilizador com projeção
   mensal; simulação de preço; e o saldo do carregamento no AI Studio, que é
   a única forma de confirmar que a estimativa bate com a fatura real. */

/* Limiares da sinalética "Cache do Coach".
   Contas feitas com os preços reais da linha Flash (0,75 input / 3,75
   output / 0,075 leitura em cache / 0,50 armazenamento por hora): manter
   uma cache explícita viva só se paga a si própria se houver pelo menos
   ~2 pedidos nessa mesma hora — abaixo disso a poupança na leitura não
   cobre o custo de a ter criado. É invariante ao tamanho do prompt (a conta
   dá o mesmo com 15 mil ou com 200 mil tokens), por isso o número fica fixo
   aqui em vez de derivado do tamanho do prompt do momento. */
const COACH_CACHE_BREAKEVEN_CALLS_PER_HOUR = 2;
// Menos chamadas registadas que isto e a amostra ainda é demasiado pequena
// para o padrão de horas-com-tráfego significar alguma coisa.
const COACH_CACHE_MIN_CALLS_FOR_SIGNAL = 20;
// % de tokens de input já servidos pelo caching IMPLÍCITO (automático, sem
// custo de armazenamento — o Google deteta sozinho o prefixo repetido).
// Acima disto, a explícita já não teria muito a acrescentar.
const COACH_CACHE_ALREADY_SAVING_PCT = 25;
// Nº de horas distintas que já bateram o break-even — exige um padrão
// sustentado, não uma rajada isolada de um teste manual.
const COACH_CACHE_SUSTAINED_HOURS = 3;

// Abaixo disto, a média por utilizador é anedótica — o painel avisa.
const MIN_USERS_FOR_PRICING = 10;
// PostgREST devolve no máximo 1000 linhas por pedido (max_rows do Supabase):
// o painel antigo pedia .limit(5000) e ficava, sem aviso, pelas primeiras
// 1000. Pagina-se até este teto.
const PAGE_SIZE = 1000;
const MAX_ROWS = 50000;

const PRESETS = [
  { key: 'hoje', label: 'Hoje', days: 1 },
  { key: '7d', label: '7 dias', days: 7 },
  { key: '30d', label: '30 dias', days: 30 },
  { key: '90d', label: '90 dias', days: 90 },
  { key: 'custom', label: 'Datas' },
];

const SETTINGS_KEY = 'ironcoach.admin.costs.v1';
const DEFAULT_SETTINGS = { usdToEur: DEFAULT_USD_TO_EUR, margin: 70, commission: 15, vat: 23, topUpEur: 20, topUpAt: '' };

function loadSettings() {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    return raw ? { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } : DEFAULT_SETTINGS;
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function addDays(day, n) {
  const d = new Date(`${day}T00:00:00`);
  d.setDate(d.getDate() + n);
  return localDay(d.toISOString());
}

function periodFor(preset, from, to) {
  const today = localDay(new Date().toISOString());
  if (preset === 'custom') {
    const start = from || today;
    const end = to && to >= start ? to : today;
    return { start, end };
  }
  const days = PRESETS.find(p => p.key === preset)?.days ?? 30;
  return { start: addDays(today, -(days - 1)), end: today };
}

// Linhas de ai_usage entre dois instantes (ISO), paginadas, no formato que
// utils/aiCosts.js lê ({ user_id, event, created_at, meta }). ai_usage é
// gravada pelo servidor (supabase/functions/_shared/usageRecorder.ts); as
// linhas 'client_backfill' vêm do app_logs antigo e não têm thoughts_tokens
// (NULL) — ficam de fora do meta para o painel as marcar como incompletas.
export function usageRowToLog(r) {
  const meta = {
    input_tokens: r.input_tokens,
    cached_tokens: r.cached_tokens,
    output_tokens: r.output_tokens,
    calls: r.calls,
  };
  if (r.thoughts_tokens !== null && r.thoughts_tokens !== undefined) meta.thoughts_tokens = r.thoughts_tokens;
  return { user_id: r.user_id, event: r.function, created_at: r.created_at, model: r.model || null, meta };
}

async function fetchUsageRows(fromIso, toIso) {
  const rows = [];
  for (let offset = 0; offset < MAX_ROWS; offset += PAGE_SIZE) {
    let q = supabase.from('ai_usage')
      .select('user_id, function, model, created_at, input_tokens, cached_tokens, output_tokens, thoughts_tokens, calls')
      .gte('created_at', fromIso);
    if (toIso) q = q.lt('created_at', toIso);
    const { data, error } = await q
      // Ascendente: uma linha inserida durante a paginação cai no fim, em vez
      // de empurrar as seguintes e repetir a da fronteira entre páginas.
      .order('created_at', { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...(data || []).map(usageRowToLog));
    if (!data || data.length < PAGE_SIZE) return { rows, truncated: false };
  }
  return { rows, truncated: true };
}

const eur = (usd, rate, digits = 2) => `${(usd * rate).toLocaleString('pt-PT', { minimumFractionDigits: digits, maximumFractionDigits: digits })} €`;
const usdFmt = (usd) => `$${usd.toFixed(4)}`;
const int = (n) => Math.round(n).toLocaleString('pt-PT');

// Sem valor para mostrar: texto, nunca um travessão (regra do v2).
const SEM = 'sem valor';

function NumberField({ label, value, onChange, suffix }) {
  const numberProps = useNumberText('decimal', value, (e) => onChange(e.target.value === '' ? '' : Number(e.target.value)));
  return (
    <label className="v2-adm-field">
      <span className="v2-adm-label">{label}</span>
      <span className="v2-adm-suffix">
        <input {...numberProps}
          className="v2-adm-input" />
        {suffix && <span>{suffix}</span>}
      </span>
    </label>
  );
}

export default function CostsTab({ users = [] }) {
  const [preset, setPreset] = useState('30d');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [userId, setUserId] = useState('');
  const [moduleKey, setModuleKey] = useState('');
  const [eventKey, setEventKey] = useState('');
  const [rows, setRows] = useState([]);
  const [truncated, setTruncated] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [settings, setSettings] = useState(loadSettings);
  const [balance, setBalance] = useState(null);
  const [balanceTick, setBalanceTick] = useState(0);

  const period = useMemo(() => periodFor(preset, from, to), [preset, from, to]);
  const rate = Number(settings.usdToEur) || DEFAULT_USD_TO_EUR;

  const updateSetting = (key, value) => {
    setSettings(prev => {
      const next = { ...prev, [key]: value };
      try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(next)); } catch { /* sem storage: fica só nesta sessão */ }
      return next;
    });
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      setLoadError(null);
      try {
        const fromIso = new Date(`${period.start}T00:00:00`).toISOString();
        const toIso = new Date(`${addDays(period.end, 1)}T00:00:00`).toISOString();
        const res = await fetchUsageRows(fromIso, toIso);
        if (cancelled) return;
        setRows(res.rows);
        setTruncated(res.truncated);
      } catch (err) {
        console.error(err);
        if (!cancelled) { setRows([]); setLoadError('Não foi possível carregar os registos de consumo.'); }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [period.start, period.end]);

  // Gasto estimado desde o último carregamento — independente dos filtros.
  useEffect(() => {
    if (!settings.topUpAt) { setBalance(null); return; }
    let cancelled = false;
    (async () => {
      try {
        const since = new Date(settings.topUpAt);
        if (Number.isNaN(since.getTime())) { setBalance(null); return; }
        const res = await fetchUsageRows(since.toISOString(), null);
        if (cancelled) return;
        const agg = aggregateCosts(res.rows);
        const hours = Math.max(1, (Date.now() - since.getTime()) / 3600000);
        setBalance({ spentUsd: agg.total.cost, calls: agg.total.calls, perDayUsd: (agg.total.cost / hours) * 24, hours, truncated: res.truncated });
      } catch (err) {
        console.error(err);
        if (!cancelled) setBalance(null);
      }
    })();
    return () => { cancelled = true; };
  }, [settings.topUpAt, balanceTick]);

  const filtered = useMemo(() => rows.filter(r =>
    (!userId || (userId === '—' ? !r.user_id : r.user_id === userId))
    && (!moduleKey || moduleOf(r.event) === moduleKey)
    && (!eventKey || r.event === eventKey)), [rows, userId, moduleKey, eventKey]);

  const agg = useMemo(() => aggregateCosts(filtered, { period, users }), [filtered, period, users]);
  // A simulação de preço olha para TODOS os módulos (o que um utilizador
  // custa por mês), mas respeita o período e o filtro de utilizador.
  const aggAllModules = useMemo(() => aggregateCosts(
    rows.filter(r => !userId || (userId === '—' ? !r.user_id : r.user_id === userId)), { period, users },
  ), [rows, userId, period, users]);
  const stats = useMemo(() => pricingStats(aggAllModules.perUser), [aggAllModules]);

  const moduleOptions = useMemo(() => [...new Set(Object.values(COST_EVENT_MODULE))].sort(), []);
  const eventOptions = useMemo(() => [...new Set(rows.map(r => r.event))]
    .filter(e => !moduleKey || moduleOf(e) === moduleKey).sort(), [rows, moduleKey]);

  // O período mudou e a função escolhida deixou de existir nele: limpa o
  // filtro em vez de deixar o painel vazio sem nada visível no select.
  useEffect(() => {
    if (eventKey && !loading && !eventOptions.includes(eventKey)) setEventKey('');
  }, [eventKey, eventOptions, loading]);

  const priceOpts = { margin: (Number(settings.margin) || 0) / 100, commission: (Number(settings.commission) || 0) / 100, vat: (Number(settings.vat) || 0) / 100 };
  const priceMean = suggestedPrice(stats.mean * rate, priceOpts);
  const priceP90 = suggestedPrice(stats.p90 * rate, priceOpts);

  // ── Sinalética "Cache do Coach" (sobre o período, todos os utilizadores
  // do filtro) — decide com dados reais se compensa caching explícito.
  const coachRows = filtered.filter(l => l.event === 'coach-chat');
  let coachInput = 0, coachCached = 0;
  const hourBuckets = {};
  for (const l of coachRows) {
    coachInput += Number(l.meta?.input_tokens) || 0;
    coachCached += Number(l.meta?.cached_tokens) || 0;
    const hour = (l.created_at || '').slice(0, 13);
    if (hour) hourBuckets[hour] = (hourBuckets[hour] || 0) + 1;
  }
  const cacheHitPct = coachInput > 0 ? Math.round((coachCached / coachInput) * 100) : 0;
  const activeHourCounts = Object.values(hourBuckets);
  const sustainedHours = activeHourCounts.filter(c => c >= COACH_CACHE_BREAKEVEN_CALLS_PER_HOUR).length;
  let cacheSignal;
  if (coachRows.length < COACH_CACHE_MIN_CALLS_FOR_SIGNAL) {
    cacheSignal = { level: 'insuficiente', label: 'Ainda sem dados suficientes', detail: `${coachRows.length} chamada(s) registadas. A partir de ${COACH_CACHE_MIN_CALLS_FOR_SIGNAL} já dá para ler um padrão.` };
  } else if (cacheHitPct >= COACH_CACHE_ALREADY_SAVING_PCT) {
    cacheSignal = { level: 'ja_poupa', label: 'O caching implícito já está a poupar', detail: `${cacheHitPct}% dos tokens de input já vêm de cache automática, sem custo de armazenamento. Não parece valer a pena montar caching explícito agora.` };
  } else if (sustainedHours >= COACH_CACHE_SUSTAINED_HOURS) {
    cacheSignal = { level: 'vale_a_pena', label: 'Vale a pena montar caching explícito', detail: `${sustainedHours} hora(s) diferentes já tiveram ${COACH_CACHE_BREAKEVEN_CALLS_PER_HOUR}+ chamadas à Carol. Nessas horas, uma cache explícita já se teria pago sozinha.` };
  } else {
    cacheSignal = { level: 'ainda_nao', label: 'Tráfego ainda baixo para compensar', detail: `Só ${sustainedHours} hora(s) com ${COACH_CACHE_BREAKEVEN_CALLS_PER_HOUR}+ chamadas em ${activeHourCounts.length} hora(s) com atividade. O custo de armazenamento ainda não se pagaria com regularidade.` };
  }
  const CACHE_SIGNAL_TONE = { insuficiente: '', ja_poupa: 'is-run', vale_a_pena: 'is-warn', ainda_nao: '' };
  const cacheTone = CACHE_SIGNAL_TONE[cacheSignal.level];

  const { total } = agg;
  const maxDayCost = Math.max(0, ...agg.perDay.map(d => d.cost));
  const topUpEur = Number(settings.topUpEur) || 0;
  const remainingEur = balance ? topUpEur - balance.spentUsd * rate : null;
  const daysLeft = balance && balance.perDayUsd > 0 ? Math.max(0, remainingEur / (balance.perDayUsd * rate)) : null;

  return (
    <div className="v2-adm-stack" data-testid="admin-costs">
      {/* ── Filtros ─────────────────────────────────────────────────── */}
      <div className="v2-seg v2-adm-seg" role="group" aria-label="Período">
        {PRESETS.map(p => (
          <button key={p.key} type="button" onClick={() => setPreset(p.key)}
            className={preset === p.key ? 'is-on' : undefined} aria-pressed={preset === p.key}>
            {p.label}
          </button>
        ))}
      </div>
      {preset === 'custom' && (
        <div className="v2-adm-grid2">
          <label className="v2-adm-field">
            <span className="v2-adm-label">De</span>
            <input type="date" value={from} max={to || undefined} onChange={e => setFrom(e.target.value)} className="v2-adm-input" />
          </label>
          <label className="v2-adm-field">
            <span className="v2-adm-label">Até</span>
            <input type="date" value={to} min={from || undefined} onChange={e => setTo(e.target.value)} className="v2-adm-input" />
          </label>
        </div>
      )}
      <select value={userId} onChange={e => setUserId(e.target.value)} className="v2-adm-input" aria-label="Utilizador">
        <option value="">Todos os utilizadores</option>
        {users.map(u => <option key={u.id} value={u.id}>{u.display_name || u.email}</option>)}
      </select>
      <div className="v2-adm-grid2">
        <select value={moduleKey} onChange={e => { setModuleKey(e.target.value); setEventKey(''); }} className="v2-adm-input" aria-label="Módulo">
          <option value="">Todos os módulos</option>
          {moduleOptions.map(m => <option key={m} value={m}>{m}</option>)}
        </select>
        <select value={eventKey} onChange={e => setEventKey(e.target.value)} className="v2-adm-input" aria-label="Função">
          <option value="">Todas as funções</option>
          {eventOptions.map(e => <option key={e} value={e}>{e}</option>)}
        </select>
      </div>
      <p className="v2-adm-small v2-adm-center">
        <span className="v2-num">{period.start}</span> a <span className="v2-num">{period.end}</span> · <span className="v2-num">{agg.periodDays}</span> dia(s)
      </p>

      {loading ? (
        <p className="v2-adm-loading" role="status"><span className="v2-adm-spin" aria-hidden="true" /> A carregar…</p>
      ) : loadError ? (
        <p className="v2-adm-err v2-adm-center" role="alert">{loadError}</p>
      ) : (
        <>
          {/* ── Total ─────────────────────────────────────────────────── */}
          <section className="v2-adm-sec" aria-labelledby="costs-total-h">
            <h2 id="costs-total-h" className="v2-sec-h">Custo estimado (Gemini)</h2>
            <p className="v2-adm-big v2-num">{eur(total.cost, rate)}</p>
            <p className="v2-adm-small">
              <span className="v2-num">{usdFmt(total.cost)}</span> · {total.calls} registo(s) · {total.geminiCalls} chamada(s) ao Gemini · <span className="v2-num">{total.calls ? eur(total.cost / total.calls, rate, 4) : SEM}</span>/registo
            </p>
            <div className="v2-adm-figs is-4">
              {[['Entrada', total.input - total.cached], ['Cache', total.cached], ['Saída', total.output], ['Raciocínio', total.thoughts]].map(([l, v]) => (
                <div key={l} className="v2-adm-fig"><b className="v2-num">{int(v)}</b><span>{l}</span></div>
              ))}
            </div>
            {total.legacyCalls > 0 && (
              <p className="v2-adm-warnmsg">
                {total.legacyCalls} de {total.calls} registo(s) são anteriores à correção da contagem (27-09-2026): não incluem o raciocínio do modelo
                nem o comentário da Carol nos registos. O custo real desse período foi maior do que o mostrado.
              </p>
            )}
            {truncated && <p className="v2-adm-warnmsg">Mais de {int(MAX_ROWS)} registos. Escolhe um período mais curto.</p>}
          </section>

          {/* ── Saldo do carregamento ─────────────────────────────────── */}
          <section className="v2-adm-sec" aria-labelledby="costs-saldo-h">
            <h2 id="costs-saldo-h" className="v2-sec-h">Saldo do carregamento (AI Studio)</h2>
            <div className="v2-adm-grid2">
              <NumberField label="Valor carregado" value={settings.topUpEur} suffix="€" onChange={v => updateSetting('topUpEur', v)} />
              <label className="v2-adm-field">
                <span className="v2-adm-label">Carregado em</span>
                <input type="datetime-local" value={settings.topUpAt} onChange={e => updateSetting('topUpAt', e.target.value)} className="v2-adm-input" />
              </label>
            </div>
            {!settings.topUpAt ? (
              <p className="v2-adm-small">Indica quando carregaste para acompanhar o gasto estimado desde então.</p>
            ) : balance ? (
              <>
                <div className="v2-adm-figs">
                  <div className="v2-adm-fig"><b className="v2-num">{eur(balance.spentUsd, rate)}</b><span>gasto estimado</span></div>
                  <div className="v2-adm-fig"><b className={`v2-num ${remainingEur < topUpEur * 0.2 ? 'is-warn' : ''}`}>{eur(remainingEur, 1)}</b><span>restante</span></div>
                  <div className="v2-adm-fig"><b className="v2-num">{remainingEur <= 0 ? 'esgotado' : daysLeft == null ? SEM : daysLeft > 999 ? '999+' : Math.floor(daysLeft)}</b><span>dias ao ritmo atual</span></div>
                </div>
                <p className="v2-adm-small">
                  {balance.calls} registo(s) · <span className="v2-num">{eur(balance.perDayUsd, rate)}</span>/dia. Compara o restante com o saldo real no AI Studio: se divergir muito,
                  os preços ou o câmbio abaixo estão desatualizados.
                </p>
                <div><button type="button" onClick={() => setBalanceTick(t => t + 1)} className="v2-adm-btn">Atualizar o saldo</button></div>
                {balance.truncated && <p className="v2-adm-warnmsg">Mais de {int(MAX_ROWS)} registos desde o carregamento. O gasto está subestimado.</p>}
              </>
            ) : (
              <p className="v2-adm-small">A calcular…</p>
            )}
          </section>

          {/* ── Por utilizador ────────────────────────────────────────── */}
          <section className="v2-adm-sec" aria-labelledby="costs-users-h">
            <h2 id="costs-users-h" className="v2-sec-h">Por utilizador</h2>
            {agg.perUser.length === 0 ? (
              <p className="v2-adm-small">Sem chamadas com dados de tokens neste período.</p>
            ) : (
              <ul className="v2-adm-rows">
                {agg.perUser.map(u => (
                  <li key={u.userId}>
                    <button type="button" disabled={u.userId === '—'} onClick={() => setUserId(userId === u.userId ? '' : u.userId)}
                      aria-pressed={userId === u.userId} className="v2-row v2-adm-rowbtn">
                      <span className="v2-adm-grow">
                        <span className="v2-adm-row">
                          <span className="v2-adm-t v2-adm-trunc">{u.name}</span>
                          <b className="v2-num">{eur(u.cost, rate)}</b>
                        </span>
                        <span className="v2-adm-m">
                          {u.calls} registo(s) · {u.activeDays} dia(s) ativo(s) · {total.cost ? Math.round((u.cost / total.cost) * 100) : 0}% do total
                        </span>
                        <span className="v2-adm-m">
                          {eur(u.costPerActiveDay, rate)}/dia ativo · projeção <b>{eur(u.monthlyCost, rate)}/mês</b>
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* ── Por módulo, por modelo e por função ───────────────────── */}
          <section className="v2-adm-sec" aria-labelledby="costs-mod-h">
            <h2 id="costs-mod-h" className="v2-sec-h">Por módulo</h2>
            <ul className="v2-adm-rows">
              {agg.perModule.map(m => (
                <li key={m.key}>
                  <div className="v2-adm-row">
                    <span className="v2-adm-p is-ink">{m.key}</span>
                    <b className="v2-num">{eur(m.cost, rate)}</b>
                  </div>
                  <div className="v2-adm-bar" aria-hidden="true">
                    <i style={{ width: `${total.cost ? (m.cost / total.cost) * 100 : 0}%` }} />
                  </div>
                </li>
              ))}
            </ul>

            <h2 className="v2-sec-h v2-adm-sep">Por modelo</h2>
            <ul className="v2-adm-rows">
              {agg.perModel.map(m => {
                const p = pricingFor(m.key === 'desconhecido' ? null : m.key);  // preço de hoje
                return (
                  <li key={m.key}>
                    <div className="v2-adm-row">
                      <span className="v2-adm-p is-ink v2-adm-trunc">{m.key}</span>
                      <span className="v2-adm-small"><span className="v2-num">{m.calls}×</span> · <b className="v2-num">{eur(m.cost, rate)}</b></span>
                    </div>
                    <p className={p.confirmed ? 'v2-adm-small' : 'v2-adm-warnmsg'}>
                      ${p.input.toFixed(2)} entrada · ${p.output.toFixed(2)} saída e raciocínio / milhão{p.confirmed ? '' : ' (preço estimado, não confirmado)'}
                    </p>
                  </li>
                );
              })}
            </ul>

            <h2 className="v2-sec-h v2-adm-sep">Por função</h2>
            <ul className="v2-adm-rows">
              {agg.perEvent.map(e => (
                <li key={e.key}>
                  <div className="v2-adm-row">
                    <span className="v2-adm-p is-ink v2-adm-trunc">{e.key}</span>
                    <b className="v2-num">{eur(e.cost, rate)}</b>
                  </div>
                  <p className="v2-adm-small"><span className="v2-num">{e.calls}×</span> · <span className="v2-num">{eur(e.calls ? e.cost / e.calls : 0, rate, 4)}</span>/registo</p>
                </li>
              ))}
            </ul>
          </section>

          {/* ── Evolução diária ───────────────────────────────────────── */}
          {agg.perDay.length > 0 && (
            <section className="v2-adm-sec" aria-labelledby="costs-day-h">
              <h2 id="costs-day-h" className="v2-sec-h">Por dia</h2>
              <ul className="v2-adm-rows">
                {agg.perDay.slice(-31).map(d => (
                  <li key={d.day} className="v2-adm-day">
                    <span className="v2-num">{d.day.slice(8, 10)}/{d.day.slice(5, 7)}</span>
                    <div className="v2-adm-bar" aria-hidden="true">
                      <i style={{ width: `${maxDayCost ? (d.cost / maxDayCost) * 100 : 0}%` }} />
                    </div>
                    <span className="v2-num">{eur(d.cost, rate)}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* ── Quanto cobrar ─────────────────────────────────────────── */}
          <section className="v2-adm-sec" aria-labelledby="costs-price-h">
            <h2 id="costs-price-h" className="v2-sec-h">Quanto cobrar por utilizador (só IA)</h2>
            <div className="v2-adm-figs is-4">
              {[['Média', stats.mean], ['Mediana', stats.median], ['P90', stats.p90], ['Máximo', stats.max]].map(([l, v]) => (
                <div key={l} className="v2-adm-fig"><b className="v2-num">{eur(v, rate)}</b><span>{l}/mês</span></div>
              ))}
            </div>
            <div className="v2-adm-grid2">
              <NumberField label="Margem sobre a IA" value={settings.margin} suffix="%" onChange={v => updateSetting('margin', v)} />
              <NumberField label="Comissão loja/pagamentos" value={settings.commission} suffix="%" onChange={v => updateSetting('commission', v)} />
              <NumberField label="IVA" value={settings.vat} suffix="%" onChange={v => updateSetting('vat', v)} />
              <NumberField label="Câmbio USD→EUR" value={settings.usdToEur} onChange={v => updateSetting('usdToEur', v)} />
            </div>
            <div className="v2-adm-figs is-2">
              <div className="v2-adm-fig">
                <b className="v2-num">{priceMean ? eur(priceMean.gross, 1) : SEM}</b>
                <span>/mês com IVA, cobre a média</span>
              </div>
              <div className="v2-adm-fig">
                <b className="v2-num">{priceP90 ? eur(priceP90.gross, 1) : SEM}</b>
                <span>/mês com IVA, cobre 90% dos utilizadores</span>
              </div>
            </div>
            <p className="v2-adm-small">
              Custo mensal projetado de cada utilizador = custo no período ÷ dias em que a conta existia × 30,4. Todos os módulos, o período e o
              utilizador escolhidos acima. Preço = custo ÷ ((1 − comissão) × (1 − margem)) × (1 + IVA). Só cobre a IA: Supabase, alojamento
              e suporte ficam de fora.
            </p>
            {stats.users < MIN_USERS_FOR_PRICING && (
              <p className="v2-adm-warnmsg">
                Amostra de {stats.users} utilizador(es): a média ainda não representa um cliente típico. Usa-a como ordem de grandeza.
              </p>
            )}
          </section>

          {/* Sinalética de decisão: caching explícito do prompt do Coach.
              Só o coach-chat entra nesta análise: é o único caminho onde o
              prefixo do prompt é grande e idêntico entre TODOS os atletas. */}
          <section className="v2-adm-sec" aria-labelledby="costs-cache-h">
            <div className="v2-adm-row">
              <h2 id="costs-cache-h" className="v2-sec-h">Cache da Carol</h2>
              <span className={`v2-adm-tag ${cacheTone}`}>{cacheSignal.label}</span>
            </div>
            <p className="v2-adm-p">{cacheSignal.detail}</p>
            <div className="v2-adm-figs">
              <div className="v2-adm-fig"><b className="v2-num">{coachRows.length}</b><span>chamadas</span></div>
              <div className="v2-adm-fig"><b className="v2-num">{cacheHitPct}%</b><span>já em cache</span></div>
              <div className="v2-adm-fig"><b className="v2-num">{sustainedHours}/{activeHourCounts.length}</b><span>horas com {COACH_CACHE_BREAKEVEN_CALLS_PER_HOUR}+ chamadas</span></div>
            </div>
          </section>

          <p className="v2-adm-small v2-adm-center">
            Custo calculado com o preço do modelo real de cada chamada (ver «Por modelo»). Raciocínio cobrado como saída; cache a ~10% da entrada.
            A linha Flash 3.7/3.8 duplica a 01-01-2027 (já previsto, por data de cada chamada). Os preços estão em utils/aiCosts.js.
          </p>
        </>
      )}
    </div>
  );
}
