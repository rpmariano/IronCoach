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
import { raceHasResult, raceResultRuns, clearRaceResult, RESULT_CLEARED_PATCH } from '../../utils/raceResultClear';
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

/* O «Anular» do «Eliminar registo» (21.ª crítica, n.º 27): a prova volta ao estado e ao balanço de antes, e as
   corridas à ligação e aos detalhes de antes.
   Só por cima do que o eliminar deixou (revisão de 896a747d, bloqueador), com a condição no próprio update, sem ler
   antes: a prova só se repõe se ainda estiver «agendada» (como o eliminar a deixa sempre, RESULT_CLEARED_PATCH; o
   balanço que a Carol escreve depois não conta), e cada corrida só se ela ainda estiver sem prova. Comparar valores
   falhava: o balanço chegava depois e o «Anular» desistia, e a mesma hora vinha com outro formato.
   - Cada parte reposta fica marcada (`feito`) e não se repete no «Tentar de novo».
   - Zero linhas na prova: lê-se uma vez. Com o resultado que íamos repor, a resposta perdeu-se: conta como reposta.
     Com outro, pára tudo.
   - Antes de ligar as corridas, pára se outra corrida já estiver ligada a esta prova (registou-se de novo).
   - Zero linhas numa corrida: ligada a esta prova, a resposta perdeu-se; sem existir e com «Eliminar a corrida»,
     volta a ser criada; outra coisa pára tudo.
   Cada passo gravado passa logo ao ecrã (revisão de ffd7d1f0). Devolve 'ok', 'falhou' (repetir) ou 'mudou'. */
const gravar = (q) => Promise.resolve(q).catch((err) => ({ data: null, error: err }));

async function restoreRaceResult({ prova, runs, userId, deleteRuns, feito }) {
  const demo = userId === 'demo-user';
  const back = { status: prova.status ?? 'concluida', coach_balance: prova.coach_balance ?? null, coach_balance_at: prova.coach_balance_at ?? null };
  const runAntes = (r) => ({ race_id: r.race_id ?? null, details: r.details ?? null });
  const ids = runs.map((r) => r.id);
  /* Antes de gravar a prova (revisão de af5f4e2f, 5): registada de novo com outra corrida, a prova ficava concluída com
     o balanço antigo e a corrida de outra. */
  const porLigar = runs.filter((r) => !feito.runs.has(r.id));
  if (porLigar.length && !demo && porLigar.some((r) => r.race_id === prova.id)) {
    const outras = await gravar(supabase.from('runs').select('id').eq('race_id', prova.id).eq('user_id', userId));
    if (outras.error) return 'falhou';
    if ((outras.data || []).some((r) => !ids.includes(r.id))) return 'mudou';
  }
  if (!feito.prova) {
    let gravada = back;
    if (!demo) {
      const { data, error } = await gravar(supabase.from('race_events').update(back).eq('id', prova.id).eq('user_id', userId).eq('status', RESULT_CLEARED_PATCH.status).select('id'));
      if (error) return 'falhou';
      if (!(data || []).length) {
        const lida = await gravar(supabase.from('race_events').select('status, coach_balance, coach_balance_at').eq('id', prova.id).eq('user_id', userId).maybeSingle());
        if (lida.error) return 'falhou';
        const e = lida.data;
        // Sem a hora do balanço na conta: o servidor devolve-a noutro formato (revisão de 896a747d, 2).
        if (!e || e.status !== back.status || (e.coach_balance ?? null) !== back.coach_balance) return 'mudou';
        gravada = { status: e.status, coach_balance: e.coach_balance ?? null, coach_balance_at: e.coach_balance_at ?? null };
      }
    }
    feito.prova = true;
    // Outra conta entretanto: o ecrã já não é desta (revisão de af5f4e2f, 6).
    if (contaAtual() !== userId) return 'mudou';
    const st = useAppStore.getState();
    st.setRaceEvents((st.raceEvents || []).map((e) => (e.id === prova.id ? { ...e, ...gravada } : e)));
  }
  for (const r of porLigar) {
    let antes = runAntes(r);
    if (!demo) {
      const { data, error } = await gravar(supabase.from('runs').update(antes).eq('id', r.id).eq('user_id', userId).is('race_id', null).select('id'));
      if (error) return 'falhou';
      if (!(data || []).length) {
        const lida = await gravar(supabase.from('runs').select('id, race_id, details').eq('id', r.id).eq('user_id', userId).maybeSingle());
        if (lida.error) return 'falhou';
        if (!lida.data && deleteRuns) {
          // Já eliminada no servidor: volta a ser criada, como estava.
          const { error: e2 } = await gravar(supabase.from('runs').insert({ ...r }).select('id'));
          if (e2) return 'falhou';
        } else if (!lida.data || (lida.data.race_id ?? null) !== antes.race_id) {
          return 'mudou';
        } else antes = { race_id: lida.data.race_id ?? null, details: lida.data.details ?? null }; // o que lá está (ligada noutro telemóvel)
      }
    }
    feito.runs.add(r.id);
    if (contaAtual() !== userId) return 'mudou';
    const now = useAppStore.getState();
    const existe = (now.runs || []).some((x) => x.id === r.id);
    now.setRuns(existe ? (now.runs || []).map((x) => (x.id === r.id ? { ...x, ...antes } : x)) : [...(now.runs || []), { ...r }]);
  }
  return 'ok';
}

