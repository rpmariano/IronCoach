/* Os registos eliminados que ainda esperam pelo «Anular» (utils/recordDeletion.js, que escreve aqui).
   À parte do store para quem vigia as listas os poder descontar sem um ciclo de imports.
   `${kind}:${id}` -> { kind, record, order, userId, gone, close }: `gone` quando o servidor já eliminou. */
export const hiddenRecords = new Map();
