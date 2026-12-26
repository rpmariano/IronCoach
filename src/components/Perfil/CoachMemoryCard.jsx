import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Brain, Plus, Trash2, Pencil, Check, Loader2, MessageCircle, HelpCircle } from 'lucide-react';
import { useAppStore } from '../../store';
import { accountIdOf } from '../../utils/accountId';
import ACarregar from '../shared/ACarregar';
import { useToast } from '../shared/ToastProvider';
import Button from '../shared/Button';
import PremiumModal from '../shared/PremiumModal';
import { FieldSelect, FieldTextarea } from '../shared/registration/Field';
import { useDesignV2 } from '../../utils/designV2';

/* Memória de longo prazo partilhada com a Carol (tabela coach_notes).

   Porque existe: o histórico que vai ao modelo são só as últimas mensagens.
   Um facto dito há semanas ("tenho epicondilite") cai fora dessa janela e a
   Carol volta a propor o que já sabia estar errado. Estas notas são o oposto
   — poucas, curadas, sempre presentes no prompt.

   Porque é editável: a Carol regista o que percebe da conversa, e pode
   perceber mal ou registar algo que deixou de ser verdade. Sem o atleta poder
   corrigir, um engano dela ficaria a enviesar todas as propostas seguintes
   sem ninguém saber porquê. Ver specs — mesma lógica das metas escritas pelo
   Coach, que também exigem confirmação do atleta. */

export const NOTE_CATEGORIES = [
  {
    key: 'preferencia_alimentar', label: 'Alimentação',
    hint: 'ex.: prefiro refeições vegetarianas',
    description: 'Preferências e recusas alimentares que não mudam de refeição para refeição.',
    examples: ['Prefiro refeições vegetarianas (como ovos e lacticínios)', 'Não como marisco', 'Evito lacticínios ao pequeno-almoço, sinto-me pesado a treinar'],
  },
  {
    key: 'limitacao_fisica',      label: 'Limitação',
    hint: 'ex.: epicondilite no cotovelo direito',
    description: 'Lesões, dores ou condições físicas que o plano de treino tem de respeitar.',
    examples: ['Epicondilite no cotovelo direito, evitar exercícios de tração e preensão forte', 'Joelho sensível em descidas prolongadas', 'Asma induzida por esforço, uso inalador antes de treinos intensos'],
  },
  {
    key: 'disponibilidade',       label: 'Disponibilidade',
    hint: 'ex.: não treino às segundas',
    description: 'Dias, horários ou épocas em que não podes ou preferes não treinar.',
    examples: ['Não treino às segundas-feiras', 'Só consigo correr de manhã cedo, antes das 7h', 'Viagem de trabalho todo o mês de outubro, treinos limitados a ginásio de hotel'],
  },
  {
    key: 'objetivo_pessoal',      label: 'Objetivo',
    hint: 'ex.: quero acabar a meia maratona a correr',
    description: 'Motivações pessoais que vão além do tempo-alvo de uma prova.',
    examples: ['Quero acabar a meia maratona a correr, sem parar a andar', 'Esta é a minha primeira maratona: o objetivo é terminar, não o tempo', 'Quero perder peso mantendo a massa muscular'],
  },
  {
    key: 'preferencia_treino',    label: 'Treino',
    hint: 'ex.: prefiro correr ao ar livre',
    description: 'Como preferes treinar. Não são restrições, são gostos que tornam o plano mais fácil de cumprir.',
    examples: ['Prefiro correr ao ar livre a passadeira', 'Gosto de treinos em grupo aos sábados', 'Detesto séries de intervalados curtos, prefiro fartlek'],
  },
  {
    key: 'contexto_vida',         label: 'Contexto',
    hint: 'ex.: trabalho por turnos',
    description: 'Circunstâncias de vida que afetam a tua disponibilidade, sono ou recuperação.',
    examples: ['Trabalho por turnos, o sono é irregular', 'Bebé pequeno em casa, noites mal dormidas são frequentes', 'Escritório em pé o dia todo, chego cansado às pernas'],
  },
  {
    key: 'outro',                 label: 'Outro',
    hint: '',
    description: 'Qualquer facto importante que não encaixe nas categorias acima.',
    examples: [],
  },
];

const MAX_NOTE_LEN = 500;

function categoryLabel(key) {
  return NOTE_CATEGORIES.find(c => c.key === key)?.label || key;
}

