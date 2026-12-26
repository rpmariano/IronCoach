import React, { useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { pt } from 'date-fns/locale';
import PremiumModal from '../shared/PremiumModal';
import '../../styles/v2-folhas.css';
import '../../styles/v2-provas-folhas.css';
import { useAppStore } from '../../store';
import { todayISO } from '../../lib/utils';
import { useToast } from '../shared/ToastProvider';
import { useHapticOnOpen } from '../../utils/haptics';
import { raceHasResult, raceResultRuns, clearRaceResult, RESULT_CLEARED_PATCH, stripResultDetails } from '../../utils/raceResultClear';
import { deleteRecordWithUndo, hideForUndo, restoreHidden, commitHidden } from '../../utils/recordDeletion';
import { supabase } from '../../lib/supabase';

/* Apagar numa prova (bug de 2026-11-15: a atleta queria refazer o tempo e apagou a prova inteira).
   Regras do Rui — dois diálogos, cada um no seu sítio:

   · mode "prova" (o hub e a agenda): o botão diz sempre «Eliminar prova», e a confirmação diz o que
     se perde — o resultado, o diploma, as fotos e a ligação à corrida.
   · mode "registo" (dentro de «Editar o registo da prova»): «Eliminar registo» apaga a corrida, ou só
     o resultado (a corrida fica como treino) — nunca a prova, que volta a agendada. */

const fmtDay = (iso) => {
  try { return format(parseISO(String(iso).slice(0, 10)), 'd MMM', { locale: pt }); } catch { return ''; }
};
const fmtKm = (km) => (Number(km) > 0 ? `${String(Math.round(Number(km) * 100) / 100).replace('.', ',')} km` : '');
const runLabel = (run) => [fmtDay(run?.date), fmtKm(run?.distance_km)].filter(Boolean).join(' · ');

/* O «Anular» do «Eliminar registo» (21.ª crítica, n.º 27): a prova volta ao estado, ao balanço e à data do balanço
   de antes, e as corridas à ligação e aos detalhes de antes.
   Só por cima do que o eliminar deixou (revisão de 81ee7ce8, bloqueador): o «Tentar de novo» fixo repunha 52:00 e
   FC 150 por cima de uma corrida guardada entretanto com 49:00 e FC 161. Antes de gravar, lê-se o servidor: cada linha
   tem de estar como ficou depois de eliminar (grava-se a de antes) ou já reposta (fica). Uma linha mudada por outro
   guardar, ou que já não existe, pára tudo sem gravar nada, também quando só uma das partes mudou.
   Cada passo gravado passa logo ao ecrã (revisão de ffd7d1f0). «Anulado.» só com linhas mesmo gravadas (.select).
   Devolve 'ok', 'falhou' (repetir) ou 'mudou' (não repetir). */
const estavel = (v) => JSON.stringify(v ?? null, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x)
  ? Object.keys(x).sort().reduce((o, k) => { o[k] = x[k]; return o; }, {})
  : x));
const igual = (a, b) => estavel(a) === estavel(b);
const provaCampos = (e) => ({ status: e?.status ?? null, coach_balance: e?.coach_balance ?? null, coach_balance_at: e?.coach_balance_at ?? null });
const runCampos = (r) => ({ race_id: r?.race_id ?? null, details: r?.details ?? null });
// A linha como está: 'antes' (já reposta), 'depois' (como o eliminar a deixou) ou 'outro' (outro guardar mexeu-lhe).
const estadoDa = (agora, antes, depois) => (agora == null ? 'outro' : igual(agora, antes) ? 'antes' : igual(agora, depois) ? 'depois' : 'outro');

