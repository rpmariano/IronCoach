import React, { useState } from 'react';
import { Camera, ImagePlus, PencilLine, Check, Loader2, ChevronRight } from 'lucide-react';
import { instantLabel } from '../../utils/dayLabel';
import PremiumModal from '../shared/PremiumModal';
import { useCloseGuard } from '../shared/useCloseGuard';
import { useAppStore } from '../../store';
import { useToast } from '../shared/ToastProvider';
import { compressImage } from '../../lib/image';
import { confirmPantryFood, deletePantryFood, EDITABLE_NUTRIENTS, foodKey, listWords, missingMicroWords, pantryFormProblem, pantryValueProblem, saveFoodVariant, savePantryFood, variantsOf } from '../../utils/pantry';
import { FieldInput, FieldTextarea } from '../shared/registration/Field';
import { sameAccount } from '../../utils/accountScope';
import { hidePantryFoods, pantryAccount, unhidePantryFoods } from '../../utils/pantryHidden';
import '../../styles/v2-folhas.css';
import '../../styles/v2-despensa.css';

/* Adicionar ou ajustar um alimento da despensa (bug #48, fase C; mockup
   "Despensa e perguntas da Carol", ecrãs 8 e 9). Tudo o que entra é
   confirmado pela Carol — pela descrição, ou a ler o rótulo de uma foto — e
   depois pode ser ajustado à mão: um valor mudado passa a ser o que ela usa
   («assim quando registamos refeição, estes alimentos já não precisam de ser
   analisados, a Carol já os conhece»).
   Design v2 (lote 3, 2026-12-07): no painel do PremiumModal, sem caixa à volta dos campos
   confirmados; os botões das folhas (.v2-fol-btn), o resto em v2-despensa.css. */

const toForm = (f) => ({
  name: f?.name ?? '',
  variant_label: f?.variant_label ?? '',
  portion_grams: f?.portion_grams != null ? String(Math.round(Number(f.portion_grams))) : '',
  portion_label: f?.portion_label ?? '',
  ...Object.fromEntries(EDITABLE_NUTRIENTS.map(({ key }) => [key, f?.[key] != null ? String(Math.round(Number(f[key]) * 10) / 10) : ''])),
});

const fmtDate = (iso) => instantLabel(iso);

/* Os micronutrientes (2026-10-05): o atleta não os ajusta, mas sabe quais a
   Carol ainda não tem — e que os completa sozinha, da próxima vez que o
   alimento passar por uma análise (analyze-meal/pantry.ts, nextFoodRow).
   `fresh`: valores acabados de vir dela (um 0 é dela, é dado). */
function MicrosNote({ food, fresh }) {
  const missing = missingMicroWords(food, { fresh });
  const one = missing.length === 1;
  return (
    <p className="v2-dsp-note" data-testid="pantry-micros">
      {missing.length === 0
        ? 'Micronutrientes: os 7 conhecidos.'
        : `${one ? 'Micronutriente' : 'Micronutrientes'} por confirmar: ${listWords(missing)}. A Carol ${one ? 'completa-o' : 'completa-os'} quando registares este alimento numa refeição.`}
    </p>
  );
}

/* `parent` (bug #87): a ficha é de uma VARIANTE dele — "sem pele" de "coxa de
   frango". Sem Carol: o atleta dá o rótulo e os valores (por omissão os do
   genérico). `onVariant`: abre a ficha de uma variante nova deste alimento. */
/* A linha a seguir à que sai (ou a anterior), ou o «+»: o foco não fica no body. */
function nextRowAfter(id) {
  const row = document.querySelector(`[data-food-id="${id}"]`);
  const li = row?.closest('li');
  const sib = li?.nextElementSibling || li?.previousElementSibling;
  return sib?.querySelector('[data-food-id]')?.getAttribute('data-food-id') || null;
}
function focusRow(id) {
  const tentar = (vezes) => setTimeout(() => {
    const el = (id && document.querySelector(`[data-food-id="${id}"]`)) || (vezes === 0 ? document.querySelector('[data-testid="pantry-add-food"]') : null);
    if (el) el.focus();
    else if (vezes > 0) tentar(vezes - 1);
  }, 60);
  tentar(id ? 10 : 0);
}

