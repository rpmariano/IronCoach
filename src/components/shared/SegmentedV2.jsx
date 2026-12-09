import React from 'react';
import { haptic } from '../../utils/haptics';
import { panelIdOf } from '../../utils/tabPanels';

/* O seletor plano do Design v2 (direção C, .seg): dois a cinco segmentos num painel, o ativo com o
   fundo do filete. Sem pílula animada, sem vidro, sem a cor do módulo. A mesma interface do SubNav
   (items, activeIndex, onChange) e o mesmo aria-current, para trocar um pelo outro.

   Com `tabs` ({ idPrefix, panelId }) é um conjunto de separadores (padrão WAI-ARIA): tablist, cada
   segmento um tab com aria-selected, só o ativo no Tab, e as setas, Home e End a mudar de separador
   (o Armário e a Despensa, lote 4 do r32). O escolhido é sempre a classe .is-on: uma só regra no
   v2.css (.v2-seg button.is-on) para todos os sítios.

   O pai pode recusar a mudança (o Perfil com alterações por gravar abre o aviso): o onChange
   devolve false. Aí o foco não salta para um separador que não ficou escolhido, fica no que
   continua selecionado (lote 7, nota do revisor). */
export default function SegmentedV2({ items, activeIndex, onChange, label, testId = 'subnav', tabs = null, className = '' }) {
  const escolher = (i) => {
    if (i !== activeIndex) haptic('select');
    return onChange?.(i, items[i]) !== false;
  };
  const tabId = (item, i) => `${tabs.idPrefix}-${item.key ?? i}`;
  const onKeyDown = tabs ? (e) => {
    const n = items.length;
    const next = e.key === 'ArrowRight' ? (activeIndex + 1) % n
      : e.key === 'ArrowLeft' ? (activeIndex - 1 + n) % n
        : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1;
    if (next < 0) return;
    e.preventDefault();
    const foco = escolher(next) ? next : activeIndex;
    document.getElementById(tabId(items[foco], foco))?.focus();
  } : undefined;

  return (
    <div
      className={`v2-seg ${className}`.trim()}
      role={tabs ? 'tablist' : 'group'}
      aria-label={label}
      data-testid={testId}
      onKeyDown={onKeyDown}
    >
      {items.map((item, i) => {
        const active = i === activeIndex;
        const papel = tabs
          // Sem `panelId` (um painel por separador: os carrosséis, utils/tabPanels.js), cada um controla o seu.
          ? { role: 'tab', id: tabId(item, i), 'aria-selected': active, 'aria-controls': tabs.panelId || panelIdOf(tabs.idPrefix, item.key ?? i), tabIndex: active ? 0 : -1 }
          : { 'aria-current': active ? 'page' : undefined };
        return (
          <button
            key={item.key ?? i}
            type="button"
            className={active ? 'is-on' : undefined}
            {...papel}
            onClick={() => escolher(i)}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
