# Planos seguidos e aceites a meio: o que ficou por corrigir

**Estado: levantamento de 2026-12-24. Nada disto está corrigido.** As linhas são as do commit que
traz este ficheiro; se já não baterem, procurar pelo nome da função.
Complementa `plano-vinculado-a-prova.md` §4.6 e `resposta-a-proposta-na-base.md`.

Dois termos:

- **Aceite a meio:** uma proposta com `accepted_at` e ainda `proposto`. O plano antigo já perdeu
  treinos, e os novos ainda estão nela. Só aceitar outra vez a acaba.
- **Planos seguidos:** dois planos aceites, um a começar depois de o outro acabar. O caso normal é um
  plano de treino até à prova e um só de refeições a seguir.

Como se sabe: **provado** é corrido com o código real; **lido** é só leitura do código.

| # | Onde | Efeito | Como se sabe |
|---|---|---|---|
| 1 | Dois gatilhos de `race_events` | Uma proposta aceite a meio passa a recusada, e os treinos perdem-se | Efeito provado com a base imitada; o SQL só lido |
| 2 | Gatilho da data da prova | O plano de treino estica por cima das refeições seguintes | Lido |
| 3 | Volume até à prova | Refeições contam como semanas já planeadas: «abaixo» falso | Provado |
| 4 | Volume no servidor | O mesmo «abaixo» falso, com um plano só | Provado |
| 5 | As três `analyze-*` | Só leem um plano | Lido |
| 6 | Resposta à proposta na base | Fecha de vez as janelas entre pedidos | Proposta à parte |
| 7 | Uma proposta por cima de dois planos de treino | Ficam dois planos aceites nos mesmos dias | Provado |
| 8 | A secção «PRIMEIRO PLANO» da coach-chat | Falta a quem só teve refeições aceites | Lido |
| 9 | Reposição das propostas, na coach-chat | Uma proposta que ele recusou volta a estar por decidir | Lido, na revisão |
| 10 | A mesma reposição, se falhar | As outras propostas ficam recusadas sem ninguém o dizer | Lido, na revisão |
| 11 | Duas propostas aceites ao mesmo tempo, em dois aparelhos | Refeições que deixam de se ver | Lido, na revisão |
| 12 | `analyze-meal`, a sugestão do dia | Pode comparar com a de um treino cancelado | Lido |
| 13 | A Carol grava num dia com dois itens | Pode gravar no item que a app não lê | Lido |
| 14 | Refeições de um plano de treino, com totais que não servem | Uma refeição trocada fica ao lado da antiga | Lido |
| 15 | Dois treinos no mesmo dia, um bloco que falha a meio e se repete | Pode voltar um jantar antigo | Provado, na revisão |
| 16 | Um conselho novo no lugar de outro, na coach-chat | A Carol não sabe que o antigo saiu | Lido, na revisão |
| 17 | A resposta que se perdeu, depois de recarregar a página | A Carol não é avisada | Lido |

## 1. Os gatilhos recusam uma proposta aceite a meio

**Onde**

- `supabase/migrations/20260918074705_plan_race_lost.sql:120-124` (`mark_plan_race_lost`): a prova é apagada.
- `supabase/migrations/20260918081148_plan_trimmed.sql:42-46` (`sync_plan_end_to_race_date`): a prova
  passa para antes do início da proposta. Substitui a versão de `plan_race_lost.sql:71-75`.

**Cenário.** O atleta aceita, a rede falha a meio, e depois apaga ou antecipa a prova. A proposta
passa a `recusado`. Num ajuste, perdem-se os treinos antigos desses dias e os novos. Num bloco novo,
fica só o que vinha antes dele, e um treino já feito sai do plano (o registo da corrida fica).
Aceitar outra vez responde «já não está ativa».

As alterações do Troféu também passam por aqui: `20260926152856_cup_competitions.sql` muda datas e
apaga provas sem a app aberta.

**Correção proposta.** Uma migration nova com as duas funções. Uma proposta com `accepted_at`
trata-se como um plano aceite: perde a prova (`race_id` a nulo, `race_lost_at` com a hora) e continua
`proposto`, para o aceite se poder acabar. Só se recusam as que têm `accepted_at` a nulo.

**A confirmar antes de escrever**

- Acabar o aceite de um bloco novo que ficou sem prova: `planAcceptance.js` decide entre ajuste e
  bloco novo pelo `race_id`, e aqui os dois lados podem estar a nulo.
- Se a proposta aceite deve guardar o `race_lost_at`, para o atleta ver «O plano ficou sem a prova
  que preparava».