async function restoreRaceResult(prova, runs, userId, depois) {
  const demo = userId === 'demo-user';
  const back = { status: prova.status ?? 'concluida', coach_balance: prova.coach_balance ?? null, coach_balance_at: prova.coach_balance_at ?? null };
  const runsAntes = new Map(runs.map((r) => [r.id, runCampos(r)]));
  let provaPorGravar = true;
  let runsPorGravar = new Set(runs.map((r) => r.id));
  if (!demo) {
    const lerProva = Promise.resolve(supabase.from('race_events').select('status, coach_balance, coach_balance_at').eq('id', prova.id).eq('user_id', userId).maybeSingle()).catch((err) => ({ error: err }));
    const lerRuns = runs.length
      ? Promise.resolve(supabase.from('runs').select('id, race_id, details').in('id', runs.map((r) => r.id)).eq('user_id', userId)).catch((err) => ({ error: err }))
      : Promise.resolve({ data: [] });
    const [lp, lr] = await Promise.all([lerProva, lerRuns]);
    if (lp.error || lr.error) return 'falhou';
    const ep = estadoDa(lp.data ? provaCampos(lp.data) : null, back, depois.prova);
    const porId = new Map((lr.data || []).map((r) => [r.id, runCampos(r)]));
    const er = runs.map((r) => [r.id, estadoDa(porId.get(r.id) ?? null, runsAntes.get(r.id), depois.runs.get(r.id))]);
    if (ep === 'outro' || er.some(([, e]) => e === 'outro')) return 'mudou';
    provaPorGravar = ep === 'depois';
    runsPorGravar = new Set(er.filter(([, e]) => e === 'depois').map(([id]) => id));
  }
  if (provaPorGravar && !demo) {
    const { data, error } = await Promise.resolve(supabase.from('race_events').update(back).eq('id', prova.id).eq('user_id', userId).select('id')).catch((err) => ({ error: err }));
    if (error) return 'falhou';
    if (!(data || []).length) return 'mudou';
  }
  const st = useAppStore.getState();
  st.setRaceEvents((st.raceEvents || []).map((e) => (e.id === prova.id ? { ...e, ...back, status: prova.status } : e)));
  for (const r of runs) {
    if (runsPorGravar.has(r.id) && !demo) {
      const { data, error: e } = await Promise.resolve(supabase.from('runs').update(runsAntes.get(r.id)).eq('id', r.id).eq('user_id', userId).select('id')).catch((err) => ({ error: err }));
      if (e) return 'falhou';
      if (!(data || []).length) return 'mudou';
    }
    const now = useAppStore.getState();
    now.setRuns((now.runs || []).map((x) => (x.id === r.id ? { ...x, ...runsAntes.get(r.id) } : x)));
  }
  return 'ok';
}

const contaAtual = () => { const s = useAppStore.getState(); return s.session?.user?.id || s.profile?.id || null; };

