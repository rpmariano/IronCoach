import React, { useEffect, useRef, useState } from 'react';
import { Award } from 'lucide-react';
import { useEscapeClose } from '../shared/Sheet';
import PfsScreenV2 from '../Perfil/PfsScreenV2';
import '../../styles/v2-provas-folhas.css';
import Warning, { WarningAction } from '../shared/Warning';
import UnsavedChangesModal from '../shared/UnsavedChangesModal';
import RaceMemoriesFields from './RaceMemoriesFields';
import { useAppStore } from '../../store';
import { useToast } from '../shared/ToastProvider';
import { pickDiploma, pickMedal, pickPhotos, signRaceMemories, persistRaceMemories, MAX_RACE_PHOTOS } from '../../utils/raceMemories';
import { applyDiplomaToRun } from '../../utils/diplomaReading';
import DiplomaReadingCard, { useDiplomaReading } from './DiplomaReadingCard';

/* O ecrã "Memórias" do hub (pedido 2026-09-13, promovido de persiana a ecrã
   inteiro em 2026-09-15 — três fluxos de carregamento independentes,
   leitura do diploma com aplicar/dispensar e estado por gravar são mais um
   destino do que um detalhe rápido; o mesmo argumento que já tinha levado
   o Mural, ao lado, a deixar de ser persiana). Concluir a prova é registar
   a corrida; o diploma, a medalha e as fotografias podem vir depois — no
   dia seguinte, quando o diploma chega por e-mail, ou quando as fotos
   oficiais saem. Aqui juntam-se, trocam-se e removem-se sem reabrir o
   registo da corrida (que obrigava a passar pelo formulário inteiro e, com
   a análise no caminho, era demasiado para uma foto).

   Grava direto em race_events pelo mesmo módulo do registo
   (utils/raceMemories.js); o status não se toca — a prova já está
   concluída quando isto existe. */
/* `onSaved(patch)`: quem monta pode tratar da escrita no store — o RunAgenda
   precisa, para a marcar como sua e não repor o rascunho por gravar dos
   "Detalhes" (revisão pré-deploy 2026-09-13). Sem ele, escreve direto.

   `run`: a corrida ligada à prova. O diploma chega quase sempre aqui, dias
   depois de a corrida estar registada pelos prints do relógio — e é aqui
   que a Carol o lê (DiplomaReadingCard) e "Aplicar à corrida" grava o tempo
   oficial de chip e a classificação em runs.details, na hora. O diploma em
   si continua a guardar-se com "Guardar as memórias". */