**Contar os casos** (só leitura): `status = 'recusado' and accepted_at is not null`. São as propostas
que já se perderam assim, pela coach-chat antes deste lote ou por estes gatilhos. Só conta as que
foram marcadas: a marca existe desde `e1d29893`.

## 2. Adiar a prova estica o plano por cima das refeições

**Onde.** `supabase/migrations/20260918081148_plan_trimmed.sql:70-73`.

**Cenário.** Plano de treino até à prova, a 20; refeições aceites de 21 a 27. A prova passa para 27.
O `period_end` do treino passa a 27, e os dois planos ficam com dias em comum. Quebra a regra «nunca
com dias em comum com o plano de treino».

Com os dois sobrepostos, quem escolhe um só plano por dia pode escolher o de refeições e deixar de
ver o treino: as três `analyze-*` (ponto 5) e `supabase/functions/assistant-read/resources.ts:530-537`,
que fica com o aceite mais recente.

**Correção proposta.** Fazer na base o que a app faz no aceite: os dias que passam a estar dentro do
treino juntam-se a ele, e o plano de refeições encolhe para começar depois da prova (ou sai, se ficar
vazio). A junção de duas refeições no mesmo dia vive em TypeScript (`mealSuggestions.ts`). Por isso:

- **Recomendo:** o gatilho só marca o plano, e a app junta as refeições na próxima leitura dos planos,
  com o código que já existe (`src/store/planMealsFlow.js`).
- **Em alternativa:** escrever a junção também em SQL. Ficam duas versões da mesma regra.

## 3. As refeições contam como semanas já planeadas

**Onde**

- `supabase/functions/_shared/loadProfileContext.ts:36-47` (`fetchAcceptedPlanUntil`, lida pela coach-chat)
- `supabase/functions/coach-daily-summary/index.ts:1283-1286`
- `src/utils/raceVolumeText.js:29-32`
- `src/utils/loadProfileState.js:19-22`

**Cenário.** Treino até daqui a 13 dias, refeições daí até depois da prova. O horizonte é o
`period_end` mais tardio de todos os planos aceites, incluindo o de refeições. As semanas sem treino
passam a contar como zero, e o volume passa de «por planear» para «abaixo». Com a carga também alta, a
Carol lê «CONFLITO» e pede ao atleta que escolha entre dois perfis sem haver razão para isso.

**Correção proposta.** Uma função partilhada em `@formulas` que dá o horizonte só dos planos com
corrida ou ginásio, usada nos quatro sítios. No servidor, as duas consultas passam a ler
`coach_plan_items(kind)`. Não resolve dois planos de **treino** com um intervalo vazio entre eles: aí
o horizonte devia acabar no primeiro dia sem plano.

## 4. No servidor, o volume conta como zero o que não foi lido

Encontrado ao escrever este ficheiro. É mais largo do que o ponto 3: basta um plano de treino.

**Onde**

- `supabase/functions/coach-chat/index.ts`, `fetchLoadPlanItems`: lê os itens só até daqui a 2 dias, e o
  handler passa-os a `loadVolumeState` com o horizonte até ao fim do plano.
- `supabase/functions/coach-daily-summary/index.ts:1220-1221` e `1287-1290`: o mesmo.

**Cenário.** Um plano até à prova, daqui a 42 dias, com 30 a 40 km por semana. A app vê os 20 treinos e
diz «chega» (projeção de 30 km, e o nível pede 25). O servidor vê só o de amanhã, conta zero no resto e diz «abaixo».
Com a carga alta, a Carol fala de um conflito que o ecrã não mostra.

**Correção proposta.** Ler os itens até à véspera da prova para o volume, e manter a janela de 2 dias só
para a leitura da carga. Fazer junto com o ponto 3: mexe nas mesmas consultas.

## 5. As análises só leem um plano

**Onde**

- `supabase/functions/analyze-run/index.ts:1143-1163`, texto em 912
- `supabase/functions/analyze-gym/index.ts:1100-1120`, texto em 955
- `supabase/functions/analyze-meal/index.ts:1380-1400`, texto em 1212

**Cenário.** Escolhem o plano aceite que cobre o dia e leem só os itens dele, do dia e dos dois
anteriores.

- Nos dois primeiros dias do segundo plano, os treinos e a prova do primeiro não aparecem.
- Um dia só de refeições sai escrito como «descanso». Quem corre nesse dia pode ler que a corrida foi
  extra a um descanso que ninguém marcou.
