import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import PremiumModal from '../shared/PremiumModal';
import { useAppStore } from '../../store';
import { sameAccount } from '../../utils/accountScope';
import { useToast } from '../shared/ToastProvider';
import { deleteMealTemplate, foodKey, isKnownFood, pantrySuggestions, portionText, saveMealTemplate, templateItems, templateTotals, toNumber } from '../../utils/pantry';
import { MEAL_TYPE_OPTIONS } from '../../utils/nutrition';
import { FieldInput, badFieldIn } from '../shared/registration/Field';
import { gramsProblem } from '../../utils/mealRead';
import Chip from '../shared/Chip';
import '../../styles/v2-folhas.css';
import '../../styles/v2-despensa.css';

/* Criar ou ajustar uma refeição predefinida (bug #63, fase D, 2026-10-17;
   specs/carol-quantidades-habitos-refeicoes.md §5.2): um nome, o tipo de
   refeição sugerido e os alimentos da despensa com as gramas. No registo,
   tocar nela preenche a lista de alimentos. */
/* `initial` (fase 2 do #63, 2026-10-18): uma refeição NOVA já preenchida —
   "Guardar como refeição" no cartão de uma refeição registada.
   Design v2 (lote 3, 2026-12-07): os alimentos em linhas com filete, os tipos em Chip, os
   botões das folhas; o resto em v2-despensa.css. */
