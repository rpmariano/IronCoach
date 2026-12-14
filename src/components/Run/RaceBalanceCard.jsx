import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import CoachAvatar from '../Coach/CoachAvatar';
import { inferMoodFromText } from '@formulas/carolMood.ts';
import { useAppStore } from '../../store';
import { CarolTalkButton, CAROL_SECONDARY_CLASS, CAROL_SECONDARY_STYLE } from '../shared/CarolActions';
import { existingRaceBalance, requestRaceBalance, balanceAlreadyGivenInChat, balanceParagraphs, raceBalanceFingerprintFor } from '../../utils/raceBalance';

const FALHOU = 'Não consegui ler a prova agora. Tenta outra vez.';

/* O balanço da Carol no hub da prova (pedido 2026-09-13). Com a corrida
   registada, pede-se o balanço completo ao coach-chat à primeira abertura e
   fica guardado na prova; a linha de números da régua única fica por baixo,
   mais discreta. As sugestões do "perto" ("Sim, para a próxima quero
   melhor") levam ao chat com a resposta já enviada — é lá que se decide o
   que muda no treino. */
export default function RaceBalanceCard({ race, run, runs = [], profile = {}, numbersLine, onLeave, onSaved, v2 = false }) {
  const { raceEvents } = useAppStore();
  // O que conta para o balanço agora (tempo, distância, objetivo, tipo — regra
  // do Rui, 2026-11-15): um balanço feito com outra coisa refaz-se.
  const fingerprint = run ? raceBalanceFingerprintFor({ race, run, runs, raceEvents, profile }) : null;
  const [balance, setBalance] = useState(() => existingRaceBalance(race, run?.id, fingerprint));
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const requestedRef = useRef(null);
  const verifiedRef = useRef(null);

  // A coluna pode chegar depois (recarga da prova) — é ela que manda, a não
  // ser que a cópia local diga que foi feita com outra versão da prova.
  useEffect(() => {
    if (race?.coach_balance && race.coach_balance !== balance?.text && existingRaceBalance(race, run?.id, fingerprint)) {
      setBalance({ text: race.coach_balance, suggestions: balance?.suggestions || [], fingerprint: balance?.fingerprint ?? null });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [race?.coach_balance]);

  // A prova mudou depois deste balanço: sai, e o efeito de baixo pede outro.
  useEffect(() => {
    if (balance?.fingerprint && fingerprint && balance.fingerprint !== fingerprint) setBalance(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fingerprint]);

  // Um balanço sem impressão digital (de antes da regra, ou de outro
  // dispositivo) mostra-se logo e confirma-se uma vez, em silêncio: se nada
  // mudou, o servidor devolve o mesmo sem chamar o Gemini; se já não o tem
  // (ou a prova mudou), refá-lo — e o novo substitui o que está à vista.
  useEffect(() => {
    if (!run || !race?.id || !balance || balance.fingerprint || !fingerprint || loading) return;
    const key = `${race.id}|${fingerprint}`;
    if (verifiedRef.current === key) return;
    verifiedRef.current = key;
    requestRaceBalance({ race, run, runs, raceEvents, profile })
      .then((entry) => {
        setBalance(entry);
        if (entry.text !== balance.text) onSaved?.({ coach_balance: entry.text, coach_balance_at: entry.at });
      })
      .catch((err) => console.warn('Balanço da prova não confirmado', err));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [race?.id, run?.id, balance, fingerprint]);

  const ask = async () => {
    setLoading(true);
    setFailed(false);
    try {
      const entry = await requestRaceBalance({ race, run, runs, raceEvents, profile });
      setBalance(entry);
      onSaved?.({ coach_balance: entry.text, coach_balance_at: entry.at });
    } catch (err) {
      console.warn('Balanço da prova não obtido', err);
      setFailed(true);
    } finally {
      setLoading(false);
    }
  };

  // À primeira abertura com corrida registada pede-se sozinho — uma vez por
  // prova. Se o chat já fez este balanço (neste dispositivo) não se repete
  // sem o atleta o pedir: a mensagem já está lá.
  useEffect(() => {
    const askKey = `${race?.id}|${fingerprint ?? ''}`;
    if (!run || !race?.id || balance || requestedRef.current === askKey) return;
    // Uma cópia local feita com outra versão da prova: refaz-se, mesmo que o
    // chat já tenha dado o balanço antigo (regra do Rui, 2026-11-15).
    const changed = !!fingerprint && !existingRaceBalance({ ...race, coach_balance: null }, run?.id, fingerprint)
      && !!existingRaceBalance({ ...race, coach_balance: null }, run?.id);
    if (!changed && balanceAlreadyGivenInChat({ race, run, runs, raceEvents, profile })) return;
    requestedRef.current = askKey;
    ask();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [race?.id, run?.id, balance, fingerprint]);

  const reply = (text) => {
    const store = useAppStore.getState();
    store.setCoachIntent({ kind: 'say', text });
    onLeave?.();
    store.setActiveTab('coach');
  };

  const paragraphs = balance ? balanceParagraphs(balance.text) : [];

  /* No Design v2 (pedido do Rui, 2026-12-08): a nota da Carol com o fio lateral (.v2-say), sem o
     avatar nem o fundo dela, e as respostas com os botões da Carol (CarolActions): a primeira é a
     ação dela, cheia; as outras, secundárias com contorno. */
  if (v2) {
    const [primeira, ...resto] = balance?.suggestions || [];
    return (
      <div data-testid="race-balance-card" className="v2-balance">
        <i aria-hidden="true" />
        <div className="min-w-0">
          {loading && (
            <p data-testid="race-balance-loading" className="v2-balance-loading" role="status" aria-label="A Carol está a escrever o balanço">
              <span className="v2-who">Carol.</span> A escrever o balanço…
            </p>
          )}
          {!loading && paragraphs.length > 0 && (
            <div data-testid="race-balance-carol" className="v2-balance-text">
              {paragraphs.map((p, i) => (
                <p key={i}>{i === 0 && <span className="v2-who">Carol.</span>}{i === 0 ? ' ' : ''}{p}</p>
              ))}
              {primeira && (
                <div className="v2-balance-acts">
                  <CarolTalkButton onClick={() => reply(primeira)}>{primeira}</CarolTalkButton>
                  {resto.length > 0 && (
                    <div className="flex gap-2">
                      {resto.map((sug) => (
                        <button key={sug} type="button" onClick={() => reply(sug)} className={CAROL_SECONDARY_CLASS} style={CAROL_SECONDARY_STYLE}>{sug}</button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
          {!loading && paragraphs.length === 0 && run && (
            <>
              {failed && <div className="v2-balance-text"><p role="alert"><span className="v2-who">Carol.</span> {FALHOU}</p></div>}
              <button type="button" data-testid="race-balance-ask" onClick={ask} className="v2-act is-acc whitespace-normal">
                {failed ? 'Tentar de novo' : 'Pedir o balanço à Carol'}
              </button>
            </>
          )}
          {numbersLine && <p data-testid="race-hub-balance" className="v2-res-note">{numbersLine}</p>}
        </div>
      </div>
    );
  }

  return (
    <div data-testid="race-balance-card" style={{ borderRadius: 22, background: 'var(--tint-coach-bg)', border: '1px solid var(--tint-coach-bd)', padding: 16, marginTop: 12 }}>
      <div className="flex items-center gap-2.5">
        {/* A pensar enquanto escreve; depois, a cara do veredicto. */}
        <CoachAvatar size={28} mood={loading ? 'thinking' : inferMoodFromText(balance?.text)} breathing={loading} />
        <span className="text-[11px] font-extrabold uppercase" style={{ letterSpacing: '.06em', color: 'var(--coach-soft)' }}>
          Balanço da Carol
        </span>
      </div>

      {loading && (
        <div data-testid="race-balance-loading" role="status" className="flex flex-col gap-2 mt-3" aria-label="A Carol está a escrever o balanço">
          <span className="text-[11.5px] font-bold" style={{ color: 'var(--coach)' }}>a escrever…</span>
          <span className="block h-3 rounded-full w-full" style={{ background: 'rgba(255,255,255,.08)' }} />
          <span className="block h-3 rounded-full w-5/6" style={{ background: 'rgba(255,255,255,.08)' }} />
          <span className="block h-3 rounded-full w-2/3" style={{ background: 'rgba(255,255,255,.08)' }} />
        </div>
      )}

      {!loading && paragraphs.length > 0 && (
        <div data-testid="race-balance-carol" className="flex flex-col gap-2.5 mt-3">
          {paragraphs.map((p, i) => (
            <p key={i} className="text-[13px] leading-[1.55]" style={{ color: 'var(--text-1)' }}>{p}</p>
          ))}
          {balance.suggestions?.length > 0 && (
            <div className="flex flex-wrap gap-2 mt-1">
              {balance.suggestions.map((sug) => (
                <button
                  key={sug}
                  type="button"
                  onClick={() => reply(sug)}
                  className="v2-btn is-coach is-sm is-auto mt-0"
                >
                  {sug}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {!loading && failed && paragraphs.length === 0 && run && (
        <p role="alert" className="text-[13px] leading-[1.55]" style={{ color: 'var(--text-1)', marginTop: 12 }}>{FALHOU}</p>
      )}
      {!loading && paragraphs.length === 0 && run && (
        <button
          type="button"
          data-testid="race-balance-ask"
          onClick={ask}
          className="v2-act whitespace-normal"
          style={{ marginTop: 12 }}
        >
          <RefreshCw size={14} /> {failed ? 'Tentar de novo' : 'Pedir o balanço à Carol'}
        </button>
      )}

      {numbersLine && (
        <p
          data-testid="race-hub-balance"
          className="text-[12px] leading-[1.5]"
          style={{ color: paragraphs.length ? 'var(--text-4)' : 'var(--text-2)', marginTop: paragraphs.length || loading ? 12 : 12, paddingTop: paragraphs.length ? 10 : 0, borderTop: paragraphs.length ? '1px solid rgba(34,211,238,.14)' : 'none' }}
        >
          {numbersLine}
        </p>
      )}
    </div>
  );
}
