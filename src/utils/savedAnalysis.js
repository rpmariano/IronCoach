/* A análise da Carol de um registo gravado, para a folha que abre ao guardar (pedido do Rui, 2026-12-24).
   Os mesmos campos que os cartões mostram: na corrida, a ordem do RunCard; na avaliação, ai_summary; no
   ginásio e na refeição, coach_notes. */
export function savedAnalysisText(type, record) {
  if (!record) return '';
  const text = type === 'run'
    ? (record.coach_notes || record.ai_analysis || record.coach_analysis)
    : type === 'body' ? record.ai_summary : record.coach_notes;
  return typeof text === 'string' ? text.trim() : '';
}

/* O mesmo registo sem a análise: o cartão por baixo dela não a repete. */
export function withoutAnalysis(record) {
  if (!record) return record;
  return { ...record, coach_notes: null, ai_analysis: null, coach_analysis: null, ai_summary: null };
}

/* Uma edição que passou pela Carol trouxe análise nova? Com a Carol a falhar, o servidor devolve a análise de antes:
   o mesmo texto não é uma reanálise (revisão da análise ao guardar, 5), e a confirmação é a de «… atualizado/a». */
/* Exige também texto novo não vazio (revisão da análise ao guardar, 4): com a Carol a falhar, o servidor grava null, e
   «texto diferente» dava «reanalisada pela Carol» sem análise nenhuma. */
export function reanalisou(type, antes, depois) {
  const novo = savedAnalysisText(type, depois);
  return novo !== '' && novo !== savedAnalysisText(type, antes);
}

/* Abre a folha da análise? Com análise no registo e, numa edição, só se passou pela Carol: uma edição
   direta guarda a análise antiga, que já se tinha lido (regra 3). */
export function opensSavedAnalysis(type, record, { editing = false, reanalyzed = false } = {}) {
  if (editing && !reanalyzed) return false;
  return savedAnalysisText(type, record) !== '';
}
