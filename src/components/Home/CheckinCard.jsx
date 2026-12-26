import React, { useEffect, useMemo, useState } from 'react';
import { HeartPulse, ChevronRight, Pencil } from 'lucide-react';
import { useAppStore } from '../../store';
import { todayISO } from '../../lib/utils';
import GlassCard from '../shared/GlassCard';
import { Sheet } from '../shared/Sheet';
import { useToast } from '../shared/ToastProvider';
import { canTrackCycle, readCheckinReason, scaleLabel, summarizeCheckin, todaysCheckin } from '../../utils/checkin';
import { checkinReply } from '../../utils/checkinReply';
import { checkinDay, lisbonParts, raceToday, acordouParaAProva } from '../../utils/carolWelcome';
import CoachAvatar from '../Coach/CoachAvatar';
import { useDesignV2 } from '../../utils/designV2';
import { haptic } from '../../utils/haptics';
import { scopedDraftKey } from '../../utils/draftScope';

/* O check-in diário (specs/carol-omnisciencia-omnipresenca.md, Fase 2). Vive
   em "Como estou", por cima da órbita: é a parte do "como estou" que só o
   atleta sabe. Dez segundos — três escalas de 1 a 5, a dor de 0 a 10 com o
   local, e o ciclo só para quem se aplica e só depois de aceitar.

   A Carol lê isto no chat, no cartão diário e nas análises dos registos. Uma
   dor ≥ 4 ou sono mau persistente chama-a pelo canal da intervenção (ver
   saveDailyCheckin no store).

   Feito o check-in, quem responde é ela (utils/checkinReply.js): uma frase
   sobre o que o atleta disse, que fica no cartão o resto do dia, com o
   resumo por baixo — em vez de um "Check-in guardado" que ninguém lê. Acabado
   de gravar, ela respira e a frase entra; ao voltar mais tarde, está só lá. */