export default function RaceMemoriesSheet({ race, run = null, userId, onClose, onSaved, diplomaOnly = false }) {
  const { showToast } = useToast();
  const [diploma, setDiploma] = useState(null);
  const [medal, setMedal] = useState(null);
  const [photos, setPhotos] = useState([]);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  // Sair com alterações pergunta, como nos registos (20.ª crítica, P1 8): a seta, o Escape e o «voltar».
  const [askLeave, setAskLeave] = useState(false);
  const diplomaReading = useDiplomaReading();
  /* A leitura do diploma fica à espera do «Guardar» (20.ª crítica, P1 8): aplicava-se logo à corrida, por
     cima do que estava, e sair sem guardar deixava os números mudados e a corrida sem o diploma. */
  const [pendingReading, setPendingReadingState] = useState(null);
  const pendingReadingRef = useRef(null);
  const setPendingReading = (r) => { pendingReadingRef.current = r; setPendingReadingState(r); };
  /* Guardar a meio da leitura (revisão da 20.ª, ponto 1): o «Guardar» espera por ela, com o botão em
     «A guardar…»; lendo, vai para a corrida; falhando, grava-se só o diploma. */
  const readingPromiseRef = useRef(null);
  /* Revisão do bloco A, 3: guardar enquanto a imagem do diploma era comprimida gravava diploma_path null e
     fechava (a promessa só nascia depois de comprimir). Agora cada escolha (diploma, medalha, fotografias)
     fica em `picksRef` desde o primeiro instante; o «Guardar» espera por todas e volta a correr já com
     elas no estado. `diplomaSeqRef` ignora um diploma ultrapassado (outro, ou removido). */
  const picksRef = useRef(new Set());
  const diplomaSeqRef = useRef(0);
  const trackPick = (p) => { picksRef.current.add(p); p.finally(() => picksRef.current.delete(p)); return p; };
  const latestSaveRef = useRef(null);
  // As memórias já gravadas, quando só falhou a leitura na corrida: repetir não as grava outra vez.
  const memoriesSavedRef = useRef(false);
  const mudou = () => { memoriesSavedRef.current = false; setDirty(true); };

  // O que já está guardado, com as URLs assinadas na hora (bucket privado).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const current = await signRaceMemories(race);
      if (cancelled) return;
      setDiploma(current.diploma);
      setMedal(current.medal);
      setPhotos(current.photos);
      setLoaded(true);
    })();
    return () => { cancelled = true; };
    // Só à abertura: a persiana é curta e o que muda a seguir muda aqui.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [race?.id]);

  const onDiplomaFile = (file) => {
    const seq = ++diplomaSeqRef.current;
    return trackPick((async () => {
      const { memory, error: err } = await pickDiploma(file);
      if (seq !== diplomaSeqRef.current) return;
      setError(err);
      if (!memory) return;
      setDiploma(memory);
      mudou();
      /* Só há onde aplicar com a corrida registada; um PDF não se lê. A
         leitura aplica-se SOZINHA: o diploma é o documento oficial da prova
         e ganha ao que foi escrito à mão (pedido do utilizador). */
      setPendingReading(null);
      if (run?.id) {
        const p = diplomaReading.ask(memory).then((reading) => {
          if (readingPromiseRef.current !== p) return null;
          readingPromiseRef.current = null;
          if (reading) { setPendingReading(reading); diplomaReading.markApplied(); }
          return reading;
        });
        readingPromiseRef.current = p;
        await p;
      } else {
        readingPromiseRef.current = null;
      }
    })());
  };

  // Ao guardar: a leitura vai para a corrida depois do diploma (sem ele gravado, a corrida não muda);
  // falhando, o diploma fica guardado e a leitura fica para repetir.
  const aplicarLeitura = async (reading) => {
    if (!reading || !run?.id) return true;
    diplomaReading.markApplying();
    try {
      const updated = await applyDiplomaToRun(run, reading);
      const store = useAppStore.getState();
      store.setRuns((store.runs || []).map((r) => (r.id === updated.id ? { ...r, details: updated.details } : r)));
      diplomaReading.markApplied();
      return true;
    } catch (err) {
      console.warn('Leitura do diploma não aplicada à corrida', err);
      diplomaReading.failApply(err?.message ? `Não consegui guardar na corrida: ${err.message}` : 'Não consegui guardar na corrida. Tenta outra vez.');
      return false;
    }
  };
  const onMedalFile = (file) => trackPick((async () => {
    const { memory, error: err } = await pickMedal(file);
    setError(err);
    if (memory) { setMedal(memory); mudou(); }
  })());
  const onPhotoFiles = (files) => trackPick((async () => {
    const { added, error: err } = await pickPhotos(files, photos.length);
    setError(err);
    // Teto outra vez no estado: duas seleções seguidas contavam com o mesmo `length`.
    if (added.length) { setPhotos(prev => [...prev, ...added].slice(0, MAX_RACE_PHOTOS)); mudou(); }
  })());

  const save = async () => {
    if (!race?.id || !userId) return;
    setSaving(true);
    setSaveFailed(false);
    /* As escolhas a comprimir (e a leitura do diploma, que vem a seguir à compressão): espera por elas e volta
       a correr com o estado de agora; o `diploma` deste render ainda era o de antes (revisão do bloco A, 3). */
    if (picksRef.current.size || readingPromiseRef.current) {
      await Promise.all([...picksRef.current, readingPromiseRef.current].filter(Boolean).map((x) => Promise.resolve(x).catch(() => {})));
      await new Promise((r) => setTimeout(r, 0));
      await new Promise((r) => setTimeout(r, 0));
      return latestSaveRef.current();
    }
    try {
      if (!memoriesSavedRef.current) {
        const patch = await persistRaceMemories({ userId, raceId: race.id, current: race, diploma, medal, photos });
        memoriesSavedRef.current = true;
        if (onSaved) {
          onSaved(patch);
        } else {
          const store = useAppStore.getState();
          store.setRaceEvents((store.raceEvents || []).map(e => (e.id === race.id ? { ...e, ...patch } : e)));
        }
      }
      if (!(await aplicarLeitura(pendingReadingRef.current))) { setAskLeave(false); return; }
      setPendingReading(null);
      /* Guardar confirma (20.ª crítica, P2): o ecrã fechava sem uma palavra. Aprovado pelo Rui (2026-12-24): «Diploma guardado.»
         e «Memórias guardadas.». */
      // Sem diploma (tirou-o), não há diploma guardado: «Memórias guardadas.» (revisão do bloco B, pequenos).
      showToast(diplomaOnly && diploma ? 'Diploma guardado.' : 'Memórias guardadas.', { haptic: 'success' });
      onClose?.();
    } catch (err) {
      console.error('Falha a guardar as memórias da prova', err);
      // Uma recusa do bucket (tamanho, tipo) diz-se como é, e não se oferece repetir.
      setSaveFailed(err?.noRetry ? { text: err.message, final: true } : true);
      setAskLeave(false);
    } finally {
      setSaving(false);
    }
  };

  latestSaveRef.current = save;

  // Esc fecha, como fechava a persiana — pela mesma pilha do Sheet.jsx
  // (useEscapeClose), não um listener à parte: nada empilha por baixo
  // deste ecrã hoje, mas se algum dia empilhar, o mecanismo já está certo
  // (achado 2026-09-15 na revisão pré-push da promoção de um ecrã irmão a
  // ecrã inteiro — um listener próprio não sabe o que está por baixo dele).
  const pedirSaida = () => { if (dirty && !saving) setAskLeave(true); else if (!saving) onClose?.(); };
  useEscapeClose(pedirSaida);

  const nome = race?.name || 'A prova';
  return (
    <PfsScreenV2
      title={<><span className="v2-pvf-kick">{diplomaOnly ? 'Diploma' : 'Memórias'}</span>{nome}</>}
      ariaLabel={`Memórias: ${race?.name || 'a prova'}`}
      backLabel="Fechar"
      onBack={pedirSaida}
      testId="race-memories-sheet"
      after={(
        <UnsavedChangesModal
          isOpen={askLeave}
          isSaving={saving}
          onSaveAndLeave={save}
          onDiscardAndLeave={() => { setAskLeave(false); onClose?.(); }}
          onCancel={() => setAskLeave(false)}
        />
      )}
    >
      <p className="v2-pvf-lead">
        {diplomaOnly ? 'O diploma da prova: eu leio-o e o tempo e a classificação ficam na corrida. Podes juntar agora ou voltar cá quando chegar.' : 'O diploma, a medalha e as fotografias do dia. Podes juntar agora ou voltar cá quando chegarem.'}
      </p>

      {loaded ? (
        <div className="v2-pvf-mem">
          <RaceMemoriesFields
            diplomaOnly={diplomaOnly}
            diploma={diploma}
            medal={medal}
            photos={photos}
            onDiplomaFile={onDiplomaFile}
            onMedalFile={onMedalFile}
            onPhotoFiles={onPhotoFiles}
            onRemoveDiploma={() => { diplomaSeqRef.current += 1; setDiploma(null); diplomaReading.clear(); readingPromiseRef.current = null; setPendingReading(null); mudou(); }}
            onRemoveMedal={() => { setMedal(null); mudou(); }}
            onRemovePhoto={(i) => { setPhotos(prev => prev.filter((_, idx) => idx !== i)); mudou(); }}
            error={error}
            afterDiploma={(
              <DiplomaReadingCard
                state={diplomaReading.state}
                appliedLabel={pendingReading ? 'Lido no diploma' : 'Aplicado à corrida'}
                appliedHint={pendingReading
                  ? `Fica na corrida, por cima do que estava, quando guardares ${diplomaOnly ? 'o diploma' : 'as memórias'}.`
                  : 'O que o diploma diz ficou na corrida, por cima do que estava.'}
                manualHint="Podes acrescentar à mão em «Editar o registo»."
              />
            )}
          />
        </div>
      ) : (
        <div className="v2-pvf-skel animate-pulse" aria-label="A carregar as memórias" />
      )}

      {saveFailed && (
        <Warning
          title={diplomaOnly ? 'Diploma por guardar' : 'Memórias por guardar'}
          actions={saveFailed?.final ? null : <WarningAction onClick={save} disabled={saving}>{saving ? 'A guardar…' : 'Tentar de novo'}</WarningAction>}
        >
          {saveFailed?.final
            ? `${saveFailed.text} Troca a imagem e guarda outra vez.`
            : `${diplomaOnly ? 'Não consegui guardar o diploma.' : 'Não consegui guardar as memórias.'} Podes tentar outra vez sem perder nada.`}
        </Warning>
      )}

      <button
        type="button"
        data-testid="race-memories-save"
        /* A guardar, o botão fica focável (21.ª crítica, n.º 31): desativado, o foco caía no início da página e uma
           falha deixava quem usa teclado ou leitor de ecrã sem sítio. O segundo toque não guarda outra vez. */
        onClick={() => { if (!saving) save(); }}
        disabled={!dirty || !loaded}
        aria-disabled={saving || undefined}
        className="v2-pvf-btn is-wide v2-pvf-save"
      >
        <Award size={16} aria-hidden="true" /> {saving ? 'A guardar…' : diplomaOnly ? 'Guardar o diploma' : 'Guardar as memórias'}
      </button>
    </PfsScreenV2>
  );
}
