# Responder a uma proposta de plano numa só transação

**Estado: proposta de 2026-12-24, por decidir com o Rui. Nada disto existe na base.**
Complementa `plano-vinculado-a-prova.md` §4.6, que diz o que aceitar e recusar fazem hoje.

## 1. Porquê

Aceitar uma proposta são 3 a 20 pedidos seguidos da app à base (limites, treinos, refeições,
proposta). Cada um grava-se sozinho. O que a app faz hoje para isso não estragar o plano:

- uma resposta de cada vez no mesmo aparelho;
- perguntar à base, duas vezes, se a proposta ainda está por responder;
- marcar a proposta (`accepted_at`, ainda `proposto`) antes de mexer no plano: um aceite que
  falhou a meio só se acaba a aceitar outra vez, e a recusa não segue;
- passos que se podem repetir.

O que isso não resolve:

| O que pode acontecer | Efeito |
|---|---|
| O aceite falha a meio e o atleta não volta a tentar | O plano fica incompleto até ele aceitar outra vez |
| A prova é apagada, ou passa para antes da proposta, com uma aceite a meio | A proposta passa a `recusado`, e já não se consegue acabar (`planos-seguidos-por-corrigir.md` §1) |
| Um aparelho escreve os limites do plano muito depois de o outro ter acabado | O plano pode ficar com limites antigos |
| Outra recusa chega entre dois passos do bloco novo | Vale o aceite, mas um treino feito pode voltar ao bloco fechado |
| Duas propostas diferentes aceites ao mesmo tempo em dois aparelhos | Podem ficar dois planos aceites nos mesmos dias |

## 2. Proposta

Uma função na base, `answer_plan`, que faz tudo ou nada.

```
answer_plan(p_plan_id uuid, p_accept boolean, p_seen jsonb, p_writes jsonb) returns jsonb
  → { "ok": true|false, "reason": "aceite" | "recusada" | "mudou" }
```

As regras de negócio (ajuste ou bloco novo, em que dia entra cada refeição, como se junta um
jantar a um dia) **ficam na app**, em `planAcceptance.js`, `planMeals.js` e `mealSuggestions.ts`,
onde já têm testes. A app lê, calcula, e manda a lista do que há a escrever. A função:

1. Tranca as respostas desse atleta (`pg_advisory_xact_lock` pelo `auth.uid()`): duas propostas
   ao mesmo tempo passam a uma de cada vez.
2. Lê a proposta com `for update`. Se já não está `proposto`, não escreve nada e devolve o que ficou.
3. Para recusar, muda o estado e acaba.
4. Para aceitar, confirma que os planos aceites e os itens que a app leu são os mesmos (`p_seen`:
   id, plano, estado, limites). Se não são, devolve `mudou`, e a app lê e calcula outra vez.
5. Aplica `p_writes`, por ordem, só com as formas previstas: limites e estado de um plano; plano,
   estado e refeições de um item; apagar um item; apagar a proposta.
6. Confirma no fim que nenhum plano aceite se sobrepõe a outro. Se algum se sobrepõe, desfaz tudo.

`security invoker`, com `search_path` fixo e `execute` só para `authenticated`: a função corre com
as políticas «own rows» que já existem, e não dá à app nada que ela hoje não possa escrever.

### Alternativa que não recomendo

Passar também as regras para SQL. A app mandava só o id e a resposta, mas a junção das refeições
passava a existir em dois sítios (a coach-chat usa a de TypeScript), e os testes de hoje não a cobriam.

## 3. O que muda na app

- `answerPlan` mantém a forma `{ ok, reason }`. O motivo `a_meio` deixa de aparecer em respostas novas.
- A marca em `accepted_at` deixa de se escrever, mas continua a ler-se enquanto houver propostas a meio.
- Esticar até à prova entra na mesma transação.

## 4. Ordem para pôr em produção

1. Migration com a função, aplicada à mão (o workflow não corre migrations). Sozinha, não muda nada.
2. A app passa a chamá-la. Uma app antiga continua a escrever como hoje, e as duas convivem.
3. Semanas depois, tirar da app o caminho antigo.

Nenhuma Edge Function muda. A coach-chat já só marca como `recusado` uma proposta por decidir que
ninguém começou a aceitar (`status = 'proposto'` e `accepted_at` a nulo, no próprio `update`): com a
proposta trancada, ou o faz antes do aceite, ou espera e já a encontra aceite.

## 5. A decidir

1. Avançar com a função, ou ficar com o que a app já faz?
2. A verificação do ponto 2.6 recusa também os planos que já hoje estão sobrepostos na base. Antes
   de a ligar é preciso contá-los (só leitura) e decidir o que lhes fazer. Contagem por fazer.
3. Repetir sozinho quando a resposta é `mudou`: proponho duas vezes, e depois dizer ao atleta.
