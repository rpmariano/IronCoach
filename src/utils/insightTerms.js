/* Os termos da app que um título usa, explicados no sítio (12.ª crítica, P3). Texto de interface, não
   da Carol: a mensagem dela fica como está. */
export const READING_TERM = 'Leitura: um sinal que os teus registos mostram, com o que fazer a seguir.';
export const READINESS_TERM = 'A prontidão vai de 0 a 100% e junta os temas desta lista. «A calibrar» quer dizer que ainda faltam registos para dar um número.';

/** A explicação do título de um aviso, ou null: «Reta Final» (biEngine, race_final_week_*). */
export function insightTerm(id) {
  // Sem repetir «Reta final»: o título logo por cima já começa por ela (14.ª crítica, P3).
  return String(id || '').startsWith('race_final_week_') ? 'Os últimos 7 dias antes da prova.' : null;
}