export default function RaceRemoveDialog({ mode = 'prova', isOpen, race, runId = null, onClose, onCleared, onDeleted, keepScrollOnBack = false }) {
  const { runs, profile, session, coachPlans } = useAppStore();
  const { showToast } = useToast();
  const userId = session?.user?.id || profile?.id;
  // «Eliminar só o resultado» por omissão (21.ª crítica, n.º 27, decisão do Rui): era a corrida, e de vez.
  const [runChoice, setRunChoice] = useState('keep');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (isOpen) { setRunChoice('keep'); setBusy(false); }
  }, [isOpen, race?.id]);
  useHapticOnOpen(isOpen && !!race, 'warn');

  if (!isOpen || !race) return null;

  const hasResult = raceHasResult(race, runs);
  const resultRuns = raceResultRuns(race, runs);
  const editing = runId ? (runs || []).find((r) => r.id === runId) : null;
  if (editing && !resultRuns.some((r) => r.id === editing.id)) resultRuns.push(editing);
  const close = () => { if (!busy) onClose?.(); };
  const nome = race.name ? `«${race.name}»` : 'A prova';

  if (mode === 'registo') {
    /* Com «Anular», como os outros registos (21.ª crítica, n.º 27). O resultado sai já, porque se desfaz no servidor
       (a prova e as corridas voltam ao que eram). As corridas a eliminar só saem das listas: no servidor
       eliminam-se quando o aviso acabar (recordDeletion), e «Anular» repõe-nas com o resultado. */
    const doClear = async () => {
      const st = useAppStore.getState();
      const antesProva = (st.raceEvents || []).find((e) => e.id === race.id) || race;
      const antesRuns = resultRuns.map((r) => (st.runs || []).find((x) => x.id === r.id) || r);
      setBusy(true);
      const deleteRuns = runChoice === 'delete';
      const res = await clearRaceResult({ race, userId, deleteRuns: false, runId });
      setBusy(false);
      if (!res.ok) { showToast(res.message, 'error'); return; }
      const ids = antesRuns.map((r) => r.id);
      if (deleteRuns) {
        const agora = useAppStore.getState().runs || [];
        for (const r of antesRuns) hideForUndo('run', agora.find((x) => x.id === r.id) || r, userId);
      }
      // Como ficaram depois de eliminar: o «Anular» só grava por cima disto (revisão de 81ee7ce8).
      const st2 = useAppStore.getState();
      const depois = {
        prova: provaCampos((st2.raceEvents || []).find((e) => e.id === race.id) || { ...antesProva, ...RESULT_CLEARED_PATCH }),
        runs: new Map(antesRuns.map((r) => [r.id, runCampos((st2.runs || []).find((x) => x.id === r.id) || { ...r, race_id: null, details: stripResultDetails(r.details) })])),
      };
      let anulado = false;
      let aviso = null; // { fechar, desligar } do «Tentar de novo» fixo
      const largarAviso = () => { if (!aviso) return; const a = aviso; aviso = null; a.desligar(); a.fechar?.(); };
      const anular = async () => {
        anulado = true;
        largarAviso();
        // Outra conta (ou nenhuma): nada se grava, nada se diz (como em recordDeletion).
        if (contaAtual() !== userId) return;
        if (deleteRuns) ids.forEach((id) => restoreHidden('run', id));
        const r = await restoreRaceResult(antesProva, antesRuns, userId, depois);
        if (contaAtual() !== userId) return;
        if (r === 'ok') { showToast('Anulado.'); return; }
        if (r === 'mudou') return; // outro guardar mexeu na prova ou numa corrida: fica o que se guardou
        // Fica até repor (revisão de ffd7d1f0): saía com o tempo, e o tempo oficial, a posição e o dorsal perdiam-se.
        const fechar = showToast('Não consegui guardar. Tenta de novo.', { type: 'error', sticky: true, action: { label: 'Tentar de novo', onClick: anular } });
        /* Sai com um novo guardar dessa prova ou corrida, e com outra conta ou sem sessão (revisão de 81ee7ce8): o
           aviso passava ao ecrã de entrada e a outra conta. */
        const antesP = provaCampos(antesProva);
        const antesR = new Map(antesRuns.map((x) => [x.id, runCampos(x)]));
        const mexeu = (s) => {
          if ((s.session?.user?.id || s.profile?.id || null) !== userId) return true;
          const e = (s.raceEvents || []).find((x) => x.id === race.id);
          if (estadoDa(e ? provaCampos(e) : null, antesP, depois.prova) === 'outro') return true;
          return antesRuns.some((x) => {
            const run = (s.runs || []).find((y) => y.id === x.id);
            return estadoDa(run ? runCampos(run) : null, antesR.get(x.id), depois.runs.get(x.id)) === 'outro';
          });
        };
        const desligar = useAppStore.subscribe((s) => { if (mexeu(s)) largarAviso(); });
        aviso = { fechar, desligar };
      };
      showToast(deleteRuns ? 'Registo eliminado. A prova voltou a agendada.' : 'Resultado eliminado. A corrida ficou como treino.', {
        type: 'success',
        action: { label: 'Anular', onClick: anular },
        onExpire: () => { if (!anulado && deleteRuns) ids.forEach((id) => commitHidden('run', id, userId, showToast)); },
      });
      onCleared?.({ deletedRuns: deleteRuns });
      onClose?.();
    };
    const label = resultRuns.length === 1 && runLabel(resultRuns[0]) ? ` (${runLabel(resultRuns[0])})` : '';
    const options = [
      { key: 'delete', title: `Eliminar a corrida${label}`, help: 'Sai do histórico e dos totais. Podes anular logo a seguir.' },
      { key: 'keep', title: 'Eliminar só o resultado', help: 'A corrida fica no histórico, como treino, sem o tempo oficial nem a classificação.' },
    ];
    return (
      <PremiumModal isOpen onClose={close} title="Eliminar registo" icon={Trash2} theme="danger" variant="dialog" maxWidth="max-w-sm" keepScrollOnBack={keepScrollOnBack}>
        <div className="v2-fol" data-testid="race-remove-record">
          <p className="v2-fol-p">
            {nome} fica na agenda e volta a «agendada», para a registares outra vez. O balanço da Carol sai;
            o diploma, a medalha e as fotos ficam na prova.
          </p>
          {resultRuns.length > 0 && (
            <fieldset className="v2-pvf-opts">
              <legend>O que apagar?</legend>
              {options.map((opt) => (
                <label key={opt.key} className={`v2-pvf-opt${runChoice === opt.key ? ' is-on' : ''}`}>
                  <input
                    type="radio"
                    name="race-record-remove"
                    value={opt.key}
                    checked={runChoice === opt.key}
                    onChange={() => setRunChoice(opt.key)}
                  />
                  <span>
                    <b>{opt.title}</b>
                    <span>{opt.help}</span>
                  </span>
                </label>
              ))}
            </fieldset>
          )}
          <div className="v2-fol-actions">
            <button type="button" className="v2-fol-btn is-danger" onClick={doClear} disabled={busy} aria-busy={busy ? 'true' : undefined}>
              {busy ? 'A eliminar…' : 'Eliminar registo'}
            </button>
            <button type="button" className="v2-fol-btn is-quiet" onClick={close} disabled={busy}>
              Cancelar
            </button>
          </div>
        </div>
      </PremiumModal>
    );
  }

  /* Apagar a prova-objetivo de um plano deixa o plano sem objetivo (race_lost_at, migration
     20260918074705) — e a Carol vai querer falar disso: o atleta decide sabendo
     (specs/plano-vinculado-a-prova.md §2.5). */
  const isPlanObjective = (coachPlans || []).some(
    (p) => p?.status === 'aceite' && p.race_id === race.id && String(p.period_end || '').slice(0, 10) >= todayISO(),
  );
  const planNote = isPlanObjective
    ? ' É o objetivo do teu plano de treino: o plano fica sem objetivo e a Carol vai querer falar contigo sobre o que fazer a seguir.'
    : '';
  const message = hasResult
    ? `${nome} sai do calendário e perdes o resultado, o diploma, as fotos e a ligação à corrida.${resultRuns.length ? ' A corrida fica no histórico, como treino.' : ''} Para refazer só o tempo, usa «Eliminar registo» em «Editar o registo».${planNote} Podes anular logo a seguir.`
    // O plano só se diz quando a prova é o objetivo dele (planNote); a outra frase dizia-o ao contrário.
    : `${nome} sai do calendário. Os treinos já registados ficam.${planNote} Podes anular logo a seguir.`;

  // Com «Anular», como os registos (10.ª crítica, P2): no servidor só se elimina no fim do aviso.
  const doDelete = () => {
    if (!userId) { showToast('Sem sessão.', 'error'); return; }
    deleteRecordWithUndo('race', race, showToast);
    onDeleted?.();
    onClose?.();
  };

  return (
    <PremiumModal isOpen onClose={close} title="Eliminar prova" icon={Trash2} theme="danger" variant="dialog" maxWidth="max-w-sm" keepScrollOnBack={keepScrollOnBack}>
      <div className="v2-fol" data-testid="race-remove-race">
        <p className="v2-fol-p">{message}</p>
        <div className="v2-fol-actions">
          <button type="button" className="v2-fol-btn is-danger" onClick={doDelete}>
            Eliminar prova
          </button>
          <button type="button" className="v2-fol-btn is-quiet" onClick={close} disabled={busy}>
            Cancelar
          </button>
        </div>
      </div>
    </PremiumModal>
  );
}
