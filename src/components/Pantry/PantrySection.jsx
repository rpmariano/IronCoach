import React, { useEffect, useMemo, useState } from 'react';
import { useFeature } from '../../utils/features';
import { Search, Plus, ChevronRight, Pencil } from 'lucide-react';
import { useAppStore } from '../../store';
import PantryFoodSheet from './PantryFoodSheet';
import FoodRuleSheet from './FoodRuleSheet';
import MealTemplateSheet from './MealTemplateSheet';
import SegmentedV2 from '../shared/SegmentedV2';
import { foodSubline, foodKey, isDishlessRule, isQuantityRule, ruleInfo, ruleLabel, templateItems, templateTotals, topLevelFoods, variantsOf, visibleRules } from '../../utils/pantry';
import { mealTypeLabel } from '../../utils/nutrition';
import '../../styles/v2-perfil-seccoes.css';
import '../../styles/v2-despensa.css';

/* A despensa, no Armário do Perfil (bugs #48/#52, fase C; mockup "Despensa e
   perguntas da Carol", ecrãs 6 e 7). Dois separadores: os alimentos que a
   Carol já conhece — os mais usados primeiro, sem distinguir de onde vieram
   («não entendo a necessidade de ter ícones diferentes») — e como o atleta
   cozinha, o que ela já não pergunta. Tocar num alimento abre-o para
   ajustar; "+" adiciona por descrição, foto do rótulo ou galeria.
   Design v2 (lote 3, 2026-12-07): um painel do Perfil (.v2-pfs-sec), as linhas
   separadas por filetes, a Carol com o filete dela; o resto em v2-despensa.css. */
