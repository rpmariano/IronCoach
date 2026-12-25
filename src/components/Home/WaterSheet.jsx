import React, { useMemo, useState } from 'react';
import { Droplets, BellOff } from 'lucide-react';
import { useAppStore } from '../../store';
import { lisbonTodayISO } from '../../lib/utils';
import { Sheet } from '../shared/Sheet';
import { useToast } from '../shared/ToastProvider';
import { showUndoToast } from '../shared/undoToast';
import '../../styles/v2-agua.css';

/* Registar água — vive no FAB desde o redesenho 2026-09 (auditoria, achado
   7: a órbita do Início é só leitura). Três quantidades e o silêncio dos
   lembretes de hoje, que estava no antigo cartão de hidratação.

   O nível do dia vê-se numa linha de água por baixo do total. O copo que
   passa a meta é o único registo de água que não é igual aos outros: em vez
   do aviso "+250 ml" e de fechar logo, a linha enche até ao fim e a Carol
   diz uma frase — uma vez por dia, porque a meta só se passa uma vez.

   A persiana fechava-se sozinha 2,6 s depois. Desde 2026-09-21 espera pelo
   atleta («todas as mensagens que têm este caráter temporário devem deixar
   de o ter; quero que só desapareçam mediante ação do utilizador»): a frase
   dela é um botão e fecha no toque, tal como o "Fechar" da persiana. */
const AMOUNTS = [200, 250, 300];
/** Já não fecha nada — os testes usam-na como unidade de "tempo mais do que
 *  suficiente para a persiana ter fechado, se ainda fechasse sozinha". */
export const WATER_GOAL_MOMENT_MS = 2600;
const litres = (ml) => (Math.round((ml / 1000) * 10) / 10).toFixed(1).replace('.', ',');

export default function WaterSheet() {
  const { waterSheetOpen, setWaterSheetOpen, waterLogs, profile, addWaterLog, removeWaterLog, snoozeWaterReminder } = useAppStore();
  const { showToast } = useToast();
  const [busy, setBusy] = useState(false);
  // O copo que passou a meta (a linha gravada), para se poder anular ali mesmo.
  const [reached, setReached] = useState(null);
  const today = lisbonTodayISO();
  const total = useMemo(() => (waterLogs || []).filter((w) => w.date === today).reduce((s, w) => s + (w.amount_ml || 0), 0), [waterLogs, today]);
  const goal = Number(profile?.water_goal_ml) || 2000;
  const mutedToday = profile?.water_reminder_muted_date === today;

  if (!waterSheetOpen) return null;
  const close = () => {
    setReached(null);
    setWaterSheetOpen(false);
  };

  const log = async (ml) => {
    if (!profile?.id || busy) return;
    setBusy(true);
    const before = total;
    const row = await addWaterLog(ml, profile.id);
    setBusy(false);
    if (row) {
      // O copo que passa a meta: o momento, em vez do aviso.
      if (before < goal && before + ml >= goal) {
        setReached(row);
        return;
      }
      showUndoToast(showToast, `+${ml} ml de água`, () => removeWaterLog(row.id));
      close();
    } else {
      showToast('Não consegui registar a água. Tenta outra vez.', 'error');
    }
  };

  const anularMeta = async () => {
    if (busy) return;
    setBusy(true);
    const ok = await removeWaterLog(reached.id);
    setBusy(false);
    if (ok) setReached(null);
    else showToast('Não consegui anular. Tenta outra vez.', 'error');
  };
  const silenciar = async () => {
    if (!(await snoozeWaterReminder(profile.id, 'today'))) {
      showToast('Não consegui silenciar os lembretes. Tenta outra vez.', 'error');
      return;
    }
    showUndoToast(showToast, 'Lembretes de água silenciados por hoje.', () => snoozeWaterReminder(profile.id, 'off'));
  };

  /* Design v2 (2026-12-07): a folha plana (v2-agua.css), o total em .v2-num, a linha lisa na cor
     da água, as quantidades em fichas neutras e a meta passada na linha da Carol. */
  return (
    <Sheet
      eyebrow="Registar água"
      eyebrowTone="v2-ink2"
      title={(
        <span className="v2-agua-total">
          <b className="v2-num">{litres(total)}</b>
          <span>/ {litres(goal)} L hoje</span>
        </span>
      )}
      onClose={close}
      keepScrollOnBack
      testId="water-sheet"
    >
      {/* A linha de água do dia. */}
      <div
        role="progressbar"
        aria-label="Água de hoje"
        aria-valuemin={0}
        aria-valuemax={goal}
        aria-valuenow={Math.min(total, goal)}
        className="v2-agua-bar"
      >
        {/* scaleX, não width: anima no compositor, sem recalcular o layout. */}
        <i style={{ transform: `scaleX(${Math.min(1, total / goal)})` }} />
      </div>

      {reached ? (
        <>
        <button
          type="button"
          data-testid="water-goal-reached"
          onClick={close}
          className="v2-agua-goal water-goal-moment"
        >
          <i aria-hidden="true" />
          <span>
            <span className="v2-agua-goal-t"><span className="v2-who">Carol.</span> A água de hoje está feita.</span>
            <span className="v2-agua-goal-s">{litres(total)} L. O resto do dia é só manter.</span>
          </span>
        </button>
        <button type="button" disabled={busy} onClick={anularMeta} className="v2-agua-quiet">Anular este copo</button>
        </>
      ) : (
      <div className="v2-agua-amounts">
        {AMOUNTS.map((ml) => (
          <button key={ml} type="button" disabled={busy} onClick={() => log(ml)} className="v2-agua-chip">
            <Droplets size={16} aria-hidden="true" /> <b className="v2-num">+{ml}</b> ml
          </button>
        ))}
      </div>
      )}
      <button
        type="button"
        disabled={mutedToday || !profile?.id}
        onClick={silenciar}
        className="v2-agua-quiet"
      >
        <BellOff size={16} aria-hidden="true" /> {mutedToday ? 'Lembretes silenciados hoje' : 'Silenciar lembretes hoje'}
      </button>
    </Sheet>
  );
}
