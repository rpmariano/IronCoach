# Spec — Plano de Treino Acordado com o Coach

Estado: **implementado (2026-08-10).** O ciclo completo funciona: o coach
propõe no chat (`propose_training_plan`), o atleta aceita/recusa no Início,
conclui cada treino pelo ecrã de registo pré-preenchido, e os objetivos de
nutrição ajustam-se em consequência. Falta apenas o refinamento do cálculo
nutricional (ver §4 — o heurístico atual só cobre o próprio dia de um longo).
Contexto: `specs/coach-investigacao.md` (doutrina e limiares), PRD 3.1 (Início),
3.2 (Nutrição), 3.4 (Corrida), 3.6 (Coach).

---

## 1. O problema que isto resolve

A app é **retrospetiva por desenho** — o PRD diz que os atletas registam os
dados *"após a realização dos mesmos"*. Só as provas (`race_events`) existem
no futuro.

Isso cria um limite real: a doutrina de nutrição (Bloco 4.1 da investigação)
diz que os hidratos devem variar com o treino do dia — 5 g/kg em descanso,
10 g/kg em dia de treino longo, num avançado. Mas **uma app retrospetiva não
sabe o que vais fazer hoje**, e portanto não consegue dizer-te o que comer.

A saída não é construir um plano de treino completo. É mais simples: **quando
é o próprio coach a recomendar o treino, ele já sabe o que aí vem.** A
recomendação torna-se o plano, e só nesse caso a app pode ser prospetiva.

## 2. Os três modos do Coach

Fica explícito, porque condiciona toda a doutrina:

| Modo | Quando | Natureza |
|---|---|---|
| **Retrospetivo** | omissão, a maior parte do tempo | corretivo e educativo — *"ontem correste 18 km e ficaste em 4 g/kg de hidratos; precisavas de ~7"* |
| **Proativo** | só com `race_events` agendada | *"prova daqui a 12 dias, começa o taper"* |
| **Plano** | quando o coach recomenda no chat E o atleta aceita | *"longão amanhã de manhã"* → objetivos do dia ajustam-se |

Fora destes três casos, o coach **não** define objetivos diários.

## 3. Modelo de dados

### 3.1. `coach_plans` — o acordo

Um plano é um conjunto de treinos proposto pelo coach para um período. Existe
como entidade própria porque **o atleta tem de o aceitar** — a proposta e o
compromisso são momentos distintos.

```
id            uuid pk
user_id       uuid not null → auth.users
status        text  'proposto' | 'aceite' | 'recusado'
period_start  date  not null
period_end    date  not null   -- com race_id, é o dia da prova
race_id       uuid  null → race_events  -- a prova-objetivo (2026-09-18)
summary       text  resumo do coach ("4 treinos, foco em base aeróbica")
created_at    timestamptz
accepted_at   timestamptz nullable
```

### 3.2. `coach_plan_items` — cada treino

```
id                    uuid pk
plan_id               uuid not null → coach_plans
user_id               uuid not null  (desnormalizado, para RLS simples)
planned_date          date not null   -- o dia pretendido
kind                  text 'corrida' | 'ginasio'
training_type         text nullable   -- enum de runs.training_type, quando kind='corrida'
categories            text[] nullable -- grupos musculares, quando kind='ginasio'
target_distance_km    numeric nullable
target_duration_min   integer nullable
notes                 text nullable   -- "Z2, fácil, sem olhar ao ritmo"
status                text 'pendente' | 'concluido' | 'cancelado'
actual_date           date nullable   -- preenchido ao concluir; pode diferir de planned_date
completed_run_id      uuid nullable → runs
completed_session_id  uuid nullable → workout_sessions
created_at            timestamptz
```

**Os itens nunca expiram.** Ficam `pendente` até o atleta os concluir ou
cancelar — decisão deliberada, para não haver estado "falhado" nem lógica de
limpeza automática. Um item por fazer há duas semanas continua visível até
ser resolvido.

## 4. Objetivos de nutrição — calculados, nunca guardados

**Esta é a decisão central da spec.**

Os objetivos ajustados **não são gravados em lado nenhum**. São calculados a
partir dos itens do plano, sempre que preciso. Isto resolve de graça o
problema que motivou toda a discussão:

- Se o atleta faz o longão no sábado em vez do domingo, o `actual_date` muda
  e **os objetivos dos dois dias corrigem-se sozinhos** — o domingo perde o
  valor elevado, o sábado ganha-o. Não há reconciliação a fazer, nem dados
  a atualizar.
- Não existe estado duplicado que possa ficar dessincronizado.

### Regra de cálculo

Para uma data D, o objetivo efetivo é a linha de base do perfil mais o
ajuste de qualquer item do plano que afete D:

- **Item concluído** → conta na `actual_date`.
- **Item pendente** → conta na `planned_date`.
- **Item cancelado** → não conta.

Um item pode afetar **até três dias**: a véspera (carga de hidratos antes de
um longo — ver Nutrição 4.1 #2), o próprio dia (calorias e hidratos de treino,
água), e o dia seguinte (recuperação). Que ajuste se aplica a que dia sai da
doutrina, não desta spec.

### Impacto no código

`dayNutrientStatus(meals, dateStr, profile)` passa a receber os itens do
plano: `dayNutrientStatus(meals, dateStr, profile, planItems)`. O mesmo para
`dayWaterGoalMet`.

Alcance pequeno — só há **um** ponto de uso em produção
(`NutritionCalendar.jsx:50-51`). Os testes em `nutrition.test.js` cobrem bem
a função e devem ganhar casos com plano.

**Efeito colateral que isto evita**: sem este ajuste, um dia de longão em que
o atleta comeu mais — corretamente — apareceria a **vermelho** no calendário,
porque excedeu a meta base. O coach estaria a penalizar visualmente o
comportamento que ele próprio recomendou.