export default function CoachMemoryCard({ onPendingChange = null } = {}) {
  const v2 = useDesignV2();
  const { coachNotes, reloadCoachNotes, addCoachNote, updateCoachNote, deleteCoachNote,
          setCoachIntent, setActiveTab } = useAppStore();
  const { showToast } = useToast();

  const [adding, setAdding] = useState(false);
  const [draftNote, setDraftNote] = useState('');
  const [draftCat, setDraftCat] = useState('preferencia_alimentar');
  const [editingId, setEditingId] = useState(null);
  const [editText, setEditText] = useState('');
  const [busy, setBusy] = useState(false);
  const [showCategoryHelp, setShowCategoryHelp] = useState(false);
  // As notas tiradas que ainda se podem anular: saem da lista já, e só se apagam quando o aviso acaba.
  const [hidden, setHidden] = useState(() => new Set());

  useEffect(() => { reloadCoachNotes(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const notes = (coachNotes || []).filter((n) => !hidden.has(n.id));
  /* Até as notas desta conta chegarem, «A carregar…» em vez de «Ainda sem notas» (21.ª crítica, n.º 1 e 12). Na demo
     não há notas no servidor para ler. */
  const notasLidas = useAppStore((s) => {
    const id = accountIdOf(s);
    return id === 'demo-user' || (!!id && s.coachNotesReadFor === (s.session?.user?.id || s.profile?.id)) || (s.coachNotes || []).length > 0;
  });

  const resetAdd = () => { setAdding(false); setDraftNote(''); setDraftCat('preferencia_alimentar'); };

  const handleAdd = async () => {
    const text = draftNote.trim();
    if (!text || busy) return false;
    setBusy(true);
    const ok = await addCoachNote({ category: draftCat, note: text });
    setBusy(false);
    if (ok) {
      showToast('Guardado na memória da Carol', { haptic: 'success' });
      resetAdd();
      // O campo e o botão saem: o foco volta a «Acrescentar um facto», e não ao início da página (21.ª crítica, n.º 31).
      setTimeout(() => document.querySelector('[data-testid="cm-add"]')?.focus(), 0);
    }
    else showToast('Não foi possível guardar', 'error');
    return !!ok;
  };

  /* Fechar a edição (19.ª crítica, P2): o campo saía e o foco caía no body. Volta ao «Editar» da nota. */
  const closeEdit = (id) => {
    setEditingId(null);
    setTimeout(() => document.querySelector(`[data-note-edit="${id}"]`)?.focus(), 0);
  };

  const handleSaveEdit = async (id) => {
    const text = editText.trim();
    if (!text || busy) return false;
    setBusy(true);
    const ok = await updateCoachNote(id, { note: text });
    setBusy(false);
    if (ok) { showToast('Nota atualizada', { haptic: 'success' }); closeEdit(id); }
    else showToast('Não foi possível atualizar', 'error');
    return !!ok;
  };

  /* Uma nota escrita e por guardar (20.ª crítica, P2): perdia-se ao ir para o Início. O Perfil pergunta,
     com o mesmo aviso das alterações por guardar, e «Guardar e sair» guarda-a. */
  const editedNote = editingId != null ? (coachNotes || []).find((n) => n.id === editingId) : null;
  const addPending = adding && !!draftNote.trim();
  const editPending = !!editedNote && !!editText.trim() && editText.trim() !== String(editedNote.note || '').trim();
  const hasPending = addPending || editPending;
  const pendingRef = useRef(null);
  pendingRef.current = {
    save: async () => (addPending ? await handleAdd() : true) && (editPending ? await handleSaveEdit(editingId) : true),
    discard: () => { resetAdd(); setEditingId(null); },
  };
  /* useLayoutEffect, não useEffect: o aviso ao Perfil entra no mesmo desenho da tecla. Com useEffect o
     Perfil redesenhava-se a seguir, e a tecla seguinte, escrita depressa, perdia-se («Corro» dava «Crro»). */
  useLayoutEffect(() => {
    onPendingChange?.(hasPending ? { save: () => pendingRef.current.save(), discard: () => pendingRef.current.discard() } : null);
  }, [hasPending]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onPendingChange?.(null), []); // eslint-disable-line react-hooks/exhaustive-deps

  // Leva a conversa para o Coach já focada nesta nota. O atleta não
  // reescreve o que a Carol registou — explica-lhe o que está errado e é
  // ela que atualiza, mantendo a autoria de cada linha intacta.
  const askCarolToChange = (note) => {
    setCoachIntent({ kind: 'discuss_note', note });
    // Travada a saída (o Perfil com alterações por gravar), o pedido
    // desfaz-se em vez de ficar à espera do próximo chat (2026-10-05).
    if (setActiveTab('coach') === false) setCoachIntent(null);
  };

  /* «Remover nota» com «Anular» (17.ª crítica, P1): era um DELETE ao primeiro toque, sem volta, e o foco
     caía no body. A nota sai já da lista; o foco vai à seguinte (ou à anterior, ou a «Acrescentar»). */
  const setHiddenId = (id, on) => setHidden((prev) => { const s = new Set(prev); if (on) s.add(id); else s.delete(id); return s; });
  const focusNote = (id) => setTimeout(() => {
    const el = (id && document.querySelector(`[data-note-id="${id}"] button`)) || document.querySelector('[data-testid="cm-add"]');
    el?.focus();
  }, 60);
  const handleDelete = (id) => {
    const i = notes.findIndex((n) => n.id === id);
    const next = notes[i + 1] || notes[i - 1] || null;
    setHiddenId(id, true);
    // A conta de quem remove (revisão da 17.ª): mudada antes de o aviso acabar, nada se apaga.
    const userId = accountIdOf(useAppStore.getState());
    let undone = false;
    // «Eliminar memória» no botão, «eliminada» no aviso (revisão de 055df76e): a nota está guardada.
    showToast('Nota eliminada.', {
      type: 'success',
      action: { label: 'Anular', onClick: () => { undone = true; setHiddenId(id, false); showToast('Anulado.'); focusNote(id); } },
      onExpire: async () => {
        if (undone) return;
        if (accountIdOf(useAppStore.getState()) !== userId) { setHiddenId(id, false); return; }
        const ok = await deleteCoachNote(id, userId);
        if (accountIdOf(useAppStore.getState()) !== userId) { setHiddenId(id, false); return; }
        setHiddenId(id, false);
        if (!ok) showToast('Não consegui eliminar a nota. Voltou para a lista.', { type: 'error' });
      },
    });
    focusNote(next?.id || null);
  };

  return (
    <div className={v2 ? 'v2-perfil-sec' : 'module-card-contrast'}>
      <div className="flex items-center gap-2 mb-3">
        {!v2 && <Brain size={16} className="text-[var(--mod-coach-to)]" />}
        <h3 className={v2 ? 'v2-sec-h' : 'text-sm font-semibold'} style={v2 ? { marginBottom: 0 } : undefined}>Memória da Carol</h3>
        <button
          type="button"
          onClick={() => setShowCategoryHelp(true)}
          aria-label="O que colocar em cada categoria?"
          title="O que colocar em cada categoria?"
          className="v2-act is-icon"
          // O alvo de 44 sem alargar a linha do título (a .v2-act faz all: unset, por isso inline).
          style={{ margin: '-10px 0' }}
        >
          <HelpCircle size={18} aria-hidden="true" />
        </button>
        {notes.length > 0 && (
          <span className="text-[11px] text-[var(--text-3)] font-mono ml-auto">{notes.length}/40</span>
        )}
      </div>

      {/* 12px, não 11px como o resto dos rótulos do cartão — é o único bloco
          de leitura contínua aqui (os outros são etiquetas curtas), por isso
          fica um degrau acima do piso tipográfico da app. */}
      <p className="text-xs text-[var(--text-3)] mb-4 leading-relaxed">
        Factos que a Carol tem sempre presentes, mesmo em conversas de daqui a semanas.
        Ela regista o que percebe do que lhe contas. Corrige ou elimina o que não estiver certo,
        e acrescenta o que quiseres que ela nunca esqueça.{' '}
        {/* No v2 (3.ª crítica, P2), sem cor no texto: cada nota diz quem a escreveu. */}
        {v2 ? (
          <>O que a Carol escreveu diz «registado pela Carol»: para mudares uma dessas, fala com ela. O que escreveste tu diz «escrito por ti», e editas aqui.</>
        ) : (
          <>
            <span style={{ color: 'var(--mod-coach-to)' }}>A azul o que a Carol escreveu</span>
            : para mudares uma dessas, fala com ela; a cinzento o que escreveste tu, que editas aqui.
          </>
        )}
      </p>

      {!notasLidas && notes.length === 0 && !adding && <ACarregar className="text-[11px] text-[var(--text-3)] italic mb-4" testId="coach-memory-loading" />}
      {notasLidas && notes.length === 0 && !adding && (
        <p className="text-[11px] text-[var(--text-3)] italic mb-4">
          Ainda sem notas. À medida que falares com a Carol, ela vai registando aqui o que for
          importante. Ou podes começar tu.
        </p>
      )}

      <div className="flex flex-col gap-2 mb-3">
        {notes.map(n => {
          const byCoach = n.source === 'coach';
          return (
          <div
            key={n.id}
            data-note-id={n.id}
            className={v2 ? `v2-perfil-item${byCoach ? ' is-carol' : ''}` : 'rounded-xl border bg-[var(--surface-glass)] p-3'}
            style={v2 ? undefined : {
              // Um filete na cor do coach chega para separar as duas autorias
              // de relance, sem transformar a lista num arco-íris.
              borderColor: byCoach
                ? 'color-mix(in srgb, var(--mod-coach-to) 30%, transparent)'
                : 'rgb(38 38 38)',
            }}
          >
            <div className="flex items-center gap-2 mb-1.5">
              <span
                className={v2 ? `v2-perfil-cat${byCoach ? ' is-carol' : ''}` : 'text-[11px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded'}
                style={v2 ? undefined : {
                  background: byCoach
                    ? 'color-mix(in srgb, var(--mod-coach-to) 12%, transparent)'
                    : 'rgb(38 38 38)',
                  color: byCoach ? 'var(--mod-coach-to)' : 'rgb(148 163 184)',
                }}
              >
                {categoryLabel(n.category)}
              </span>
              {/* Em v2, tokens do tema (18.ª crítica, P1): as cores fixas davam 1,48:1 no tema Claro. */}
              <span
                className={v2 ? `v2-perfil-who${byCoach ? ' is-carol' : ''}` : 'text-[11px]'}
                style={v2 ? undefined : { color: byCoach ? 'var(--mod-coach-to)' : 'rgb(100 116 139)', opacity: byCoach ? 0.8 : 1 }}
              >
                {byCoach ? 'registado pela Carol' : 'escrito por ti'}
              </span>

              {editingId !== n.id && (
                // flex-wrap: com categorias mais longas (ex. "Disponibilidade")
                // + o alvo de toque maior dos botões, a linha pode deixar de
                // caber a 375px — cai para a linha seguinte em vez de estourar.
                <div className="ml-auto flex items-center gap-1 flex-wrap justify-end">
                  {byCoach ? (
                    // Editar por cima do que a Carol escreveu misturava as duas
                    // vozes na mesma linha e destruía a autoria. Em vez disso,
                    // pede-se-lhe a alteração e discute-se no chat.
                    <button
                      type="button"
                      aria-label="Pedir à Carol para alterar esta nota"
                      title="Falar com a Carol sobre esta nota"
                      onClick={() => askCarolToChange(n.note)}
                      // tap-44 (PRD §5.1, linha 246 — regra dos 44px mínimos;
                      // linha 234 é o caso específico de badge/miniatura):
                      // min-width/min-height
                      // reais via flexbox, não padding a inflar o ícone — por
                      // isso dois botões vizinhos não se sobrepõem, o alvo
                      // clicável fica 44px de verdade, e o flex-wrap acima
                      // absorve a linha ficar mais larga.
                      className="v2-act is-icon is-acc"
                    >
                      {/* O balão da Carol, o mesmo de todas as superfícies dela (2026-10-05). */}
                      <MessageCircle size={18} aria-hidden="true" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      aria-label="Editar nota"
                      data-note-edit={n.id}
                      onClick={() => { setEditingId(n.id); setEditText(n.note); }}
                      className="v2-act is-icon"
                    >
                      <Pencil size={18} aria-hidden="true" />
                    </button>
                  )}
                  <button
                    type="button"
                    // «Eliminar» o que está guardado, «Remover» o que ainda não está (21.ª crítica, n.º 69).
                    aria-label="Eliminar memória"
                    onClick={() => handleDelete(n.id)}
                    className="v2-act is-icon"
                  >
                    <Trash2 size={18} aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>

            {editingId === n.id && !byCoach ? (
              <div className="flex flex-col gap-2">
                <FieldTextarea
                  rows="3"
                  autoFocus
                  aria-label="Nota da memória"
                  value={editText}
                  maxLength={MAX_NOTE_LEN}
                  onChange={e => setEditText(e.target.value)}
                  className="resize-none"
                />
                <div className="flex items-center gap-2">
                  <Button
                    variant="module"
                    moduleColor="var(--mod-coach-to)"
                    className="text-[11px] py-2 px-3"
                    onClick={() => handleSaveEdit(n.id)}
                    disabled={!editText.trim()}
                    aria-disabled={busy || undefined}
                    aria-describedby={editText.trim() ? undefined : 'cm-editar-falta'}
                    icon={<Check size={14} />}
                  >
                    Guardar
                  </Button>
                  <button
                    type="button"
                    onClick={() => closeEdit(n.id)}
                    className="v2-act"
                  >
                    Cancelar
                  </button>
                </div>
                {!editText.trim() && <p id="cm-editar-falta" className="m-0 text-[13px]" style={{ color: 'var(--v2-ink2)' }}>Escreve a nota para a guardares, ou elimina-a.</p>}
              </div>
            ) : (
              <p
                className={v2 ? 'v2-perfil-note-text' : 'text-xs leading-relaxed'}
                style={v2 ? undefined : { color: byCoach ? 'var(--mod-coach-to)' : 'rgb(203 213 225)' }}
              >
                {n.note}
              </p>
            )}
          </div>
          );
        })}
      </div>

      {adding ? (
        <div className={v2 ? 'v2-perfil-add' : 'rounded-xl border border-dashed border-[var(--mod-coach-to)]/40 p-3 flex flex-col gap-2'}>
          <FieldSelect
            value={draftCat}
            onChange={e => setDraftCat(e.target.value)}
            aria-label="Categoria da nota"
          >
            {NOTE_CATEGORIES.map(c => (
              <option key={c.key} value={c.key}>{c.label}</option>
            ))}
          </FieldSelect>
          <FieldTextarea
            rows="3"
            autoFocus
            aria-label="Nota da memória"
            value={draftNote}
            maxLength={MAX_NOTE_LEN}
            onChange={e => setDraftNote(e.target.value)}
            placeholder={NOTE_CATEGORIES.find(c => c.key === draftCat)?.hint || 'O que queres que a Carol nunca esqueça?'}
            className="resize-none"
          />
          <div className="flex items-center gap-2">
            <Button variant="module" moduleColor="var(--mod-coach-to)" className="text-[11px] py-2 px-3" onClick={handleAdd} data-testid="cm-add-save" disabled={!draftNote.trim()} aria-disabled={busy || undefined} aria-describedby={draftNote.trim() ? undefined : 'cm-nova-falta'} icon={busy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}>
              Guardar
            </Button>
            <button type="button" onClick={resetAdd} className="v2-act">
              Cancelar
            </button>
            <span className="ml-auto text-[11px] text-[var(--text-3)] font-mono">
              {draftNote.length}/{MAX_NOTE_LEN}
            </span>
          </div>
          {!draftNote.trim() && <p id="cm-nova-falta" className="m-0 text-[13px]" style={{ color: 'var(--v2-ink2)' }}>Escreve a nota para a guardares.</p>}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setAdding(true)}
          data-testid="cm-add"
          disabled={notes.length >= 40}
          className="v2-btn is-quiet is-ic"
        >
          <Plus size={18} aria-hidden="true" />
          {notes.length >= 40 ? 'Memória cheia. Elimina uma nota primeiro' : 'Acrescentar um facto'}
        </button>
      )}

      <PremiumModal
        isOpen={showCategoryHelp}
        onClose={() => setShowCategoryHelp(false)}
        title="Categorias da memória"
        subtitle="O que colocar em cada uma?"
        icon={Brain}
        theme="coach"
        variant="bottom-sheet"
      >
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4 bg-[var(--surface-soft)]">
          <p className="text-[11px] leading-relaxed text-[var(--text-3)]">
            Cada facto fica só numa categoria. Ajuda a Carol a saber onde procurar, e a ti a
            veres de relance o que já lhe contaste.
          </p>
          {NOTE_CATEGORIES.filter(c => c.key !== 'outro').map(c => (
            <div key={c.key} className={v2 ? 'v2-perfil-item' : 'bg-[var(--surface-faint)] border border-[var(--border-glass)] rounded-xl p-3 shadow-sm'}>
              <p className="text-[12px] font-bold text-[var(--text-2)] mb-1">{c.label}</p>
              <p className="text-[11px] text-[var(--text-3)] leading-snug mb-2">{c.description}</p>
              <ul className="space-y-1">
                {c.examples.map((ex, i) => (
                  <li key={i} className="text-[11px] leading-snug flex gap-1.5 text-[var(--text-3)] italic">
                    <span aria-hidden="true" className="font-bold text-[var(--text-3)] not-italic">·</span>
                    <span>"{ex}"</span>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <p className="text-[11px] leading-relaxed text-[var(--text-3)] text-center pb-2">
            Não encaixa em nenhuma? Usa «Outro»: a Carol lê à mesma.
          </p>
        </div>
      </PremiumModal>
    </div>
  );
}
