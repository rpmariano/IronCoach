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
import { deleteRecordWithUndo } from '../../utils/recordDeletion';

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

export default function RaceRemoveDialog({ mode = 'prova', isOpen, race, runId = null, onClose, onCleared, onDeleted, keepScrollOnBack = false }) {
  const { runs, profile, session, coachPlans } = useAppStore();
  const { showToast } = useToast();
  const userId = session?.user?.id || profile?.id;
  const [runChoice, setRunChoice] = useState('delete');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (isOpen) { setRunChoice('delete'); setBusy(false); }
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
    const doClear = async () => {
      setBusy(true);
      const deleteRuns = runChoice === 'delete';
      const res = await clearRaceResult({ race, userId, deleteRuns, runId });
      setBusy(false);
      if (!res.ok) { showToast(res.message, 'error'); return; }
      showToast(deleteRuns ? 'Registo eliminado. A prova voltou a agendada.' : 'Resultado eliminado. A corrida ficou como treino.', 'success');
      onCleared?.({ deletedRuns: deleteRuns });
      onClose?.();
    };
    const label = resultRuns.length === 1 && runLabel(resultRuns[0]) ? ` (${runLabel(resultRuns[0])})` : '';
    const options = [
      { key: 'delete', title: `Eliminar a corrida${label}`, help: 'Sai do histórico e dos totais. Não se desfaz.' },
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