## 5. Fluxo

### 5.1. Proposta e aceitação

1. No chat, o atleta pede um plano ("o que devo fazer para a semana?").
2. O coach responde em texto **e** emite a proposta estruturada — cria
   `coach_plans` com `status='proposto'` e os respetivos itens.
3. O atleta vê a proposta e aceita ou recusa. Ao aceitar, `status='aceite'`
   e o plano passa a aparecer no Início.

⚠️ **Requer output estruturado do modelo.** Não chega o coach responder em
prosa bonita — a Edge Function tem de extrair "longão, 15 km, 10/08" e
gravá-lo. É o mesmo mecanismo de veredito estruturado descrito no PRD 3.6.1;
sem ele, o coach recomenda e a app não fica a saber de nada.

**Como está implementado**: `propose_training_plan`, uma quarta ferramenta no
mecanismo de *function calling* que o `coach-chat` já usava para ler histórico.
É a **única que escreve** — as outras três só leem — daí três cuidados
próprios:

- **Valida tudo antes de gravar qualquer coisa.** Um item inválido a meio
  deixaria um plano meio criado, que o atleta veria como proposta legítima.
- **`training_type` vai como `enum` no schema da ferramenta**, com as mesmas
  chaves de `runs.training_type`. O modelo não consegue inventar um tipo que
  o *check constraint* rejeitaria.
- **Rollback explícito**: se os itens falharem depois do plano estar gravado,
  o plano é apagado. Sem isso ficava uma proposta vazia visível no Início.

O resultado da ferramenta volta ao modelo, que menciona a proposta na resposta
final. A função devolve `plan_proposed: true` ao cliente, que recarrega os
planos para a proposta aparecer no Início sem refrescar a página.

**Enquanto `proposto`, os itens não contam para nada** — não aparecem como
treinos a fazer nem ajustam objetivos de nutrição. Só depois de `aceite`.

**Um plano em partes aceita-se inteiro ou não se aceita** (2026-12-24: ele
aceitou o plano todo e a primeira semana não ficou). Quatro regras:

- Uma proposta que promete outra é uma parte, e grava o período da semana dela,
  peça ela o que pedir. A mesma função (`planPart`, coach-chat) decide as duas
  coisas.
- O turno de uma parte nunca recusa as anteriores da mesma cadeia, e fica com a
  prova delas.
- Uma proposta nova recusa todas as pendentes de treino. Só a troca da parte 2
  deixa ficar a primeira (`pendingPair`): há duas partes seguidas por aceitar, e a
  nova começa no dia da segunda, sem ser para outra prova. Toma o lugar da
  segunda, com o período e a prova dela, e não promete outra. O período nunca se
  estica: só com alguns dias dessa semana, a ferramenta devolve um erro com os
  treinos atuais, sem recusar nem gravar nada, e a Carol propõe a semana inteira
  (`secondWeekError`). Sem treinos, a segunda semana não é uma parte: o erro
  manda propor outra vez só a primeira (`restWeekError`). Com a primeira já
  passada não há troca: vale a regra normal.
- Sem conseguir ler, à segunda, o que decide que propostas se recusam, não se
  recusa nem se grava nada.
- Grava-se exatamente o que a folha mostrou. `answerPlan(planId, accept,
  { partes })` confere na base, antes da primeira escrita, que as pendentes são
  `partes` e que não há outra prometida por pedir; se não bater certo, aceitar
  não grava nada (motivo `partes`). Recusar recusa todas as da cadeia que lá
  estiverem. O ecrã e o store fazem a conta com a mesma função
  (`rebuildPlanChain`, `src/utils/planContinuation.js`); de duas propostas da
  mesma semana conta a mais recente.

**Mudar alguns dias não mexe nos que vêm depois:** ao aceitar, substitui-se até
ao último item que não é a prova. O dia da prova trata-se à parte, só esse dia:
não se repete nem se perde. Para a app publicada antes disto, que apaga até ao
último item, o servidor tira o item da prova quando o bloco tem treinos entre o
último dia proposto e ela.

**No máximo duas semanas de treinos à frente, uma de cada vez** (pedido do Rui,
2026-12-25: «o objetivo é a meia, mas no máximo deve de apresentar duas semanas
de treino, uma de cada vez»). A regra está em `_shared/formulas/planResume.ts`
(`MAX_PLAN_PARTS`, `capPlanContinuation`), que o coach-chat, a retoma e a app
(`src/utils/planContinuation.js`) usam:

- Um pedido de mais de 7 dias parte-se em duas partes de 7, no máximo. Com 15 ou
  60 dias pedidos, ou «até à prova», os treinos param no 14.º dia. A prova
  continua a ser o objetivo (`race_id`, fase, carga).
- As duas semanas contam com os treinos já marcados: com duas marcadas, a
  seguinte combina-se quando estas estiverem a acabar. Mudar dias já marcados é
  sempre possível. Está no prompt da Carol, não é recusa do servidor.
- Cada parte grava só o período da semana dela, e a segunda começa no dia a
  seguir ao `period_end` da primeira. Aceitar a segunda aplica as duas.
- Uma cadeia antiga, que ia até à prova, acaba na parte à vista: a app não pede
  a terceira em diante, nem a Carol a retoma, e aceitar aplica todas as que há.
  A uma app antiga, que ainda pede a seguinte, o servidor dá essa semana como a
  última. Se essa resposta chegar por sondagem (mais de 45 s), a app antiga
  pede outra, e a cadeia só acaba depois de recarregar.
- As semanas seguintes vêm da falha de plano (`planGap.ts`): no dia do último
  treino aceite a Carol oferece a semana a seguir ao fim do plano, uma de cada
  vez, adaptada ao que ele fez (o cruzamento de 14 dias, a carga, a dor).