/* Quando pára porque outra coisa mudou, hoje sai calado. A frase pedida ao Rui («O resultado mudou entretanto. Não
   repus o antigo.») entra aqui quando for aprovada. */
const TEXTO_MUDOU = null;

// O que se compara para saber se houve uma gravação na prova: tudo menos o balanço, que a Carol escreve sozinha.
const semBalanco = (e) => { if (!e) return e; const { coach_balance: _b, coach_balance_at: _a, ...resto } = e; return resto; };
const mudouLinha = (a, b) => JSON.stringify(a ?? null) !== JSON.stringify(b ?? null);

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
      let anulado = false;
      let emCurso = false;
      const feito = { prova: false, runs: new Set() }; // o que já se repôs: não se repete
      let aviso = null; // { fechar, desligar } do «Tentar de novo» fixo
      const largarAviso = () => { if (!aviso) return; const a = aviso; aviso = null; a.desligar(); a.fechar?.(); };
      const anular = async () => {
        anulado = true;
        largarAviso();
        // Dois toques: o segundo não repete o que o primeiro está a gravar.
        if (emCurso) return;
        // Outra conta (ou nenhuma): nada se grava, nada se diz (como em recordDeletion).
        if (contaAtual() !== userId) return;
        emCurso = true;
        if (deleteRuns) ids.forEach((id) => restoreHidden('run', id));
        let r;
        try {
          r = await restoreRaceResult({ prova: antesProva, runs: antesRuns, userId, deleteRuns, feito });
        } finally {
          emCurso = false;
        }
        if (contaAtual() !== userId) return;
        if (r === 'ok') { showToast('Anulado.'); return; }
        if (r === 'mudou') { if (TEXTO_MUDOU) showToast(TEXTO_MUDOU); return; }
        // Fica até repor (revisão de ffd7d1f0): saía com o tempo, e o tempo oficial, a posição e o dorsal perdiam-se.
        /* Nunca por cima de um registo de corrida aberto; o hub da prova também põe openCreationMode, com 'race' (revisões
           de af5f4e2f e 0c147335): a corrida grava-se antes de a análise acabar e o
           store só muda no fim; tocar-lhe nesse intervalo gravava o antigo por cima. */
        if (useAppStore.getState().openCreationMode === 'run') return;
        const fechar = showToast('Não consegui guardar. Tenta de novo.', { type: 'error', sticky: true, action: { label: 'Tentar de novo', onClick: anular } });
        /* Sai com qualquer gravação na prova ou numa corrida dela, com outra conta e sem sessão, pelo acontecimento e
           não por comparar com o de antes (revisão de 896a747d). O balanço que chega não é uma gravação da pessoa. */
        const minhas = new Set(ids);
        const daProva = (s) => (s.runs || []).filter((x) => x.race_id === race.id || minhas.has(x.id));
        let antesS = useAppStore.getState();
        const desligar = useAppStore.subscribe((s) => {
          const p = antesS;
          antesS = s;
          if ((s.session?.user?.id || s.profile?.id || null) !== userId) { largarAviso(); return; }
          if (s.openCreationMode === 'run') { largarAviso(); return; }
          const eAgora = (s.raceEvents || []).find((x) => x.id === race.id);
          const eAntes = (p.raceEvents || []).find((x) => x.id === race.id);
          if (eAgora !== eAntes && mudouLinha(semBalanco(eAgora), semBalanco(eAntes))) { largarAviso(); return; }
          if (s.runs !== p.runs) {
            const antesPorId = new Map(daProva(p).map((x) => [x.id, x]));
            const agora = daProva(s);
            if (agora.length !== antesPorId.size || agora.some((x) => mudouLinha(antesPorId.get(x.id), x))) largarAviso();
          }
        });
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
              <legend>O que eliminar?</legend>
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