export default function PantryFoodSheet({ food = null, parent = null, onClose, onVariant, onOpenVariant }) {
  const { profile, loadPantry, pantryFoods } = useAppStore();
  const { showToast } = useToast();
  const editing = !!food;
  const variantMode = !!parent;
  const isDemo = profile?.id === 'demo-user';
  const variants = !variantMode && food ? variantsOf(pantryFoods, food) : [];
  const [way, setWay] = useState('descrever');
  const [description, setDescription] = useState('');
  const [confirmed, setConfirmed] = useState(food); // o que a Carol devolveu (ou o gravado)
  const [form, setForm] = useState(food ? toForm(food) : (parent ? { ...toForm(parent), name: '', variant_label: '' } : null));
  // A ficha como veio (aberta, ou acabada de confirmar pela Carol): o que mudou daí perde-se ao fechar.
  const [baseline, setBaseline] = useState(() => JSON.stringify(form));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [tried, setTried] = useState(false); // tentou guardar com um valor errado: todos dizem a sua frase

  const ask = async (payload) => {
    setBusy(true);
    setError('');
    try {
      const f = await sameAccount(confirmPantryFood(payload));
      setConfirmed(f);
      setForm(toForm(f));
      setBaseline(JSON.stringify(toForm(f)));
    } catch (e) {
      setError(e?.message || 'Não consegui ler este alimento.');
    } finally {
      setBusy(false);
    }
  };

  const onPhotos = async (e) => {
    const files = Array.from(e.target.files || []).slice(0, 3);
    e.target.value = '';
    if (!files.length) return;
    const images = [];
    for (const file of files) {
      try { images.push((await compressImage(file)).base64); } catch { /* foto ilegível: segue sem ela */ }
    }
    if (images.length) ask({ images, description: description.trim() || null });
  };

  const save = async () => {
    // Um valor fora do possível diz-se no campo e leva-se lá o foco, como no Perfil.
    const bad = pantryFormProblem(form);
    if (bad) {
      setTried(true);
      document.getElementById(`dsp-${bad.key}`)?.focus();
      return;
    }
    setBusy(true);
    setError('');
    try {
      if (variantMode) {
        if (isDemo) {
          // Modo demo: sem Supabase, a variante vive só no store.
          const st = useAppStore.getState();
          const label = String(form.variant_label || '').trim();
          if (!label) throw new Error('Diz qual é a variante (ex.: sem pele).');
          const num = (k) => Number(String(form[k]).replace(',', '.')) || 0;
          const row = { ...(food || { id: `demo-var-${Date.now()}`, times_seen: 0, in_pantry: true, parent_id: parent.id }),
            name: `${parent.name} ${label}`, name_key: foodKey(`${parent.name} ${label}`), variant_label: label,
            portion_grams: num('portion_grams') || parent.portion_grams, portion_label: form.portion_label || null,
            ...Object.fromEntries(EDITABLE_NUTRIENTS.map(({ key }) => [key, num(key)])) };
          st.setPantryFoods(food ? st.pantryFoods.map((f) => (f.id === food.id ? row : f)) : [...st.pantryFoods, row]);
        } else {
          await sameAccount(saveFoodVariant({ userId: profile?.id, parent, label: form.variant_label, values: form, existing: food }));
          await sameAccount(loadPantry?.());
        }
        showToast(editing ? 'Variante atualizada' : 'Variante guardada', { haptic: 'success' });
        onClose();
        return;
      }
      await sameAccount(savePantryFood({
        userId: profile?.id,
        values: { ...confirmed, ...form },
        confirmed,
        existing: food,
        source: confirmed?.from_label ? 'rotulo' : 'manual',
      }));
      await sameAccount(loadPantry?.());
      showToast(editing ? 'Alimento atualizado' : 'Guardado na despensa', { haptic: 'success' });
      onClose();
    } catch (e) {
      setError(e?.message || 'Não consegui guardar.');
    } finally {
      setBusy(false);
    }
  };

  /* Tirar sai logo da lista, com «Anular» (17.ª crítica, P1): apagava no servidor ao primeiro toque, com as
     variantes, sem aviso. Como os registos: só se apaga quando o aviso acaba. O foco vai à linha seguinte,
     ou ao «+»; com «Anular», à linha reposta. */
  const remove = () => {
    const st = useAppStore.getState();
    const before = st.pantryFoods || [];
    const gone = before.filter((f) => f.id === food.id || f.parent_id === food.id);
    const goneIds = new Set(gone.map((f) => f.id));
    const nextFocus = nextRowAfter(food.id);
    // A conta de quem tira (revisão da 17.ª): o aviso pode acabar já com outra conta.
    const userId = pantryAccount();
    hidePantryFoods([...goneIds], userId);
    const nVar = gone.length - 1;
    const message = variantMode ? 'Variante eliminada.' : `Tirado da despensa${nVar > 0 ? `, com ${nVar === 1 ? 'a variante' : `as ${nVar} variantes`}` : ''}.`;
    const restore = () => {
      unhidePantryFoods([...goneIds]);
      if (pantryAccount() !== userId) return; // a lista já é de outra conta
      const now = useAppStore.getState().pantryFoods || [];
      const nowById = new Map(now.map((f) => [f.id, f]));
      // Na ordem de antes, com a versão de agora (um loadPantry a meio pode ter trazido outra); os tirados
      // voltam como eram; o que entrou entretanto fica no fim.
      const back = before.map((f) => nowById.get(f.id) ?? (goneIds.has(f.id) ? f : null)).filter(Boolean);
      useAppStore.getState().setPantryFoods([...back, ...now.filter((f) => !before.some((b) => b.id === f.id))]);
    };
    let undone = false;
    showToast(message, {
      type: 'success',
      action: { label: 'Anular', onClick: () => { undone = true; restore(); showToast('Anulado.'); focusRow(food.id); } },
      onExpire: async () => {
        if (undone || isDemo) { if (isDemo) unhidePantryFoods([...goneIds]); return; }
        if (pantryAccount() !== userId) { unhidePantryFoods([...goneIds]); return; }
        try {
          await deletePantryFood(food.id, userId);
        } catch {
          if (pantryAccount() !== userId) { unhidePantryFoods([...goneIds]); return; }
          restore();
          showToast(variantMode ? 'Não consegui eliminar a variante. Voltou para a lista.' : 'Não consegui tirar da despensa. Voltou para a lista.', { type: 'error' });
          return;
        }
        // Apagado: um carregamento pedido antes ainda o podia trazer; fica escondido mais um minuto.
        try { await sameAccount(loadPantry?.()); } catch { /* a lista atualiza-se no próximo carregamento */ }
        setTimeout(() => unhidePantryFoods([...goneIds]), 60000);
      },
    });
    onClose();
    focusRow(nextFocus);
  };

  const field = (key, label, props = {}) => (
    <label className="v2-dsp-field">
      <span className="v2-dsp-lbl">{label}</span>
      <FieldInput
        id={`dsp-${key}`}
        value={form[key]}
        problem={pantryValueProblem(key, form)}
        showProblem={tried}
        onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
        className="v2-dsp-in"
        {...props}
      />
    </label>
  );

  /* Uma confirmação da Carol por guardar também é trabalho: perde-se ao fechar. */
  const dirty = (!!form && (JSON.stringify(form) !== baseline || (!editing && !!confirmed))) || (!form && !!description.trim());
  const nomeFalta = form && !String(variantMode ? form.variant_label : form.name).trim();
  const { requestClose, guardModal } = useCloseGuard({ dirty, onClose, onSave: save, busy, missing: !form ? 'Para guardar, a Carol ainda tem de confirmar o alimento.' : (nomeFalta ? 'Para guardar, falta o nome.' : null) });

  return (
    <>
    {guardModal}
    <PremiumModal isOpen onClose={requestClose} title={editing ? food.name : (variantMode ? `Nova variante · ${parent.name}` : 'Adicionar à despensa')} subtitle={editing ? undefined : (variantMode ? 'Os valores partem dos do genérico; ajusta-os.' : 'A Carol confirma os valores; tu podes ajustar.')} theme="nutri" variant="bottom-sheet" maxWidth="max-w-md">
      <div className="v2-dsp-form" data-testid="pantry-food-sheet">
        {!editing && !form && (
          <>
            <div className="v2-dsp-way">
              {[['descrever', 'Descrever', PencilLine], ['foto', 'Foto ao rótulo', Camera], ['galeria', 'Da galeria', ImagePlus]].map(([key, label, Icon]) => {
                const on = way === key;
                const inner = <><Icon size={22} aria-hidden="true" /><span>{label}</span></>;
                const cls = `v2-dsp-way-b${on ? ' is-on' : ''}`;
                return key === 'descrever' ? (
                  <button key={key} type="button" aria-pressed={on} onClick={() => setWay(key)} className={cls}>{inner}</button>
                ) : (
                  <label key={key} className={cls}>
                    {/* sr-only e não escondido: o campo do ficheiro chega-se pelo teclado. */}
                    <input type="file" accept="image/*" className="sr-only" multiple={key === 'galeria'} {...(key === 'foto' ? { capture: 'environment' } : {})} onChange={(e) => { setWay(key); onPhotos(e); }} disabled={busy} />
                    {inner}
                  </label>
                );
              })}
            </div>
            <label className="v2-dsp-field">
              <span className="v2-dsp-lbl">O que é, e a porção que costumas comer</span>
              <FieldTextarea
                rows={2}
                maxLength={300}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="ex.: pão de mistura do Lidl, uma fatia de 40 g"
                className="v2-dsp-in"
              />
            </label>
            <button
              type="button"
              onClick={() => ask({ description: description.trim() })}
              disabled={busy || !description.trim()}
              className="v2-fol-btn is-coach"
            >
              {busy ? <><Loader2 size={16} className="animate-spin" aria-hidden="true" /> A Carol está a ler…</> : 'Confirmar com a Carol'}
            </button>
          </>
        )}

        {form && (
          <>
            <p className="v2-dsp-ok">
              <Check size={16} aria-hidden="true" />
              {variantMode
                ? `Variante de ${parent.name}`
                : editing
                ? (food.edited_by_athlete ? 'Ajustado por ti' : `Confirmado pela Carol${fmtDate(food.updated_at) ? ` a ${fmtDate(food.updated_at)}` : ''}`)
                : `${confirmed?.from_label ? 'Rótulo lido' : 'Confirmado'} pela Carol · ajusta se precisares`}
            </p>
            {variantMode
              ? field('variant_label', 'Variante', { maxLength: 40, placeholder: 'sem pele' })
              : field('name', 'Nome', { maxLength: 120 })}
            <div className="v2-dsp-pair">
              {field('portion_grams', 'Porção habitual (g)', { inputMode: 'decimal' })}
              {field('portion_label', 'Chama-se (opcional)', { placeholder: '1 fatia', maxLength: 40 })}
            </div>
            <div>
              <span className="v2-dsp-lbl">Por 100 g</span>
              <div className="v2-dsp-macros">
                {EDITABLE_NUTRIENTS.map(({ key, label }) => (
                  <label key={key}>
                    <FieldInput
                      id={`dsp-${key}`}
                      aria-label={`${label} por 100 g`}
                      inputMode="decimal"
                      problem={pantryValueProblem(key, form)}
                      showProblem={tried}
                      value={form[key]}
                      onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))}
                      className="v2-dsp-in is-num"
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>
            </div>
            <MicrosNote food={editing ? food : (variantMode ? parent : confirmed)} fresh={!editing && !variantMode} />
            {!variantMode && editing && (
              <div data-testid="pantry-variants" className="v2-dsp-sep">
                <div>
                  <span className="v2-dsp-lbl">Variantes</span>
                  {variants.length > 0 && (
                    <ul className="v2-dsp-list">
                      {variants.map((v) => (
                        <li key={v.id}>
                          <button type="button" onClick={() => onOpenVariant?.(v)} className="v2-row v2-dsp-row">
                            <span className="v2-dsp-row-m">
                              <span className="v2-dsp-row-t">{v.variant_label}</span>
                              <span className="v2-dsp-row-s">{Math.round(Number(v.calories_per_100g) || 0)} kcal/100 g</span>
                            </span>
                            <ChevronRight size={16} aria-hidden="true" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                {onVariant && (
                  <button type="button" onClick={() => onVariant(food)} className="v2-dsp-more">
                    + Acrescentar variante
                  </button>
                )}
              </div>
            )}
            {editing && variants.length > 0 && (
              <p className="v2-dsp-note">
                Tirar este alimento da despensa tira também as {variants.length} variantes.
              </p>
            )}
            {editing && (
              <p className="v2-dsp-note">
                Um valor que mudes passa a ser o que a Carol usa. As refeições já guardadas não mudam.
              </p>
            )}
          </>
        )}

        {error && <p role="alert" className="v2-dsp-err">{error}</p>}

        {form && (
          <div className="v2-fol-actions">
            <button type="button" onClick={save} disabled={busy || !String(variantMode ? form.variant_label : form.name).trim()} className="v2-fol-btn">
              {busy ? 'A guardar…' : (editing ? 'Guardar alterações' : 'Guardar')}
            </button>
            {editing && (
              <button type="button" onClick={remove} disabled={busy} className="v2-fol-btn is-danger-quiet">
                {variantMode ? 'Eliminar variante' : 'Tirar da despensa'}
              </button>
            )}
          </div>
        )}
      </div>
    </PremiumModal>
    </>
  );
}