- Na semana da prova também: a oferta vale com ela a 3 dias ou mais
  (`PLAN_GAP_MIN_RACE_DAYS`), de amanhã à véspera, com as regras dos dias antes
  da prova (ativação curta ou descanso, sem ginásio). A 2 dias só responde ao
  chip de uma oferta já feita. Na véspera e no dia de qualquer prova não há oferta.

Casos: `_shared/formulas/planChain.golden.json`.

### 5.2. Concluir um treino

É este passo que resolve o problema mais difícil — saber se o treino acordado
aconteceu:

1. No Início, o atleta carrega em **Concluir** no item.
2. Abre o ecrã de registo correspondente (`RunRegistration` ou
   `GymRegistration`) **com os campos já preenchidos** a partir do item.
3. A data vem pré-preenchida com `planned_date`, mas é **editável** — é aqui
   que a mudança de dia fica capturada, no momento em que acontece.
4. Ao gravar, o item passa a `concluido`, guarda `actual_date` e o
   `completed_run_id`/`completed_session_id`.

**Porque é que isto importa**: a alternativa seria adivinhar, a posteriori,
se uma corrida registada correspondia a um item do plano — comparando semana,
tipo e distância. Seria frágil e daria falsos negativos. Com a ligação
explícita, não há nada a inferir.

### 5.3. Cancelar

Um botão **Cancelar** marca `status='cancelado'`. O item deixa de contar para
objetivos de nutrição e sai da lista ativa.

### 5.4. Registo sem passar pelo item

Desde 2026-09-14, uma corrida ou sessão de ginásio registada sem vir de
**Concluir** risca o item `pendente` do **mesmo dia e do mesmo tipo**
(corrida ↔ corrida, ginásio ↔ ginásio). O item de prova nunca se risca
assim: fecha-se pelo registo da prova, em modo prova ou pela "Prova fora da
agenda" que bate com a prova agendada. A ligação é a mesma do §5.2:
`actual_date` e `completed_run_id`/`completed_session_id`.

**No registo por foto, a ligação faz-se logo que a corrida fica gravada**
(2026-09-28), não só no fecho, e fora do modo prova. A análise grava a
corrida antes do aviso das métricas em falta. Quem saísse nesse aviso, ou
depois de uma reanálise falhada, ficava com a corrida gravada e o treino
`pendente`, e o plano e o Início davam-no por fazer.

O fecho confirma essa ligação com o que o formulário tem nesse momento:

- A `actual_date` do item é a data do formulário: fica. É também o caso de
  um item ligado de propósito a outro dia por "Registar sessão", num
  rascunho reaberto depois de o Android matar a app.
- A data voltou ao dia planeado do item: fica, com a `actual_date` nova.
- Outra data (os prints eram de ontem): o item volta a `pendente`, e a
  procura faz-se pelo dia novo. Num rascunho reaberto de "Registar sessão",
  isto também solta o item escolhido — caso de canto aceite, porque o
  prefill não sobrevive à morte da app.
- Passou a modo prova (prova escolhida em "Qual prova?"): o item volta a
  `pendente`, e a prova fecha o item dela.

Assim um dia corrigido não deixa riscado o treino do dia errado, e em modo
prova a corrida não fica em dois itens. Fica de fora a competição sem
"Qual prova?" ("Prova fora da agenda"): o treino ligado cedo mantém-se, e se
essa prova bater com uma prova agendada com item no mesmo dia, a corrida
fica nos dois. É raro, porque o plano tem um item por dia.

O que continua sem ligação: um treino num dia sem item desse tipo, ou fora de
um plano aceite. As leituras da adesão (`prescriptionAdherence.ts`, o balanço
da semana, o treino falhado dos alertas) seguem a ligação quando ela existe.
Sem ela, contam o que foi registado nesse dia.

**Apagar o registo que concluiu um item** (2026-09-28). Um trigger na BD
(`20260928205037_plan_items_follow_deleted_records.sql`), antes de a corrida
ou a sessão de ginásio sair:

- havendo outro registo do mesmo tipo nesse dia (`actual_date`) ainda sem
  item, o item passa para ele — o caso típico é apagar um duplicado;
- senão, volta a `pendente`.

O item de prova nunca passa para outra corrida (volta a `pendente`), um treino
nunca passa para a corrida de uma prova (`race_id` preenchido), e um item
`cancelado` fica cancelado. Numa conta a ser apagada o trigger não faz nada:
os itens vão atrás dela (sem isto, apagar a conta podia falhar no check da
FK). Antes, a FK (`on delete set null`) deixava o item
`concluido` sem registo: o Início dizia "Feito." e a adesão contava-o. O
ecrã que apaga relê o plano (e as provas): o Calendário e as Corridas pelo
`reloadAfterRunDeleted`, o cartão da sessão de ginásio pelo carregamento
inteiro.

**A prova também volta atrás** (pedido de 2026-09-28): apagar a corrida que
concluiu uma prova, sem outra corrida ligada a ela, põe a prova de volta a
`agendada` — "por registar". As memórias (diploma, medalha, fotos) ficam; o
balanço da Carol sai (na BD e a cópia local), porque era sobre a corrida
apagada, e registar outra vez pede um novo. A cópia local guarda a corrida a
que se refere e só conta com essa corrida — assim o balanço velho também
deixa de aparecer nos outros dispositivos, onde a cópia não foi apagada
(`readRaceBalanceCache`). Sem corrida para comparar (a prova já sem corrida,
ou uma cópia de antes de 2026-09-29, que não a guardava), só conta numa prova
concluída; essas cópias antigas ainda podem mostrar o balanço velho num
segundo dispositivo, até serem substituídas. Uma prova criada pela "Prova fora
da agenda" também volta a agendada, não é apagada (o atleta apaga-a se quiser).
Uma prova marcada como concluída à mão antes do registo volta a agendada, não
a concluída. O aviso de confirmação da corrida diz isto antes de apagar, e só
quando vai acontecer. Mesmo trigger
(`…_race_reverts_when_its_run_is_deleted.sql`).