export default function PantrySection() {
  const { pantryFoods: storedFoods, foodRules: storedRules, mealTemplates: storedTemplates, pantryUserId, session, profile, loadPantry } = useAppStore();
  // A despensa em memória pode ser de outra conta (sessão trocada sem
  // recarregar): até chegar a de quem está, fica vazia.
  const myId = session?.user?.id || profile?.id;
  const mine = !myId || pantryUserId === myId;
  const pantryFoods = mine ? storedFoods : null;
  const foodRules = mine ? storedRules : null;
  const mealTemplates = mine ? (storedTemplates || []) : [];
  const [tabState, setTab] = useState('alimentos');
  /* A despensa avançada tem interruptor (v1 lite): desligada, ficam só os alimentos (a despensa
     básica e os frequentes) — sem as regras («Como cozinhas») nem os modelos de refeição. */
  const advanced = useFeature('pantry_advanced');
  const tab = advanced ? tabState : 'alimentos';
  const [query, setQuery] = useState('');
  const [foodSheet, setFoodSheet] = useState(null); // { food, parent? } | { food: null } (novo) | { food: null, parent } (variante nova)
  const [ruleSheet, setRuleSheet] = useState(null); // { rule } | { rule: null } (nova)
  const [templateSheet, setTemplateSheet] = useState(null); // { template } | { template: null } (nova)

  useEffect(() => { loadPantry?.(); }, [loadPantry]);

  const rules = visibleRules(foodRules);
  const foods = useMemo(() => {
    const q = foodKey(query);
    // Bug #87: as variantes vivem sob o genérico; a procura apanha-o também por elas.
    return [...topLevelFoods(pantryFoods)]
      .filter((f) => !q || String(f.name_key || '').includes(q)
        || variantsOf(pantryFoods, f).some((v) => String(v.name_key || '').includes(q)))
      .sort((a, b) => (b.times_seen || 0) - (a.times_seen || 0));
  }, [pantryFoods, query]);
  const despensaTabs = [
    { key: 'alimentos', label: `Alimentos · ${topLevelFoods(pantryFoods).length}` },
    { key: 'cozinhar', label: `Como cozinhas · ${rules.length}` },
    { key: 'refeicoes', label: `Refeições · ${mealTemplates.length}` },
  ];
  // Com os separadores, o painel diz qual deles o nomeia; sem eles (a despensa básica) é só a lista.
  const painel = advanced ? { id: 'despensa-painel', 'aria-labelledby': `despensa-tab-${tab}` } : {};

  return (
    <section className="v2-pfs-sec" data-testid="pantry-section" aria-labelledby="despensa-t">
      <h3 id="despensa-t" className="v2-sec-h">Despensa</h3>
      <p className="v2-pfs-p">
        O que a Carol já conhece do que comes e de como cozinhas. Não volta a analisar nem a perguntar.
      </p>

      {advanced && (
      <SegmentedV2
        items={despensaTabs}
        activeIndex={despensaTabs.findIndex((t) => t.key === tab)}
        onChange={(i, t) => setTab(t.key)}
        label="Despensa"
        testId="despensa-tabs"
        className="v2-dsp-tabs"
        tabs={{ idPrefix: 'despensa-tab', panelId: 'despensa-painel' }}
      />
      )}

      {tab === 'alimentos' ? (
        <div role="tabpanel" className="v2-dsp-panel" {...painel}>
          <div className="v2-dsp-searchrow">
            <label className="v2-dsp-search">
              <Search size={16} aria-hidden="true" />
              <span className="sr-only">Procurar alimento</span>
              {/* O label já é a caixa: o input fica nu (o bg-transparent tira-o do poço do .data-form). */}
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Procurar alimento"
                className="bg-transparent"
              />
            </label>
            <button
              type="button"
              aria-label="Adicionar alimento à despensa"
              data-testid="pantry-add-food"
              onClick={() => setFoodSheet({ food: null })}
              className="v2-pfs-add"
            >
              <Plus size={20} />
            </button>
          </div>

          {foods.length === 0 ? (
            <p className="v2-dsp-empty">
              {query ? 'Nada com esse nome na despensa.' : 'Ainda vazia. Um alimento entra à segunda vez que o comes, ou logo, se fotografares o rótulo ou o adicionares aqui.'}
            </p>
          ) : (
            <ul className="v2-dsp-list" aria-label="Alimentos da despensa">
              {foods.map((f) => (
                <li key={f.id}>
                  <button type="button" data-food-id={f.id} onClick={() => setFoodSheet({ food: f })} className="v2-row v2-dsp-row">
                    <span className="v2-dsp-row-m">
                      <span className="v2-dsp-row-t">{f.name}</span>
                      <span className="v2-dsp-row-s">{foodSubline(f)}</span>
                    </span>
                    <ChevronRight size={18} aria-hidden="true" />
                  </button>
                  {variantsOf(pantryFoods, f).length > 0 && (
                    <ul className="v2-dsp-vars" aria-label={`Variantes de ${f.name}`} data-testid="pantry-variant-list">
                      {variantsOf(pantryFoods, f).map((v) => (
                        <li key={v.id}>
                          <button type="button" data-food-id={v.id} onClick={() => setFoodSheet({ food: v, parent: f })} className="v2-row v2-dsp-row">
                            <span className="v2-dsp-row-m">
                              <span className="v2-dsp-row-t">{v.variant_label}</span>
                              <span className="v2-dsp-row-s">{foodSubline(v)}</span>
                            </span>
                            <ChevronRight size={16} aria-hidden="true" />
                          </button>
                        </li>
                      ))}
                      <li>
                        <button type="button" onClick={() => setFoodSheet({ food: null, parent: f })} className="v2-dsp-more">
                          + Variante
                        </button>
                      </li>
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          )}
          <p className="v2-dsp-note">
            Cada alimento que entra aqui é confirmado pela Carol, e podes ajustar os valores à mão. Numa refeição, já não volta a ser analisado.
          </p>
        </div>
      ) : tab === 'refeicoes' ? (
        <div role="tabpanel" className="v2-dsp-panel" {...painel}>
          {/* Bug #63 (fase D, 2026-10-17): refeições feitas de alimentos da
              despensa, com as gramas — no registo, um toque preenche a lista. */}
          <div className="v2-dsp-say">
            <i aria-hidden="true" />
            <p>Junta alimentos da despensa numa refeição. Ao registar, tocas nela e a lista fica feita, sem estimar nada.</p>
          </div>
          {mealTemplates.length === 0 ? (
            <p className="v2-dsp-empty">Ainda não tens refeições guardadas.</p>
          ) : (
            <ul className="v2-dsp-list" aria-label="Refeições predefinidas">
              {[...mealTemplates].sort((a, b) => (b.times_used || 0) - (a.times_used || 0)).map((t) => {
                const tot = templateTotals(t, pantryFoods);
                const n = templateItems(t).length;
                return (
                  <li key={t.id}>
                    <button type="button" onClick={() => setTemplateSheet({ template: t })} className="v2-row v2-dsp-row">
                      <span className="v2-dsp-row-m">
                        <span className="v2-dsp-row-t">{t.name}</span>
                        <span className="v2-dsp-row-s">
                          {[`${n} ${n === 1 ? 'alimento' : 'alimentos'}`, tot.known ? `${tot.kcal} kcal` : null, t.default_meal_type ? mealTypeLabel(t.default_meal_type) : null].filter(Boolean).join(' · ')}
                        </span>
                      </span>
                      <ChevronRight size={18} aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <button type="button" data-testid="pantry-add-template" onClick={() => setTemplateSheet({ template: null })} className="v2-dsp-more">
            + Nova refeição
          </button>
        </div>
      ) : (
        <div role="tabpanel" className="v2-dsp-panel" {...painel}>
          <div className="v2-dsp-say">
            <i aria-hidden="true" />
            <p>Isto é o que já não te pergunto: como cozinhas e quanto costumas pôr. Guardo à segunda resposta igual, ou quando o escreves nas observações. Se estiver errado, corrige aqui.</p>
          </div>
          {/* #109: as regras aprendidas sobre estes não aparecem — ela já não as usa. */}
          <p data-testid="pantry-additions-note" className="v2-dsp-note">
            Manteiga, azeite, óleo e molhos pergunto sempre, a não ser que mo digas no registo ou aqui.
          </p>
          {rules.length === 0 ? (
            <p className="v2-dsp-empty">Ainda não sei nada de como cozinhas.</p>
          ) : (
            <>
              {/* Fase C dos #58/#66 (2026-10-17): os hábitos de quantidade
                  ("manteiga · quantidade") à parte, só com o nome do alimento. */}
              {[['Como cozinhas', rules.filter((r) => !isQuantityRule(r))], ['Quanto costumas pôr', rules.filter(isQuantityRule)]]
                .filter(([, list]) => list.length > 0)
                .map(([title, list]) => (
                  <div key={title}>
                    {rules.some(isQuantityRule) && <h4 className="v2-sec-sub">{title}</h4>}
                    <ul className="v2-dsp-list" aria-label={title}>
                      {list.map((r) => (
                        <li key={r.id} className={`v2-dsp-rule${r.status === 'varia' ? ' is-varia' : ''}`}>
                          <span className="v2-dsp-row-m">
                            <span className="v2-dsp-rule-l">{ruleLabel(r)}</span>
                            <span className="v2-dsp-rule-v">{r.status === 'varia' ? 'Varia' : r.value}</span>
                            <span className="v2-dsp-rule-i">
                              {/* Bug #74: aprendido sem prato — ela já não o usa. */}
                              {isDishlessRule(r) ? 'Sem prato: já não uso. Diz-me em que prato, ou elimina' : ruleInfo(r)}
                            </span>
                          </span>
                          <button type="button" aria-label={`Corrigir ${ruleLabel(r)}${isQuantityRule(r) ? ' (quantidade)' : ''}`} onClick={() => setRuleSheet({ rule: r })} className="v2-dsp-icon">
                            <Pencil size={17} />
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
            </>
          )}
          <button type="button" onClick={() => setRuleSheet({ rule: null })} className="v2-dsp-more">
            + Dizer-lhe como cozinho uma coisa
          </button>
        </div>
      )}

      {foodSheet && (
        <PantryFoodSheet
          key={foodSheet.food?.id ?? `novo-${foodSheet.parent?.id ?? ''}`}
          food={foodSheet.food}
          parent={foodSheet.parent || null}
          onClose={() => setFoodSheet(null)}
          onVariant={(p) => setFoodSheet({ food: null, parent: p })}
          onOpenVariant={(v) => setFoodSheet({ food: v, parent: foodSheet.food })}
        />
      )}
      {ruleSheet && <FoodRuleSheet rule={ruleSheet.rule} onClose={() => setRuleSheet(null)} />}
      {templateSheet && <MealTemplateSheet template={templateSheet.template} onClose={() => setTemplateSheet(null)} />}
    </section>
  );
}
