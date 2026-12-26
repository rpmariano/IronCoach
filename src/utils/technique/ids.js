/* Os exercícios com avaliação da técnica, sem as contas: é o que a persiana «Como se faz» precisa de saber antes de
   alguém entrar, e as contas só se descarregam depois (specs/avaliar-tecnica.md). O teste confirma que são os de
   exercises.js. */
export const TECHNIQUE_IDS = ['curl-biceps', 'agachamento', 'agachamento-barra', 'agachamento-goblet', 'peso-morto', 'peso-morto-romeno', 'press-ombros'];

/** @param {string} [exerciseId]  o id do catálogo (src/data/exerciseGuide.js) */
export const hasTechnique = (exerciseId) => TECHNIQUE_IDS.includes(exerciseId);
