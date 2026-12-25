import React from 'react';
import { Sunrise, Apple, Salad, Cherry, UtensilsCrossed, Coffee, Utensils } from 'lucide-react';
import { Sheet } from '../shared/Sheet';
import { mealsForDay, formatWeekday } from '../../utils/homeModels';
import '../../styles/v2-plano.css';

/* A persiana das 6 refeições (mock "Persiana · as 6 refeições"): eyebrow
   "Sugestão alimentar · domingo", total em kcal, lista com ícone por
   refeição — as principais na cor da nutrição, os lanches apagados — e o
   racional da Carol no fim.
   Design v2 (2026-12-07): a folha plana (v2-plano.css), o total em .v2-num, as refeições
   separadas pela régua e o racional na linha da Carol (o traço ciano). */
const ICON = { 'pequeno-almoco': Sunrise, 'lanche-manha': Apple, almoco: Salad, lanche: Cherry, jantar: UtensilsCrossed, ceia: Coffee };
const MAIN = new Set(['pequeno-almoco', 'almoco', 'jantar']);

export default function MealSheet({ day, onClose }) {
  const model = mealsForDay(day?.items);
  const weekday = formatWeekday(day?.dateISO);
  return (
    <Sheet
      // O «voltar» fecha-a sem mudar de ecrã: O plano fica onde estava (revisão do reporScroll).
      keepScrollOnBack
      eyebrow={`Sugestão alimentar · ${weekday}`}
      eyebrowTone="v2-ink2"
      title={model?.kcal ? (
        <span className="v2-plano-kcal">
          <b className="v2-num">~{model.kcal}</b>
          <span>kcal</span>
        </span>
      ) : (
        <span className="v2-plano-meal-t0">O que a Carol sugere</span>
      )}
      onClose={onClose}
      testId="meal-sheet"
    >
      {!model ? (
        <p className="v2-plano-meal-none">Sem sugestão para este dia.</p>
      ) : (
        <>
          <div>
            {model.meals.map((m, i) => {
              const Icon = ICON[m.tipo] || Utensils;
              const main = MAIN.has(m.tipo);
              return (
                <div key={`${m.tipo || m.label}-${i}`} className={`v2-plano-meal${main ? ' is-main' : ''}`}>
                  <span className="v2-plano-meal-i" aria-hidden="true"><Icon size={18} /></span>
                  <div className="v2-plano-meal-b">
                    <div className="v2-plano-meal-l">{m.label}</div>
                    <p className="v2-plano-meal-x">{m.texto}</p>
                  </div>
                </div>
              );
            })}
            {/* O texto livre do dia («Reforça hidratos ao longo do dia», dev-back 9b18dc39): por baixo das
                refeições, com o rótulo que o texto livre já tem quando vem sozinho. */}
            {model.textoLivre && (
              <div className="v2-plano-meal" data-testid="meal-sheet-livre">
                <span className="v2-plano-meal-i" aria-hidden="true"><Utensils size={18} /></span>
                <div className="v2-plano-meal-b">
                  <div className="v2-plano-meal-l">Sugestão</div>
                  <p className="v2-plano-meal-x">{model.textoLivre}</p>
                </div>
              </div>
            )}
          </div>
          {model.racional && (
            <div className="v2-say v2-plano-meal-why">
              <i aria-hidden="true" />
              <p><span className="v2-who">Racional.</span> {model.racional}</p>
            </div>
          )}
          <p className="v2-plano-meal-foot">
            Sugestão, não prescrição. Ajusta ao que te cai bem; em dúvida clínica, fala com um nutricionista.
          </p>
        </>
      )}
    </Sheet>
  );
}