**Exceção: as jornadas do Troféu** (`cup_round_id`) ficam concluídas. Uma
jornada por registar pode ser apagada pelo próprio Troféu ("Não fui", sair da
competição, a jornada cancelada ou mudada pelo organizador — `cup_release_race`,
`specs/trofeu.md` §3.5/§3.6), e as memórias vivem na linha da prova. Revertida,
uma jornada já corrida ficava exposta a isso.

**Mitigação v2** (fora do âmbito): permitir ligar um item a um registo já
existente noutro dia ("já fiz este").

## 6. Início — o que muda

O Início passa a ter os **3 cartões fixos atuais**, e o espaço da grelha
personalizável dá lugar ao plano:

```
┌─ Próxima Prova ──────────────┐  (NextRaceCard, mantém-se)
├─ Nutrição ───────────────────┤  (NutritionHeroCard, mantém-se)
├─ Água ───────────────────────┤  (WaterHomeCard, mantém-se)
├─ Plano da semana ────────────┤  ← NOVO, ocupa o espaço da grelha
│  2ª  Contínuo 8 km      [✓][✗]│
│  4ª  Intervalos         [✓][✗]│
│  6ª  Ginásio · Pernas   [✓][✗]│
│  Dom Longão 15 km       [✓][✗]│
│      ↳ hidratos +2 g/kg na    │
│        véspera                │
└───────────────────────────────┘
```

Cada linha mostra o dia, o treino e as duas ações (concluir / cancelar). As
metas nutricionais associadas aparecem como **guia**, ligadas ao item que as
origina — não como número solto.

🔲 **Por decidir**: a grelha personalizável (`profiles.home_layout`,
`HOME_CARD_DEFS`) desaparece por completo, ou passa para outro sítio? O
utilizador já pode ter uma configuração guardada; removê-la em silêncio
perde essa escolha.

## 7. Alterações necessárias por ficheiro

| Ficheiro | Alteração | Estado |
|---|---|---|
| `supabase/migrations/20260810000000_coach_plans.sql` | duas tabelas novas + RLS `own rows` | ✅ aplicado |
| `supabase_schema.sql` | registado a par | ✅ |
| `src/utils/nutrition.js` | `dayNutrientStatus` recebe itens do plano; `planAffectsDay()` é o heurístico mínimo (só isenta calorias/hidratos no próprio dia de um item de corrida longa — a fórmula g/kg completa aguarda o motor de doutrina) | ✅ MVP |
| `src/components/Nutrition/NutritionCalendar.jsx` | passa `coachPlanItems` (único ponto de uso) | ✅ |
| `src/components/Home/Home.jsx` | `WeeklyPlanCard` no lugar da grelha; grelha personalizável removida por completo | ✅ |
| `src/components/Run/RunRegistration.jsx` | consome `planItemPrefill` do store no mount; ao gravar manualmente, chama `completePlanItem` | ✅ |
| `src/components/Gym/GymRegistration.jsx` | idem | ✅ |
| `src/store/index.js` | `coachPlans`/`coachPlanItems` carregados em `loadInitialData`; `completePlanItem`/`cancelPlanItem`/`planItemPrefill` | ✅ |
| `supabase/functions/coach-chat/index.ts` | ferramenta `propose_training_plan` (a única de escrita); `buildPlanContext()` dá ao coach os treinos que já propôs e continuam por resolver; devolve `plan_proposed` ao cliente | ✅ |
| `src/components/Coach/Coach.jsx` | recarrega os planos quando `plan_proposed`; **corrigido bug pré-existente** — lia `data.reply`, campo que a função nunca devolveu, pelo que mostrava sempre o texto de fallback em vez da resposta real | ✅ |

## 8. Questões em aberto

1. **A grelha personalizável do Início** — remover ou realojar (ver 6).
2. **Ligar itens a registos já feitos** — mitigação do 5.4, adiada para v2.
3. **Acumulação de itens pendentes** — como nunca expiram, um utilizador que
   ignore a funcionalidade acumula itens indefinidamente. Não é grave, mas ao
   fim de meses a lista fica longa. Talvez arquivar automaticamente ao fim de
   N semanas, mantendo o estado `pendente` (arquivado ≠ falhado).
