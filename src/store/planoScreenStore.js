import { create } from 'zustand';
import { accountIdOf } from '../utils/accountId';

/* As semanas abertas n'O plano e o «Registar» de onde se saiu (20.ª crítica, P2): viviam no ecrã, e
   registar um dia e voltar fechava a semana, rolava para hoje e punha o foco no título. Store à parte,
   como o homeDayStore. Vale só no dia em que se guardou. `back`: o data-testid do botão a que o foco volta. */
export const usePlanoScreenStore = create((set) => ({
  saved: null, // { today, openWeeks: string[], back: string | null }
  save: (saved) => set({ saved }),
  reset: () => set({ saved: null }),
}));

/* Revisão do bloco B, B: o que se lembrou é do regresso de um registo a O plano. Mudar de separador ou de conta
   esquece-o (o store não se limpava ao mudar de conta). O store da app chega de fora (PlanoScreen): importá-lo
   aqui carregava-o no setupTests, antes dos mocks de cada teste. */
const vigiados = new WeakSet();
export function forgetOnTabOrAccountChange(appStore) {
  if (!appStore?.subscribe || vigiados.has(appStore)) return;
  vigiados.add(appStore);
  const chave = (st) => `${st?.activeTab}|${accountIdOf(st) || ''}`;
  let antes = chave(appStore.getState());
  appStore.subscribe((st) => {
    const agora = chave(st);
    if (agora === antes) return;
    antes = agora;
    if (usePlanoScreenStore.getState().saved) usePlanoScreenStore.getState().reset();
  });
}
