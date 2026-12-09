/* Os separadores deslizantes (.tab-swipe-carousel: o Perfil, a Evolução, o hub da prova) como
   separadores de verdade (6.ª crítica, P2): as páginas ficam todas montadas, lado a lado, e as
   escondidas continuavam no Tab (no Perfil, 18 controlos fora do ecrã; no hub o Tab chegava a
   «Eliminar prova»). Cada página é um tabpanel ligado ao seu separador, e as inativas ficam
   `inert`: fora do Tab e do leitor de ecrã, sem deixarem de estar montadas. */

import { useLayoutEffect, useRef } from 'react';

/** O id do separador (o mesmo que SegmentedV2 e SubNav dão com `tabs`). */
export const tabIdOf = (prefix, key) => `${prefix}-${key}`;

/** O id da página que o separador controla. */
export const panelIdOf = (prefix, key) => `${prefix}-panel-${key}`;

/** Os atributos de uma página: tabpanel, aria-labelledby e `inert` quando não é a ativa. */
export function tabPanelProps(prefix, key, active) {
  return {
    id: panelIdOf(prefix, key),
    role: 'tabpanel',
    'aria-labelledby': tabIdOf(prefix, key),
    inert: !active,
  };
}

/** Quando a página ativa muda e o foco estava na que fica `inert` (um deslize com o foco num campo
 *  dela), o foco volta ao separador ativo em vez de cair no body (revisão de 489e743d). Corre antes
 *  da pintura, com o foco ainda na página que sai. */
export function useReturnFocusToTab(prefix, activeKey) {
  const prev = useRef(activeKey);
  useLayoutEffect(() => {
    const before = prev.current;
    prev.current = activeKey;
    if (before === activeKey || before == null) return;
    const saiu = typeof document !== 'undefined' && document.getElementById(panelIdOf(prefix, before));
    if (saiu && saiu.contains(document.activeElement)) {
      document.getElementById(tabIdOf(prefix, activeKey))?.focus();
    }
  }, [prefix, activeKey]);
}
