import { useAppStore } from '../store';
import { accountIdOf } from './accountId';

/* Os alimentos tirados da despensa à espera do «Anular» (revisão da 17.ª crítica). Como os registos
   (recordDeletion.js): enquanto esperam, um loadPantry a meio não os traz de volta; e são da conta que
   os tirou: mudada a conta, esquecem-se e nada se apaga. */

const hidden = new Map(); // id -> userId
let watching = false;

export const pantryAccount = () => accountIdOf(useAppStore.getState());

function strip() {
  if (!hidden.size) return;
  const uid = pantryAccount();
  for (const [id, owner] of hidden) if (owner !== uid) hidden.delete(id);
  const rows = useAppStore.getState().pantryFoods || [];
  if (rows.some((r) => hidden.has(r.id))) useAppStore.setState({ pantryFoods: rows.filter((r) => !hidden.has(r.id)) });
}

export function hidePantryFoods(ids, userId) {
  if (!watching) { useAppStore.subscribe(strip); watching = true; }
  for (const id of ids) hidden.set(id, userId);
  strip();
}

export function unhidePantryFoods(ids) {
  for (const id of ids) hidden.delete(id);
}

/** Só para os testes: cada um começa sem alimentos escondidos. */
export function resetPantryHidden() { hidden.clear(); }