export default function MealTemplateSheet({ template = null, initial = null, onClose }) {
  const start = template ?? initial;
  const { profile, pantryFoods, pantryLoaded, loadPantry } = useAppStore();
  // Aberta do Calendário ("Guardar como refeição"), a despensa pode ainda
  // não estar lida: sem ela, a pesquisa dizia "nada com esse nome" e os
  // totais não apareciam (revisão pré-master).
  useEffect(() => { if (!pantryLoaded) loadPantry?.(); }, [pantryLoaded, loadPantry]);
  const { showToast } = useToast();
  const [name, setName] = useState(start?.name ?? '');
  const [mealType, setMealType] = useState(start?.default_meal_type ?? '');
  const [items, setItems] = useState(() => templateItems(start).map((it, i) => ({ ...it, key: `${i}`, grams: it.grams != null ? String(it.grams) : '' })));
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // O nome sugerido seleciona-se só no 1.º foco: voltar ao campo para corrigir
  // uma letra não pode apagar o nome todo à primeira tecla.
  const selectedOnce = useRef(false);

  const suggestions = pantrySuggestions(query, pantryFoods)
    .filter((f) => !items.some((it) => foodKey(it.name) === f.name_key));
  const totals = templateTotals({ items: items.map((it) => ({ name: it.name, grams: toNumber(it.grams) })) }, pantryFoods);

  const addFood = (food) => {
    setItems((prev) => [...prev, {
      key: `${Date.now()}-${prev.length}`, food_id: food.id ?? null, name: food.name,
      grams: Number(food.portion_grams) > 0 ? String(Math.round(Number(food.portion_grams))) : '',
    }]);
    setQuery('');
  };

  const run = async (fn, done) => {
    setBusy(true);
    setError('');
    try {
      await sameAccount(fn());
      await sameAccount(loadPantry?.());
      showToast(done);
      onClose();
    } catch (e) {
      setError(e?.message || 'Não consegui guardar.');
      setBusy(false);
    }
  };

  const num = (n) => String(n).replace('.', ',');

  return (
    <PremiumModal isOpen onClose={onClose} title={template ? template.name : 'Nova refeição'} subtitle="Os alimentos, com as gramas" theme="nutri" variant="bottom-sheet" maxWidth="max-w-md">
      <div className="v2-dsp-form" data-testid="meal-template-sheet">
        <label className="v2-dsp-field" htmlFor="template-name">
          <span className="v2-dsp-lbl">Nome (ex.: Pequeno-almoço de treino)</span>
          <FieldInput id="template-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)}
            // Nova a partir de uma refeição: o nome vem sugerido e selecionado, pronto a trocar.
            autoFocus={!!initial && !template} onFocus={(e) => { if (initial && !template && !selectedOnce.current) { selectedOnce.current = true; e.target.select(); } }} className="v2-dsp-in" />
        </label>

        <div>
          <span id="template-type" className="v2-dsp-lbl">Costuma ser ao (opcional)</span>
          <div role="group" aria-labelledby="template-type" className="flex flex-wrap gap-1.5">
            {MEAL_TYPE_OPTIONS.map((t) => {
              const on = mealType === t.key;
              return (
                <Chip key={t.key} type="button" variant="nutrition" active={on} aria-pressed={on} onClick={() => setMealType(on ? '' : t.key)} className="text-[13.5px] px-3">
                  {t.label}
                </Chip>
              );
            })}
          </div>
        </div>

        {items.length > 0 && (
          <ul className="v2-dsp-list" aria-label="Alimentos da refeição">
            {items.map((it) => (
              <li key={it.key} className="v2-dsp-item">
                <span className="v2-dsp-row-m">
                  <span className="v2-dsp-row-t">{it.name}</span>
                  {/* Vindo de "Guardar como refeição", pode não estar na despensa:
                      ao usar a refeição, a Carol estima-o (sem os valores dela). */}
                  {pantryLoaded && !isKnownFood(it.name, pantryFoods) && (
                    <span className="v2-dsp-row-s">fora da despensa · a Carol estima</span>
                  )}
                </span>
                <label className="v2-dsp-grams">
                  <FieldInput type="number" min="1" step="1" inputMode="numeric" value={it.grams} problem={gramsProblem(it.grams)} aria-label={`Gramas de ${it.name}`}
                    onChange={(e) => setItems((prev) => prev.map((x) => (x.key === it.key ? { ...x, grams: e.target.value } : x)))}
                    className="v2-dsp-in" />
                  <span>g</span>
                </label>
                <button type="button" aria-label={`Tirar ${it.name}`} onClick={() => setItems((prev) => prev.filter((x) => x.key !== it.key))} className="v2-dsp-icon">
                  <X size={16} />
                </button>
              </li>
            ))}
          </ul>
        )}
        {items.length > 0 && totals.known > 0 && (
          <p className="v2-dsp-totals" data-testid="meal-template-totals">
            <b>{totals.kcal}</b> kcal · <abbr title="proteína" aria-label="proteína">P</abbr> <b>{num(totals.protein)}</b> g · <abbr title="hidratos" aria-label="hidratos">H</abbr> <b>{num(totals.carbs)}</b> g · <abbr title="gordura" aria-label="gordura">G</abbr> <b>{num(totals.fat)}</b> g
            {totals.known < totals.total ? ` (${totals.known} de ${totals.total} alimentos com gramas)` : ''}
          </p>
        )}

        <label className="v2-dsp-field" htmlFor="template-food">
          <span className="v2-dsp-lbl">Juntar alimento da despensa</span>
          <FieldInput id="template-food" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Procurar na despensa" className="v2-dsp-in" />
        </label>
        {suggestions.length > 0 && (
          <div role="listbox" aria-label="Da tua despensa" className="v2-dsp-sugg">
            {suggestions.map((f) => (
              <button key={f.id ?? f.name_key} type="button" role="option" aria-selected={false} onClick={() => addFood(f)} className="v2-row v2-dsp-row">
                <span className="v2-dsp-row-m">
                  <span className="v2-dsp-row-t">{f.name}</span>
                  {portionText(f) && <span className="v2-dsp-row-s">{portionText(f)}</span>}
                </span>
              </button>
            ))}
          </div>
        )}
        {query.trim() && suggestions.length === 0 && (
          <p className="v2-dsp-note">Nada com esse nome na despensa. Junta-o primeiro em Alimentos.</p>
        )}

        {error && <p role="alert" className="v2-dsp-err">{error}</p>}
        <div className="v2-fol-actions">
          <button
            type="button"
            disabled={busy || !name.trim() || items.length === 0}
            onClick={(e) => {
              // Umas gramas que não se leem diziam-se no campo e gravavam-se em branco.
              const bad = badFieldIn(e.currentTarget.closest('[role="dialog"]'));
              if (bad) { setError(bad.message); bad.el.focus(); return; }
              run(() => saveMealTemplate({
              userId: profile?.id, existing: template,
              values: { name, default_meal_type: mealType || null, items: items.map(({ food_id, name: n, grams }) => ({ food_id, name: n, grams })) },
            }), 'Refeição guardada');
            }}
            className="v2-fol-btn"
          >
            Guardar
          </button>
          {template && (
            <button type="button" disabled={busy} onClick={() => run(() => deleteMealTemplate(template.id), 'Refeição eliminada')} className="v2-fol-btn is-danger-quiet">
              Eliminar refeição
            </button>
          )}
        </div>
      </div>
    </PremiumModal>
  );
}