4. **Objetivos duradouros vs. plano** — parcialmente fechada a 2026-09-18:
   o objetivo da época passou a ser a prova-objetivo do plano
   (`coach_plans.race_id`, ver `specs/plano-vinculado-a-prova.md`). O que fica
   em aberto é só o acordo duradouro que não é uma prova ("vamos perder
   peso"), que continua a escrever nas colunas de `profiles`. — um acordo do tipo "vamos perder peso"
   escreve nas colunas de `profiles` (com o *toggle* e a cor do módulo Coach
   a marcar a origem). Isso é **outra funcionalidade**, complementar a esta:
   o plano ajusta o dia, o acordo duradouro muda a linha de base. Convém
   desenhar as duas em conjunto para a interface não ficar confusa sobre de
   onde vem cada número.

## 9. Sugestão alimentar por dia (2026-08-11)

Implementa a **forma de entrega 2** decidida no Bloco 7 da investigação: a
sugestão alimentar colada ao treino do dia — *"o que comer no dia em que vais
fazer isto"*.

### Modelo

| Alteração | Porquê |
|---|---|
| `coach_plan_items.meal_suggestion text` | Texto sempre generalizado por categoria/quantidade redonda — o enquadramento **sugestão educativa, nunca prescrição** mantém-se. As metas do dia continuam a sair de `planAffectsDay()`; isto não muda. |
| `coach_plan_items.meal_macros jsonb` (2026-09-05: tentado e revertido DUAS vezes; causa isolada e corrigida a 2026-09-06) | `meal_items[]` (refeições) + `meal_estimated_kcal/protein_g/carbs_g/fat_g`, campos **IRMÃOS** de `meal_suggestion`/`meal` e todos **opcionais** — a Carol pensa em alimentos/gramas concretos para calcular macros reais, mas o texto de `meal_suggestion` continua a versão generalizada de sempre, extraída de forma totalmente independente. Alimenta os anéis de `WeeklyPlanCard.jsx` com a estimativa real da sugestão (rótulo "Estimativa desta sugestão"); sem `meal_macros` válido, o frontend cai no objetivo diário do perfil. **CAUSA REAL DOS DOIS INCIDENTES (isolada experimentalmente contra a API real a 2026-09-06):** a API de function calling do Gemini rejeita, com `400 INVALID_ARGUMENT` e sem indicar campo, um **ARRAY com limites de comprimento aninhado dentro de OUTRO ARRAY com limites** — aqui, `meal_items` (`minItems:2`/`maxItems:6`) dentro de `save_meal_suggestions.suggestions` (`minItems:1`/`maxItems:14`). Prova: dois payloads com **bytes, nós, propriedades, enums e profundidade IDÊNTICOS** (15.684 B cada) deram resultados opostos — o mesmo bloco passa (200) dentro do array **sem** limites do `propose_training_plan`, e falha (400) dentro do array **com** limites do `save_meal_suggestions`. Isso elimina tamanho, profundidade, contagem de nós, `enum`, número de declarações e orçamento agregado (confirmado ainda por: baseline com enchimento inerte até aos mesmos 17.394 B → 200; remover uma declaração inocente → continua 400; contents triviais → continua 400, logo é stateless). **Fix:** tirar `minItems`/`maxItems` de `meal_items`. O mínimo de 2 refeições passa a ser imposto só em código, por `buildMealMacros()`. Payload final validado a 200 contra a API real com as 8 declarações e ~47k tokens de contexto. **Porque é que a validação da 2ª tentativa falhou:** testou o `PROPOSE_PLAN_TOOL` isolado, cujo array `items` **não tem limites** — ou seja, o único sítio onde o bug não podia acontecer. Nunca enviou o `save_meal_suggestions`. **Nota importante sobre o `buildTools()`:** ele NÃO envia as 8 declarações em todas as mensagens — filtra por caso de turno (`classifyTurn`/`allowedToolsFor`). Só o caso E (mensagem normal) envia o `save_meal_suggestions`, e é por isso que os incidentes pareceram intermitentes: as mensagens que passaram eram respostas a decisões (casos D/F_PLAN), que enviam menos declarações. Guarda em CI: `index.test.ts` tem agora um teste estrutural que percorre `buildTools(allowedToolsFor(caso))` nos 7 casos de turno e falha se algum array com limites contiver outro array com limites (verificado a falhar quando os limites são repostos). |
| `kind` passa a aceitar `'descanso'` | Um dia sem treino pode ter sugestão alimentar (véspera de longão, recuperação). Sem este valor não havia onde a pendurar. Não afeta nutrição — `planAffectsDay()` exige `kind='corrida'`. |

Um item `descanso` sem `meal_suggestion` **nem** `notes` é rejeitado na Edge
Function: só ocuparia uma linha vazia, e a rejeição ensina o modelo a não
encher o plano de dias vazios para "cobrir a semana".

### Interface

`WeeklyPlanCard` saiu de `Home.jsx` para ficheiro próprio e mudou de forma:

- **Horizonte fixo de 7 dias**, sempre. Antes listava só os itens pendentes, o
  que fazia o cartão encolher ao longo da semana — e um dia sem treino
  desaparecia, mesmo tendo sugestão alimentar.
- **Resumo + expansão**, no molde do `MealCard`: a linha fechada diz o
  essencial, o detalhe abre a pedido. Sete dias abertos seriam ilegíveis.
- Um item concluído aparece no dia em que **aconteceu** (`actual_date`), não no
  planeado — a mesma regra de `planAffectsDay()`.
- A sugestão usa a pele da "Análise do Coach" do `MealCard`, para o atleta
  reconhecer a voz, com rodapé fixo a marcar que é sugestão e não prescrição.

### Verificado

Migração aplicada e espelhada em `supabase_schema.sql`; 41 testes Deno e 145
Vitest verdes; render confirmado no browser com uma sugestão temporária,
reposta a `null` depois.

### Por fazer

O modelo **pode** preencher `meal_suggestion`, mas nada na doutrina lhe diz
ainda *o que* escrever — as tabelas do Bloco 7 #1/#2 (distribuição por refeição
e equivalência g/kg→alimentos INSA/PortFIR) só entram quando existir
`src/coach-knowledge/`. Até lá as sugestões saem do conhecimento geral do
modelo, não da literatura registada.

## 10. Correção de meals.coach_notes (2026-08-11)

O comentário automático por refeição (Bloco 7, forma de entrega 1) já
existia — `analyze-meal` gera `coach_notes` a cada refeição registada,
comparando com a meta diária e a média das últimas 5 refeições do mesmo
tipo. Nunca foi preciso desenhar o gatilho de propósito: acontece sempre,
em todos os modos de registo (foto e manual).

O que faltava era a correção: o prompt não sabia nada sobre restrições
alimentares. Um vegetariano podia receber "adiciona frango" como sugestão
final — exatamente o cenário que motivou o campo `dietary_restrictions`.

