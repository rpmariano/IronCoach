/* O conselho para a próxima vez, da avaliação da técnica (specs/avaliar-tecnica.md): por conta e por exercício, só o
   id do ponto e o dia. Nem imagem, nem vídeo, nem medidas. Fica neste telemóvel e sai ao terminar a sessão. */
const PREFIX = 'ironcoach:tecnica:';
const keyOf = (userId) => `${PREFIX}${userId || 'sem-conta'}`;

// Sem storage (cheio, ou modo privado), vale ao menos até a app fechar.
const memory = new Map();

function readAll(userId) {
  if (memory.has(keyOf(userId))) return memory.get(keyOf(userId));
  try {
    const all = JSON.parse(localStorage.getItem(keyOf(userId)) || 'null');
    if (all && typeof all === 'object') return all;
  } catch { /* sem storage, ou estragado */ }
  return {};
}

function writeAll(userId, all) {
  const key = keyOf(userId);
  try {
    if (Object.keys(all).length) localStorage.setItem(key, JSON.stringify(all));
    else localStorage.removeItem(key);
    memory.delete(key);
  } catch { memory.set(key, all); }
}

/** { point, date } do último conselho guardado neste exercício, ou null. */
export function readTechniqueAdvice(userId, exerciseId) {
  const saved = readAll(userId)[exerciseId];
  return saved && typeof saved.point === 'string' && typeof saved.date === 'string' ? { point: saved.point, date: saved.date } : null;
}

export function saveTechniqueAdvice(userId, exerciseId, { point, date }) {
  writeAll(userId, { ...readAll(userId), [exerciseId]: { point, date } });
}

/** O ponto passou a «Está bem»: o conselho já não serve. */
export function dropTechniqueAdvice(userId, exerciseId) {
  const { [exerciseId]: gone, ...rest } = readAll(userId);
  if (gone) writeAll(userId, rest);
}

/** Ao terminar a sessão e na troca de conta: saem os de todas as contas. */
export function clearTechniqueAdvice() {
  memory.clear();
  try {
    Object.keys(localStorage).filter((k) => k.startsWith(PREFIX)).forEach((k) => localStorage.removeItem(k));
  } catch { /* sem storage */ }
}