- Só com refeições, o texto é o de quem tem plano, com «AVALIAÇÃO DO PLANO», em vez do de quem não tem.

**Correção proposta.** Ler os itens de **todos** os planos aceites nesses três dias, sem escolher plano;
tirar os que são só de refeições (`isMealOnlyItem`); e usar o texto de quem não tem plano quando não
sobra nenhum. Uma função partilhada em `_shared`, com as três a usá-la. As refeições do dia já se leem à
parte na `analyze-meal` (consulta às `meal_macros`), e não se perdem.

O que o modelo lê muda, mas nenhuma fala da Carol é escrita à mão: não precisa de texto aprovado.

## 6. A resposta à proposta numa só transação

Ver `resposta-a-proposta-na-base.md`. Com ela, uma proposta deixa de poder ficar aceite a meio, e o
ponto 1 fica só para as que já existirem.

## 7. Uma proposta por cima de dois planos de treino

**Onde.** `src/store/index.js`, `applyPlanAnswer`: a procura do plano por baixo da proposta
(`overlappingAll`) escolhe um só, e só olha para o período da proposta.

**Cenários**

- Há dois planos de treino seguidos, e a proposta apanha o fim de um e o princípio do outro. O
  primeiro dá lugar a ela, e o segundo fica aceite por cima dos mesmos dias.
- A proposta é a primeira parte de um plano até uma prova mais longe, e há outro plano de treino
  entre o fim dela e a prova. Ao aceitar, ela estica até à prova, por cima dele.

Nenhum treino se perde. O Início, o resumo e as análises é que leem só um dos dois. É raro: precisa de
dois planos de treino aceites para a frente.

**Correção proposta.** Procurar até ao dia da prova, e tratar cada plano com treino por baixo, um a um,
pela mesma regra de hoje (ajuste ou bloco novo). Os cenários ao acaso de
`respondToPlan.parallel.test.js` já saltam estes casos (`outroPorBaixo`): basta tirar o salto.

## 8. «PRIMEIRO PLANO» não aparece a quem só teve refeições aceites

**Onde.** `supabase/functions/coach-chat/index.ts`: `buildPlanContext`, na condição de
`PRIMEIRO PLANO — NUNCA HOUVE NENHUM`, e a contagem `planosAceitesDeSempre` no handler.

**Cenário.** O atleta aceitou um plano só de refeições, e nunca teve um de treino. A contagem conta
todos os planos aceites, e os itens de refeições por fazer também travam a secção. A Carol lê então as
regras de quem já teve plano, e pode perguntar-lhe o que não correu bem no anterior.

**Correção proposta.** Contar só os planos aceites que não são só de refeições (`isMealsOnlyPlan`), e
olhar para os treinos por fazer (`trainingItems`) em vez de todos os itens (`activeItems`).

## 9. A coach-chat pode repor uma proposta que ele acabou de recusar

**Onde.** `supabase/functions/coach-chat/index.ts`, `refusePendingPlans`: a Carol recusa as propostas
que a nova substitui e, se uma delas afinal começou a ser aceite, repõe as outras.

**Cenário.** Há duas propostas por decidir. No mesmo segundo, o atleta começa a aceitar uma e recusa a
outra noutro aparelho. A Carol já tinha recusado essa outra: a app diz «Plano recusado» sem escrever
nada, e a reposição volta a pô-la `proposto`. Ele só tem de a recusar outra vez.

**Correção proposta.** Recusar as propostas na base, numa só função: ou todas, ou nenhuma se alguma já
estiver a ser aceite. Assim não há nada a repor. Cabe na mesma migration do ponto 6, e resolve também o
ponto 10.

## 10. Se a reposição falhar, as outras propostas ficam recusadas

**Onde.** A mesma função, no `backErr`: a falha só vai para o registo do servidor.

**Cenário.** A recusa apanha uma proposta que começou a ser aceite, e a reposição das outras falha a
seguir. As partes seguintes do plano ficam `recusado`, e a Carol diz «Nada foi gravado». São precisas
duas coisas seguidas a correr mal.

**Correção proposta.** A do ponto 9. Sem ela, tentar a reposição outra vez e, se falhar, a Carol dizer
que as outras propostas se perderam (frase nova: precisa da aprovação do Rui).

## 11. Duas propostas ao mesmo tempo, em dois aparelhos

**Onde.** `src/store/planMealsFlow.js`: `writeMeal`, e quem lê o dia antes de o escrever
(`acceptMeals`, `carryMeals`, `absorbMeals`).