Corrigido: `attachMealCoachNotes` passa a incluir `dietary_restrictions` e
`dietary_notes` na busca ao perfil, e `dietaryRestrictionsPromptBlock()`
(nova função, testada isoladamente) monta o bloco de restrições que entra no
prompt do Gemini, com a mesma regra dura usada no `coach-chat`: nunca sugerir
o que a restrição proíbe, mesmo em troca de não sugerir nada.

Esta é a **terceira cópia** de `DIETARY_RESTRICTION_INFO` (a primeira em
`src/utils/diet.js`, a segunda em `coach-chat/index.ts`) — cada Edge Function
empacota só a sua pasta, por isso não há forma de partilhar código entre
elas sem um passo de build extra. Se as restrições mudarem, mudar as três.

Verificado: 7 testes Deno novos, os 41 existentes do `coach-chat` continuam
verdes. Função `analyze-meal` reimplantada (v20).

## 11. Card-resumo do Coach na Home (2026-08-11)

Implementa a **forma de entrega 3** decidida no Bloco 7: um card rotativo no
Início com até quatro mensagens independentes — recapitulação recente, avisos
de hoje, sugestão de refeição, preparação para amanhã.

### Geração — decisão

1x por dia, cacheado, gerado na **primeira abertura da app nesse dia** — não a
cada abertura. Mantém o custo de Gemini proporcional a utilizadores ativos por
dia, não a aberturas da app. Troca aceite: o resumo pode ficar desatualizado
se o atleta treinar a meio do dia — aceitável para um resumo; os alarmes
continuam a sair de `dayNutrientStatus`, calculado ao vivo. Um botão
"Atualizar" no card força regeneração (`force: true`).

**Revisto 2026-09-24:** a troca deixou de ser aceitável — registar a corrida
às 16h deixava o recap da meia-noite a dizer "Tens hoje o último treino de
corrida…". Agora o resumo refaz-se (`force: true`) quando entra, sai ou muda
de distância/data uma corrida ou treino de ginásio dos últimos 7 dias
(`src/utils/dailySummaryRefresh.js`, arrancado em `main.jsx`; a primeira
lista de cada sessão é o ponto de partida, e registos seguidos juntam-se num
pedido). Refeições não disparam — o custo de uma chamada ao modelo por
refeição não compensa; ficam para o "Atualizar" e para o dia seguinte.

**Carga (ACWR) — fora do cartão (2026-09-24).** O "Aviso de hoje" dizia
"Carga de treino desta semana muito elevada (ACWR …). Considera um dia de
recuperação ativa." a quem só tinha cumprido o plano (12 km feitos contra 17
prescritos) e com corridas em só 2 das 4 semanas. Regras novas, em
`_shared/formulas/runLoadAlert.ts`:

- O rácio só conta como risco com corridas em pelo menos 3 das 4 semanas
  **e** carga dos últimos 7 dias acima de 1,1× o que o plano aceite previa
  para esses dias (ou sem corridas no plano). Sem histórico, o rácio nem vai
  ao modelo (`acwr.ratio: null`).
- O cartão não muda o plano (regra no prompt; a exceção é o check-in).
  Quando a carga conta como risco, o `coach-daily-summary` abre um assunto
  por resolver (`coach_intervention_status: 'needed'`, motivo com a etiqueta
  `[carga]`) — o Início mostra-o e leva ao chat.
- Abre-se na **passagem** para alerta, não enquanto dura
  (`runLoadInterventionToOpen`): não abre se o resumo anterior de hoje já
  via o alerta, nem se o alerta (com plano) já existia em algum dos 7 dias
  anteriores — cada dia lido com a sua janela e só com as corridas
  registadas até ao fim dele. Ler o passado com a janela de hoje reabria o
  assunto quase todos os dias (revisão pré-deploy de 0743341, bloqueada).
- Só com plano aceite nesses dias: a conversa do chat é de desvio ao plano.
  Sem plano, o risco fica no recap (`conta_como_risco`).
- Com outro assunto por resolver, este perde-se (não fica à espera): só há
  um de cada vez, e no resumo seguinte as corridas já não são novas.
- Um plano que começa a meio da janela só responde pelos seus dias; um
  plano que já vinha de trás responde pela janela inteira (os descansos sem
  nada a dizer não têm item). Um plano só de refeições não é plano de treino.
- Um episódio fecha com 3 dias calmos seguidos (≤1,30, sem histórico ou
  dentro do plano); um pico depois disso é novo e abre outra vez. Um dia
  calmo sozinho não chega — o rácio oscila com 3 ou 4 corridas na janela.

**Sem dados, sem ACWR — em toda a app (2026-09-24).** O atleta corre mais do
que regista e não vai registar o histórico: "se a app não tem dados, não
apresenta dados". A regra de histórico passou a ser uma só,
`RUN_ACWR_MIN_HISTORY_WEEKS` em `_shared/formulas/runAcwr.ts` (corridas em 3
das 4 semanas; antes bastava uma corrida antes da janela aguda), e todos a
seguem:

| Onde | Sem histórico |
|---|---|
| Dashboard de corrida, Visão geral, avisos (biEngine) | "Sem dados", sem número nem alerta |
| Gráfico semanal do ACWR | a linha do rácio tem um buraco nessas semanas |
| Índice de Prontidão (Home, hub da prova) | o pilar "Carga de Treino" não entra |
| ACWR combinado (chat) | o de corrida conta 0; só aparece se o ginásio tiver histórico (regra própria do ginásio) |
| Volume semanal (viabilidade da prova, avisos, hub) | desconhecido (`knownWeeklyVolume`): nem "volume insuficiente" nem "o teu volume é X km/semana" |
| Chat da Carol | "ACWR: SEM HISTÓRICO SUFICIENTE — o rácio não existe" |
| Resumo do dia | `acwr.ratio: null` |
| Guarda dos planos | não se aplica |

