/** Um tester: admin ou bug_reviewer. Vê a bolinha 🐞 e o que ainda se está a provar. Para usar com o store:
 *  `useAppStore(isTester)`. */
export const isTester = (s) => !!(s.isAdmin || s.profile?.is_admin || s.profile?.bug_reviewer);