export default function CheckinCard() {
  const dailyCheckins = useAppStore((s) => s.dailyCheckins);
  const [open, setOpen] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  // Pedido das boas-vindas da manhã ("Fazer o check-in"): abre a persiana
  // uma vez e limpa o pedido, para não voltar a abrir ao regressar ao Início.
  const checkinRequested = useAppStore((s) => s.checkinRequested);
  useEffect(() => {
    if (!checkinRequested) return;
    setOpen(true);
    useAppStore.getState().clearCheckinRequest();
  }, [checkinRequested]);
  const today = todayISO();
  const checkin = todaysCheckin(dailyCheckins, today);
  /* Gravado o primeiro check-in, o botão que abriu a folha dá lugar ao cartão: o foco ia ao body
     (18.ª crítica, P2). Fechada a folha, se o foco se perdeu, vai ao botão que está agora no lugar. */
  const fechar = () => {
    setOpen(false);
    setTimeout(() => {
      const a = document.activeElement;
      if (a && a !== document.body && a.isConnected) return;
      (document.querySelector('[data-testid="checkin-edit"]') || document.querySelector('[data-testid="checkin-card"]'))?.focus();
    }, 50);
  };
  // A resposta dela sabe o que o dia é — descanso, prova, treino por fazer —
  // tal como as boas-vindas (pedido 2026-09-26).
  const coachPlans = useAppStore((s) => s.coachPlans);
  const coachPlanItems = useAppStore((s) => s.coachPlanItems);
  const raceEvents = useAppStore((s) => s.raceEvents);
  // E o que ela sabe da vida dele — uma cirurgia, uma lesão (utils/carolVida.js).
  const coachNotes = useAppStore((s) => s.coachNotes);
  const dia = useMemo(() => checkinDay(today, { coachPlans, coachPlanItems, raceEvents, coachNotes }), [today, coachPlans, coachPlanItems, raceEvents, coachNotes]);
  // "Quero falar contigo sobre ela" só com o assunto da dor por abrir.
  const interventionStatus = useAppStore((s) => s.profile?.coach_intervention_status ?? null);
  const interventionReason = useAppStore((s) => s.profile?.coach_intervention_reason ?? null);
  const conversaSobreADor = (interventionStatus === 'needed' || interventionStatus === 'in_progress')
    && !!readCheckinReason(interventionReason)?.dor;
  /* A resposta no dia da prova muda com a partida (antes / depois): lê-se a hora ao voltar à app e ao
     abrir ou fechar a folha (19.ª crítica). Ficava a de quando o cartão se desenhou. */
  const [agoraMs, setAgoraMs] = useState(() => Date.now());
  useEffect(() => { setAgoraMs(Date.now()); }, [open]);
  useEffect(() => {
    const onVisibility = () => { if (document.visibilityState === 'visible') setAgoraMs(Date.now()); };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);
  const reply = useMemo(() => checkinReply(dailyCheckins, today, dia, { conversaSobreADor, agora: new Date(agoraMs) }), [dailyCheckins, today, dia, conversaSobreADor, agoraMs]);
  // Depois da meia-noite e antes das 5h, a noite ainda não acabou: "Como
  // acordaste hoje?" ao lado de "Ainda acordado?" das boas-vindas era a
  // mesma fronteira da meia-noite que as boas-vindas tinham. Menos para quem
  // já acordou para a prova — a mesma regra que as boas-vindas usam.
  const lisboa = lisbonParts();
  const madrugada = lisboa.hour < 5 && !acordouParaAProva(raceToday(raceEvents, lisboa.date));
  /* No v2, no dia da prova, depois das 18h já não se pergunta «Como acordaste hoje?» (3.ª crítica,
     2026-11-30): o dia foi a prova. Feito, o check-in continua à vista. */
  const v2 = useDesignV2();
  const semPergunta = v2 && !checkin && lisboa.hour >= 18 && !!raceToday(raceEvents, lisboa.date);

  return (
    <>
      {checkin ? (
        <GlassCard padding="12px 14px 12px 16px" data-testid="checkin-card-done">
          <div className="flex items-start gap-3">
            <CoachAvatar key={justSaved ? 'acabado' : 'antes'} size={44} mood={reply?.mood} breathing={justSaved} style={{ marginTop: 1 }} />
            <div className="flex-1 min-w-0">
              <p
                key={reply?.text}
                data-testid="checkin-reply"
                data-tone={reply?.tone}
                className={`text-[13px] font-bold leading-[1.45]${justSaved ? ' checkin-reply' : ''}`}
                style={{ color: 'var(--text-1)', textWrap: 'pretty' }}
              >
                {reply?.text}
              </p>
              <p className="text-[11.5px] leading-[1.45] mt-1" style={{ color: reply?.tone === 'warn' ? 'var(--warn)' : 'var(--text-4)' }}>{summarizeCheckin(checkin)}</p>
            </div>
            <button type="button" onClick={() => setOpen(true)} aria-label="Editar o check-in de hoje" data-testid="checkin-edit" className="v2-act is-icon shrink-0">
              <Pencil size={18} aria-hidden="true" />
            </button>
          </div>
        </GlassCard>
      ) : semPergunta ? null : (
        <button type="button" onClick={() => setOpen(true)} data-testid="checkin-card" className="v2-row is-solo">
          <HeartPulse style={{ color: 'var(--coach)' }} aria-hidden="true" />
          <span className="v2-row-m">
            <span className="v2-row-t">{madrugada ? 'Quando acordares, diz-me como dormiste.' : 'Como acordaste hoje?'}</span>
            {/* "E eu ajusto o dia" prometia o que o check-in não faz: o treino
                do plano não muda com ele, muda o que ela diz do dia (revisão
                de 2026-09-26). */}
            <span className="v2-row-s">Sono, energia, stress e dores. Dez segundos, e digo-te como fica o dia.</span>
          </span>
          <ChevronRight aria-hidden="true" />
        </button>
      )}
      {open && <CheckinSheet initial={checkin} onClose={fechar} onSaved={() => setJustSaved(true)} />}
    </>
  );
}

const SCALES = [
  { field: 'sleep', label: 'Como dormiste?' },
  { field: 'energy', label: 'Como está a energia?' },
  { field: 'stress', label: 'E o stress?' },
];

function ScaleRow({ field, label, value, onChange }) {
  const selected = scaleLabel(field, value);
  return (
    <fieldset className="mt-3.5">
      <legend className="flex items-baseline justify-between w-full text-[12.5px] font-bold" style={{ color: 'var(--text-2)' }}>
        <span>{label}</span>
        <span className="text-[11.5px] font-semibold" style={{ color: selected ? 'var(--coach)' : 'var(--text-4)' }} aria-live="polite">{selected || 'escolhe de 1 a 5'}</span>
      </legend>
      <div className="grid grid-cols-5 gap-1.5 mt-2">
        {[1, 2, 3, 4, 5].map((n) => {
          const on = value === n;
          return (
            <button
              key={n}
              type="button"
              aria-pressed={on}
              aria-label={`${label} ${n} de 5: ${scaleLabel(field, n)}`}
              onClick={() => onChange(n)}
              className="v2-btn is-quiet is-sm v2-num"
            >
              {n}
            </button>
          );
        })}
      </div>
      {/* O que é o 1 e o que é o 5 (9.ª crítica, P2): no stress, 5 é o pior; no sono, o melhor. Para o
          leitor de ecrã, cada botão já diz a palavra. */}
      <div className="flex justify-between gap-2 mt-1 text-[12px]" style={{ color: 'var(--text-3)' }} aria-hidden="true" data-testid={`checkin-ends-${field}`}>
        <span>{`1 ${scaleLabel(field, 1).toLowerCase()}`}</span>
        <span>{`5 ${scaleLabel(field, 5).toLowerCase()}`}</span>
      </div>
    </fieldset>
  );
}

/* O rascunho do check-in de hoje (19.ª crítica, P2): fechar a folha com escolhas por guardar, por exemplo
   depois de uma falha, perdia-as. Fica por pessoa e por dia; sai ao guardar. */
/* Com a conta no sítio que o draftScope reconhece («ironcoach:u:<id>:…», revisão da 19.ª, grave 1): sem
   isso, a limpeza do arranque tomava-o por um rascunho antigo e apagava com ele as fotos de todos os
   rascunhos. Sem sessão (demo), a chave de sempre. */
export const checkinDraftKey = (userId, day = todayISO()) => scopedDraftKey(`ironcoach:checkin-rascunho:${day}`, userId);
const readCheckinDraft = (key) => {
  try { const v = JSON.parse(window.localStorage.getItem(key) || 'null'); return v && typeof v === 'object' ? v : null; } catch { return null; }
};

export function CheckinSheet({ initial = null, onClose, onSaved }) {
  const { profile, saveDailyCheckin, setCycleConsent, deleteAllCheckins, dailyCheckins } = useAppStore();
  const { showToast } = useToast();
  // O dia de quando a folha abriu (revisão da 19.ª): aberta à meia-noite, passava a escrever na chave do dia novo.
  const [diaAberto] = useState(() => todayISO());
  const draftKey = checkinDraftKey(profile?.id, diaAberto);
  const [base] = useState(() => ({
    sleep: initial?.sleep ?? null,
    energy: initial?.energy ?? null,
    stress: initial?.stress ?? null,
    pain: initial?.pain ?? 0,
    pain_location: initial?.pain_location ?? '',
    period_today: initial?.period_today ?? null,
  }));
  const [values, setValues] = useState(() => ({ ...base, ...(readCheckinDraft(draftKey) || {}) }));
  useEffect(() => {
    try {
      if (JSON.stringify(values) === JSON.stringify(base)) window.localStorage.removeItem(draftKey);
      else window.localStorage.setItem(draftKey, JSON.stringify(values));
    } catch { /* sem armazenamento: fica só na folha */ }
  }, [values, base, draftKey]);
  // A falha do ciclo diz-se dentro da folha (19.ª crítica, P2): o toast tapava «Aceito registar» e «Mais tarde».
  const [consentError, setConsentError] = useState('');
  const [busy, setBusy] = useState(false);
  // A falha diz-se dentro da folha, junto ao «Guardar» (17.ª crítica, P2): o toast tapava o «Onde?».
  const [saveError, setSaveError] = useState('');
  const v2 = useDesignV2();
  const [consentOpen, setConsentOpen] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(false);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const set = (field) => (v) => setValues((s) => ({ ...s, [field]: v }));
  /* Cada botão que se troca por outro bloco levava o foco ao body (18.ª crítica, P2): vai para o
     botão que fica no lugar dele. */
  const focar = (key) => setTimeout(() => document.querySelector(`[data-checkin-foco="${key}"]`)?.focus(), 0);

  const showCycle = canTrackCycle(profile);
  const hasConsent = !!profile?.cycle_tracking_consent_at;
  const ready = values.sleep && values.energy && values.stress;
  // Só o que falta (19.ª crítica, P3): com o sono escolhido, dizia na mesma «o sono, a energia e o stress».
  const missingLabel = (() => {
    const falta = [['sleep', 'o sono'], ['energy', 'a energia'], ['stress', 'o stress']].filter(([k]) => !values[k]).map(([, t]) => t);
    return `Falta escolher ${falta.length > 1 ? `${falta.slice(0, -1).join(', ')} e ${falta[falta.length - 1]}` : falta[0]}`;
  })();

  // O alarme do check-in abre a intervenção; o Coach trata-a como
  // 'proactive_intervention' (com o motivo que o store gravou).
  const falarComACarol = () => {
    const s = useAppStore.getState();
    s.setCoachIntent({ kind: 'proactive_intervention', reason: s.profile?.coach_intervention_reason || null });
    if (s.setActiveTab('coach') === false) s.setCoachIntent(null);
  };

  const save = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setSaveError('');
    const { ok, opened } = await saveDailyCheckin(values);
    setBusy(false);
    if (!ok) { setSaveError('Não consegui guardar o check-in. Tenta outra vez.'); return; }
    try { window.localStorage.removeItem(draftKey); } catch { /* sem armazenamento */ }
    haptic('success');
    // A confirmação é a resposta dela no cartão; o aviso só fica para quando
    // o check-in abre mesmo uma conversa — com outra já pendente, não abre.
    // A ação leva ao chat com a origem (2026-10-05): o toast só avisava, e a
    // conversa prometida ficava a um separador de distância. Mesmo padrão dos
    // botões da Carol (useCarolNotices.openCoach): coachIntent primeiro,
    // separador depois, e o intent desfaz-se se a mudança for travada.
    // No v2 o Início já põe o assunto no aviso do topo, com o «Falar com a Carol» dele: um só aviso
    // de dor (17.ª crítica, P2), sem o toast por cima.
    if (opened && !v2) {
      showToast('Guardado. Quero falar contigo sobre isto.', {
        type: 'coach',
        action: { label: 'Falar com a Carol', onClick: falarComACarol },
      });
    }
    onSaved?.();
    onClose();
  };

  const toggleConsent = async (on) => {
    setConsentError('');
    const done = await setCycleConsent(on);
    if (!done) { setConsentError('Não consegui guardar a tua escolha. Tenta outra vez.'); return; }
    setConsentOpen(false);
    setConfirmRevoke(false);
    if (!on) setValues((s) => ({ ...s, period_today: null }));
    focar(on ? 'ciclo-sim' : 'ciclo-abrir');
    showToast(on ? 'Ciclo ligado.' : 'Ciclo desligado. Eliminei os dias que tinhas marcado.');
  };

  const deleteAll = async () => {
    const done = await deleteAllCheckins();
    if (!done) { showToast('Não consegui eliminar os check-ins. Tenta outra vez.', 'error'); return; }
    // O rascunho do dia também tem dados de saúde (revisão da 19.ª): sai com eles.
    // Só os desta conta (revisão 2 da 19.ª): no mesmo telemóvel, os de outra conta não são dele.
    const prefixo = checkinDraftKey(profile?.id, '');
    try {
      Object.keys(window.localStorage).filter((k) => k.startsWith(prefixo)).forEach((k) => window.localStorage.removeItem(k));
    } catch { /* storage bloqueado */ }
    showToast('Eliminei todos os teus check-ins.');
    onClose();
  };

  return (
    <Sheet eyebrow="Check-in" eyebrowTone="coach" title="Como estás hoje?" onClose={onClose} testId="checkin-sheet" maxHeight="88dvh">
      {SCALES.map((s) => (
        <ScaleRow key={s.field} field={s.field} label={s.label} value={values[s.field]} onChange={set(s.field)} />
      ))}

      <div className="mt-4">
        <div className="flex items-baseline justify-between">
          <label htmlFor="checkin-pain" className="text-[12.5px] font-bold" style={{ color: 'var(--text-2)' }}>Dores?</label>
          <span className="text-[11.5px] font-semibold" style={{ color: values.pain >= 4 ? 'var(--warn)' : 'var(--text-4)' }} aria-live="polite">
            {values.pain === 0 ? 'nenhuma' : `${values.pain} de 10`}
          </span>
        </div>
        <input
          id="checkin-pain"
          type="range"
          min={0}
          max={10}
          step={1}
          value={values.pain}
          onChange={(e) => set('pain')(Number(e.target.value))}
          aria-valuetext={values.pain === 0 ? 'Sem dor' : `Dor ${values.pain} de 10`}
          className="w-full mt-2 min-h-[44px]"
          style={{ accentColor: values.pain >= 4 ? 'var(--warn)' : 'var(--coach)' }}
        />
        <div className="flex justify-between text-[11px]" style={{ color: 'var(--text-4)' }} aria-hidden="true">
          <span>0 · sem dor</span><span>10 · a pior possível</span>
        </div>
        {values.pain > 0 && (
          <div className="mt-3">
            <label htmlFor="checkin-pain-where" className="block text-[12px] font-bold" style={{ color: 'var(--text-3)' }}>Onde?</label>
            <input
              id="checkin-pain-where"
              type="text"
              maxLength={80}
              value={values.pain_location}
              onChange={(e) => set('pain_location')(e.target.value)}
              placeholder="ex.: gémeo direito, canela, joelho"
              className="w-full mt-1.5 min-h-[44px] px-3 rounded-[11px] text-[16px]"
              style={{ background: 'var(--surface-well)', border: '1px solid var(--border-well)', color: 'var(--text-1)' }}
            />
          </div>
        )}
      </div>

      {showCycle && (
        <div className="mt-4 pt-3.5" style={{ borderTop: '1px solid rgba(255,255,255,.09)' }}>
          {consentError && <p role="alert" className="mb-2 text-[13px] font-semibold" style={{ color: 'var(--danger)' }} data-testid="checkin-cycle-error">{consentError}</p>}
          {hasConsent ? (
            <fieldset>
              <legend className="text-[12.5px] font-bold" style={{ color: 'var(--text-2)' }}>Estás menstruada hoje?</legend>
              <div className="grid grid-cols-2 gap-1.5 mt-2">
                {[{ v: true, t: 'Sim' }, { v: false, t: 'Não' }].map(({ v, t }) => {
                  const on = values.period_today === v;
                  return (
                    <button key={t} type="button" aria-pressed={on} data-checkin-foco={v ? 'ciclo-sim' : undefined} onClick={() => set('period_today')(on ? null : v)} className="v2-btn is-quiet is-sm">
                      {t}
                    </button>
                  );
                })}
              </div>
              {confirmRevoke ? (
                <div className="mt-2.5" data-testid="checkin-cycle-revoke">
                  <p className="text-[12px] leading-[1.5]" style={{ color: 'var(--text-3)' }}>
                    Deixo de perguntar pelo ciclo e elimino todos os dias que marcaste. Não dá para desfazer.
                  </p>
                  <div className="grid grid-cols-2 gap-1.5 mt-2">
                    <button type="button" onClick={() => toggleConsent(false)} className="v2-btn is-danger-quiet is-sm">
                      Eliminar e desligar
                    </button>
                    <button type="button" data-checkin-foco="ciclo-manter" onClick={() => { setConfirmRevoke(false); focar('ciclo-deixar'); }} className="v2-btn is-quiet is-sm">
                      Manter
                    </button>
                  </div>
                </div>
              ) : (
                <button type="button" data-checkin-foco="ciclo-deixar" onClick={() => { setConfirmRevoke(true); focar('ciclo-manter'); }} className="v2-link">
                  Deixar de registar o ciclo
                </button>
              )}
            </fieldset>
          ) : consentOpen ? (
            <div data-testid="checkin-cycle-consent">
              <p className="text-[12.5px] leading-[1.55]" style={{ color: 'var(--text-3)' }}>
                Registar os dias de menstruação ajuda-me a apanhar um sinal de que estás a comer pouco para o que treinas (défice energético, RED-S). Fica guardado na tua conta e só serve para eu te acompanhar: entra nas minhas análises, que são feitas por um modelo de IA. Podes desligar aqui a qualquer momento, e apago os dias que tiveres marcado.
              </p>
              <div className="grid grid-cols-2 gap-1.5 mt-2.5">
                <button type="button" data-checkin-foco="ciclo-aceito" onClick={() => toggleConsent(true)} className="v2-btn is-coach is-sm">
                  Aceito registar
                </button>
                {/* "Mais tarde" (era "Agora não", 2026-10-05): só fecha a
                    explicação, não grava nada — o convite continua no cartão.
                    Na convenção dos botões da Carol, "Agora não" é "até
                    amanhã", e aqui não há prazo nenhum. */}
                <button type="button" onClick={() => { setConsentOpen(false); focar('ciclo-abrir'); }} className="v2-btn is-quiet is-sm">
                  Mais tarde
                </button>
              </div>
            </div>
          ) : (
            <button type="button" data-checkin-foco="ciclo-abrir" onClick={() => { setConsentOpen(true); focar('ciclo-aceito'); }} className="v2-act">
              Registar também o ciclo menstrual (opcional)
            </button>
          )}
        </div>
      )}

      {saveError && <p role="alert" className="mt-4 text-[13px] font-semibold" style={{ color: 'var(--danger)' }} data-testid="checkin-save-error">{saveError}</p>}
      {/* aria-disabled e não disabled (18.ª crítica, P2): um botão desativado perde o foco, que caía no
          body durante o envio e depois de uma falha. O save já não faz nada sem as três escalas. */}
      {/* A instrução fora do botão esbatido (19.ª crítica, contraste): dentro dele tinha 2,25 a 3,60:1. */}
      {!ready && !busy && (
        <p id="checkin-falta" className="mt-5 text-[13px] font-semibold" style={{ color: 'var(--v2-ink2)' }} data-testid="checkin-falta">{missingLabel}.</p>
      )}
      <button
        type="button"
        aria-disabled={!ready || busy}
        aria-describedby={!ready && !busy ? 'checkin-falta' : undefined}
        onClick={save}
        className={`v2-btn is-coach ${!ready && !busy ? 'mt-2' : 'mt-5'}`}
      >
        {busy ? 'A guardar…' : 'Guardar'}
      </button>

      {(dailyCheckins || []).length > 0 && (
        <div className="mt-4 pt-3 text-center" style={{ borderTop: '1px solid rgba(255,255,255,.09)' }}>
          {confirmDeleteAll ? (
            <div data-testid="checkin-delete-all">
              <p className="text-[12px] leading-[1.5]" style={{ color: 'var(--text-3)' }}>
                {dailyCheckins.length === 1 ? 'Elimino o check-in que tens guardado' : `Elimino os ${dailyCheckins.length} check-ins que tens guardados`}, com o ciclo incluído. Não dá para desfazer.
              </p>
              <div className="grid grid-cols-2 gap-1.5 mt-2">
                <button type="button" onClick={deleteAll} className="v2-btn is-danger-quiet is-sm">
                  Eliminar tudo
                </button>
                <button type="button" data-checkin-foco="apagar-manter" onClick={() => { setConfirmDeleteAll(false); focar('apagar-abrir'); }} className="v2-btn is-quiet is-sm">
                  Manter
                </button>
              </div>
            </div>
          ) : (
            <button type="button" data-checkin-foco="apagar-abrir" onClick={() => { setConfirmDeleteAll(true); focar('apagar-manter'); }} className="v2-link">
              Eliminar todos os meus check-ins
            </button>
          )}
        </div>
      )}
    </Sheet>
  );
}