Com histórico, a linha de ACWR do chat diz se a carga está DENTRO ou ACIMA
do plano que a Carol prescreveu (a mesma leitura do cartão), e a doutrina só
manda alertar/descarregar quando está acima.

Sem histórico, o volume de referência para planear é o do **nível do
perfil** (`levelReferenceWeeklyKm`), e a Carol não pergunta ao atleta quanto
corre ("ela já conhece o meu nível de experiência"):
- **partida**: o limite inferior do intervalo do nível
  (`LEVEL_WEEKLY_KM_RANGE`, Bloco 0 #1 — 15/25/40/60 km/semana, o mesmo do
  formulário do perfil);
- **alvo**: o pré-requisito da doutrina para o nível e a distância da prova
  principal mais próxima (`MIN_VOLUME_KM`, Bloco 1 #2) — onde chegar, não de
  onde partir. A primeira versão usava o alvo como partida: um iniciante com
  maratona partia de 35 km/semana (revisão pré-deploy de 195bb0d).
É um ponto de partida para calibrar, não uma medida: não bloqueia planos. A
linha lembra também que uma semana pesada depois de semanas vazias pode ser
regresso de uma paragem, e sem corridas nenhumas pergunta se tem corrido
(não quantos km). A nutrição do chat continua a contar a energia das corridas
registadas, com ou sem histórico.

**Guarda de carga dos planos (2026-09-24).** A doutrina mandava respeitar o
ACWR ao propor um plano, mas nada o verificava. `propose_training_plan`
projeta agora a carga dia a dia com tudo cumprido (`planLoadViolations`): as
corridas registadas, os treinos por fazer do plano em curso antes da
proposta (fixos) e os da proposta. Com histórico, as janelas de 7 dias em que
é **a proposta** que leva o ACWR acima de 1,50 (sem ela ficaria ≤1,50) fazem
o plano não ser gravado, e o modelo recebe, por janela, as datas, os km já
corridos + do plano em curso + da proposta e o máximo que cabe à proposta
(aguda ≤ 1,5 × anterior ÷ 2,5). Avalia-se do primeiro dia da proposta até 6
dias depois do último. A prova não conta (é um dado). Uma falha a ler deixa
passar. A primeira versão comparava só com as corridas registadas e atribuía
à proposta a carga do plano em curso — nem uma rodagem de 1 km passava
(revisão pré-deploy de bf21a2b, bloqueada).

### Modelo

`coach_daily_summary` — uma linha por `(user_id, date)`, upsert na segunda
geração do mesmo dia (nunca acumula). Cada mensagem é uma coluna nullable —
o card só mostra as preenchidas.

### Edge Function

`coach-daily-summary`: sem `force`, devolve a linha de hoje se existir sem
chamar o Gemini. Contexto enviado: metas diárias, refeições/água de hoje,
corridas/ginásio dos últimos 7 dias, itens do plano de hoje, amanhã e depois
de amanhã (cada dia no seu próprio balde — `plano_treino_hoje_<data>`,
`plano_treino_amanha_<data>`, `plano_treino_depois_de_amanha_<data>`; o
balde de "depois de amanhã" é só contexto extra, o prompt proíbe descrevê-lo
como fazendo parte de amanhã), próxima prova, restrições alimentares (mesma
regra dura das outras funções — nunca sugerir o que a restrição proíbe). É a
**quarta cópia** de `DIETARY_RESTRICTION_INFO` — ver a nota em
`analyze-meal/index.ts`.

### Interface

`CoachDailySummaryCard` — mesma família visual do `NextRaceCard` (glass, glow
radial, 28px de raio), paleta cyan do módulo Coach. Navegação manual por
toque entre mensagens (sem rotação automática por temporizador). Estado de
carregamento com esqueleto; estado vazio quando não há nada a assinalar.

### Verificado

Migração aplicada e espelhada; Edge Function testada (8 testes Deno na função
pura de contexto) e reimplantada; store com 7 testes; componente com 8 testes
RTL — **um deles apanhou um bug real**: um campo com só espaços em branco
("  ") não era filtrado como ausente, por não haver `.trim()` antes do
filtro. Corrigido antes de fechar a tarefa.

Confirmado ponta a ponta no browser com dados reais: o Gemini gerou uma
recapitulação real a partir do histórico ("Estás sem treinar há 5 dias...").
160 testes Vitest + 41 Deno (coach-chat) + 8 (analyze-meal) + 8 (coach-daily-summary)
= todos verdes; build limpo.

## 12. Toggle de metas escritas pelo Coach (2026-08-11)

Implementa a **camada 1** da DECISÃO N1: o Coach pode escrever proteína e
gordura diretamente no perfil, mas só se o atleta autorizar, e o valor fica
marcado como "definido pelo Coach" na interface.

### Porque só proteína e gordura

DECISÃO N1 distingue metas **estáveis** (proteína, gordura — mudam com peso e
nível, não com o dia) de metas **variáveis** (calorias, hidratos, água — mudam
por dia consoante o treino, calculadas em `planAffectsDay()`, nunca gravadas
fixas). Escrever calorias/hidratos aqui contrariaria a própria decisão que
motivou esta funcionalidade — por isso a ferramenta do Coach nem aceita esses
campos.

### Modelo

`protein_goal_set_by_coach` e `fat_goal_set_by_coach` (origem do valor atual,
só para a UI). Uma edição manual do atleta desliga a flag correspondente — o
valor deixa de ser "do coach" no momento em que é substituído.

`profiles.coach_can_set_nutrition_goals` (o interruptor "O Coach pode ajustar
as metas") deixou de ser lido a 2026-09-22 (bug #41): a Carol propõe sempre
por `update_goals`, que nunca escreve no perfil — cria uma proposta que o
atleta aceita ou recusa. A coluna fica na base de dados sem uso.

Depois de uma avaliação corporal, a Carol chama o atleta ao chat para definir
objetivos quando faltam, e para os rever quando a avaliação mostra que deviam
mudar (`goals_review` na resposta do analyze-body). O motivo da intervenção
leva a etiqueta `[objetivos]` (`_shared/formulas/goalsIntervention.ts`): o
coach-chat conduz uma conversa de convite em vez da de desvio ao plano, e a
app fecha a intervenção quando o atleta aceita ou recusa a proposta.

Regras que evitam chamar o atleta em repetição:
- "Rever" só vem da avaliação **mais recente** e com **≤ 7 dias** (a mesma
  régua do peso do perfil).
- O convite a **definir** objetivos (quando faltam) volta no máximo a cada
  **7 dias** depois de uma proposta ou de um "agora não" (decidido a
  2026-09-23: insiste, mas não a cada pesagem).
- Nunca "rever" nos **14 dias** a seguir a uma proposta de objetivos (aceite,
  recusada ou por decidir). Dizer "agora não" no chat (`atleta_ignorou`) ou
  dispensar o aviso no Início grava uma proposta `recusado` vazia só para
  contar nesta espera — não aparece em lado nenhum.
- O motivo antigo "faltam objetivos", sem etiqueta (anterior a 2026-09-22),
  também conta como conversa de objetivos.
- A app só fecha a intervenção se o motivo lido no servidor ainda for de
  objetivos, com um update condicionado a esse motivo: um desvio ao plano
  registado entretanto nunca é apagado.

### Coach

Ferramenta `update_goals` (nasceu como `update_nutrition_goals`). Nunca
escreve no perfil: cria uma proposta em `coach_goal_proposals`, que o atleta
aceita ou recusa na persiana do Coach. Até 2026-09-22 recusava sem o
interruptor de autorização ligado; desde o bug #41 está sempre disponível — a
decisão do atleta na persiana é a autorização.

### Interface

Perfil → Metas: uma nota diz que a Carol pode propor metas no chat e que só
mudam se o atleta aceitar (o toggle "O Coach pode ajustar as metas" saiu a
2026-09-22, bug #41). Os campos de Proteína e Gordura
mostram um selo "Coach" (cor do módulo Coach) quando o valor atual veio dele;
editar o campo à mão remove o selo e grava as duas mudanças juntas (valor +
flag) na mesma gravação.

### Bug real encontrado e corrigido

Ao testar a ferramenta ponta a ponta, o `coach-chat` devolveu 502 com
`"Role 'function' is not supported"` — a geração atual do Gemini por trás do
alias `-latest` deixou de aceitar `role: "function"` no turno que devolve o
resultado de uma tool, algo que já **todas** as ferramentas anteriores
(`get_nutrition_history`, `propose_training_plan`, etc.) usavam. Não era um
bug desta funcionalidade — era latente em todo o loop de function-calling, e
só se tornou visível porque foi a primeira vez nesta sessão que o loop correu
sob a geração de modelo nova. Corrigido para `role: "user"`, que a API aceita.
Mesma classe de instabilidade que o comentário sobre `thinkingConfig` já
documentava para este alias.

### Verificado

52 testes Deno (`coach-chat`) + 166 Vitest, todos verdes. Testado ponta a
ponta no browser: liguei o toggle no Perfil, pedi ao Coach no chat para
ajustar a proteína para 165 g, confirmei a escrita na BD
(`protein_goal_set_by_coach=true`) e o selo "Coach" a aparecer no Perfil.
Dados de teste repostos (proteína, flags, mensagens do chat) depois da
verificação.

## 13. Doutrina em src/coach-knowledge/ (2026-08-11)

Converte `specs/coach-investigacao.md` (8 blocos, 73 perguntas) em ficheiros
consultáveis por assunto — `src/coach-knowledge/00-*.md` a `07-*.md`, mais
um `README.md` com o mapa de cobertura (o que já está wired em código vs. o
que ainda não). Gerado por script (não transcrito à mão) para garantir
fidelidade byte-a-byte com a investigação original — ver
`src/coach-knowledge/README.md` para a explicação de como cada Edge Function
usa isto (regras numéricas viram constantes TS duplicadas, nunca importadas
diretamente — cada função só empacota a sua própria pasta).

**Fechado o gap que ficou por resolver no §9**: o campo `meal_suggestion`
(no plano, no resumo diário, no comentário de refeições) passa a citar a
doutrina do Bloco 7 em vez do conhecimento geral do Gemini — distribuição de
macros por refeição, equivalência proteína/alimento do INSA/PortFIR, comida
pré-prova, e a instrução explícita de somar os alimentos em vez de copiar
ementas de exemplo (a mesma imprecisão que a própria investigação apontou na
resposta original).

Verificado com um pedido real no chat ("que comer antes/depois do longão de
sábado") — a resposta citou os alimentos exatos da doutrina (pão branco/mel,
aveia+banana, skyr, arroz/massa/batata-doce), não sugestões genéricas.
71 testes Deno (coach-chat) + 166 Vitest, todos verdes. Três funções
reimplantadas (`coach-chat`, `coach-daily-summary`, `analyze-meal`).

**Por fazer, documentado no README da doutrina**: só o Bloco 7 e parte do
Bloco 0/2.3 estão de facto wired em código. Os restantes (progressão de
carga, RED-S automático, doutrina de ginásio, hierarquia de alarmes
centralizada) continuam só como referência de leitura — a investigação está
completa, a implementação não.