**Cenário.** Num aparelho aceita-se um treino, e no outro umas refeições para os mesmos dias, quase ao
mesmo tempo. Cada um lê o dia antes de o outro escrever, e a última escrita tapa a primeira. A janela é
o tempo entre ler e gravar: cerca de meio segundo com boa rede, e até cerca de 5 s com rede lenta. No
mesmo aparelho não acontece: uma proposta espera pela outra.

**Correção proposta.** A transação do ponto 6, que bloqueia os planos do atleta enquanto responde.

## 12. A análise da refeição pode ler a sugestão de um treino cancelado

**Onde.** `supabase/functions/analyze-meal/index.ts:1443-1452`: a consulta às `meal_macros` do dia não
filtra os itens cancelados, e fica com a primeira linha que tenha totais.

**Cenário.** O treino do dia foi cancelado e trocado por outro. A refeição que o atleta registou
compara-se com os totais antigos, e não com os que ele vê.

**Correção proposta.** Tirar os cancelados e escolher como a app (`mealsForDay`): a mais recente. Fazer
com o ponto 5, que mexe na mesma função.

## 13. Num dia com dois itens, a Carol pode gravar no que a app não lê

**Onde.** `supabase/functions/coach-chat/index.ts`, `planForDate` dentro de `runSaveMealSuggestions`: lê
um item do dia sem ordem e sem tirar os cancelados. A app lê as refeições do mais recente que as tenha
(`mealsForDay`).

**Cenário.** O dia tem corrida e ginásio, e as refeições estão na corrida. A Carol grava o jantar no
ginásio: a lista de lá passa a ser a mais recente, e o almoço deixa de se ver. Ou fica o contrário, e o
jantar novo não aparece.

**Correção proposta.** Escolher o item como a app (`mealIntoDay`), com essa conta em `_shared`.

## 14. As refeições em prosa de um plano de treino podem passar por conselho

**Onde.** `supabase/functions/coach-chat/index.ts`, `runProposeTrainingPlan`: `meal_macros: buildMealMacros(item)`.

**Cenário.** A Carol propõe um plano em que um dia diz «Peixe ao almoço e sopa ao jantar.», com a lista
certa e os totais errados. Fica só o texto. Depois de aceite, o atleta pede bife ao jantar: a frase toda
conta como conselho, e o dia fica com a sopa e com o bife.

**Correção proposta.** A que já está em `runSaveMealSuggestions`: gravar a lista sem totais (`mealListOnly`).

## 15. Com dois treinos no mesmo dia, a repetição pode trazer um jantar antigo

**Onde.** `src/store/planMealsFlow.js`, `carryMeals`: a junção de `before` com `now`.

**Cenário.** O dia tem dois treinos, os dois com jantar, e a app mostra só um. Esse está feito. O bloco
novo falha depois de o passar para a proposta. Na repetição, o jantar que se vê no plano antigo é o do
outro treino, que estava tapado, e ganha ao que o atleta lia.

**Correção proposta.** Limpar as refeições tapadas do dia antes de passar o treino feito, ou guardar na
proposta o que se lia.

## 16. A troca de um conselho por outro não é dita à Carol

**Onde.** `supabase/functions/coach-chat/index.ts`, `runSaveMealSuggestions`: `goneNotes` só conta os
dias inteiros.

**Cenário.** O dia tem «Reforça hidratos» e a Carol grava «Bebe mais água». O antigo sai, como deve, e o
resultado não o diz.

**Correção proposta.** Juntar a `goneNotes` os dias em que um conselho novo tirou outro.

## 17. A marca da resposta perdida não sobrevive a recarregar a página

**Onde.** `src/store/index.js`, `lostAnswers`: vive só na memória.

**Cenário.** Ele aceita, fica gravado, e a resposta perde-se. Recarrega a página e aceita outra vez: vem
`already`, e a app não avisa a Carol.

**Correção proposta.** Guardar a marca em `sessionStorage`, por conta, ou a do ponto 6.

## Ordem sugerida

1. **Ponto 1.** É o único que perde treinos. Precisa de migration, aplicada à mão.
2. **Pontos 3 e 4**, juntos. Fazem a Carol dizer uma coisa e o ecrã outra.
3. **Pontos 5, 12, 13 e 14.**
4. **Ponto 2**, depois de decidir onde vive a junção das refeições.
5. **Ponto 8.** Pequeno, e só na coach-chat.
6. **Pontos 6, 9, 10 e 11**, na mesma migration.
7. **Ponto 7.**
8. **Pontos 15, 16 e 17.** Raros, ou sem perda para o atleta.
