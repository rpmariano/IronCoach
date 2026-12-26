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
import { raceHasResult, raceResultRuns, clearRaceResult } from '../../utils/raceResultClear';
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
   de antes, e as corridas à ligação e aos detalhes de antes. Devolve se correu bem.
   Cada passo gravado passa logo ao ecrã (revisão de ffd7d1f0): com a prova gravada e uma corrida a falhar, a prova
   ficava «concluída» no servidor e «agendada» no ecrã. Repetir é seguro: o que já está, grava-se igual. */
async function restoreRaceResult(prova, runs, userId) {
  const demo = userId === 'demo-user';
  const back = { status: prova.status ?? 'concluida', coach_balance: prova.coach_balance ?? null, coach_balance_at: prova.coach_balance_at ?? null };
  if (!demo) {
    const { error } = await Promise.resolve(supabase.from('race_events').update(back).eq('id', prova.id).eq('user_id', userId)).catch((err) => ({ error: err }));
    if (error) return false;
  }
  const st = useAppStore.getState();
  st.setRaceEvents((st.raceEvents || []).map((e) => (e.id === prova.id ? { ...e, ...back, status: prova.status } : e)));
  for (const r of runs) {
    if (!demo) {
      const { error: e } = await Promise.resolve(supabase.from('runs').update({ race_id: r.race_id ?? null, details: r.details ?? null }).eq('id', r.id).eq('user_id', userId)).catch((err) => ({ error: err }));
      if (e) return false;
    }
    const now = useAppStore.getState();
    now.setRuns((now.runs || []).map((x) => (x.id === r.id ? { ...x, race_id: r.race_id ?? null, details: r.details ?? null } : x)));
  }
  return true;
}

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
      let anulado = false;
      const anular = async () => {
        anulado = true;
        if (deleteRuns) ids.forEach((id) => restoreHidden('run', id));
        if (await restoreRaceResult(antesProva, antesRuns, userId)) { showToast('Anulado.'); return; }
        // Fica até repor (revisão de ffd7d1f0): saía com o tempo, e o tempo oficial, a posição e o dorsal perdiam-se.
        showToast('Não consegui guardar. Tenta de novo.', { type: 'error', sticky: true, action: { label: 'Tentar de novo', onClick: anular } });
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
