# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Corredores e atletas amadores sérios — pessoas que treinam para provas (corrida, ginásio) e querem métricas detalhadas do seu progresso, não apenas um registo casual. A app é pensada para outros utilizadores além do criador, não só para uso pessoal.

## Product Purpose

Nutrição e treino inteligente: permite registar refeições, treinos de ginásio, corridas e avaliações de composição corporal, com o mínimo de fricção possível, e obter orientação da Carol (a treinadora de IA) com acesso a todos esses dados. O centro do produto é a preparação para provas: o hub de cada prova, o plano de ritmos km a km e o balanço depois da prova.

## Positioning

Dois mecanismos igualmente centrais, não um só:

1. **Registo por foto + IA (Gemini)** — em vez de introdução manual, o utilizador tira/carrega um print (app de corrida tipo Strava/Garmin, print da Renpho Health para composição corporal, foto da refeição ou do painel do ginásio) e a IA lê e estima os dados.
2. **Tudo-num-só** — nutrição, ginásio, corrida, composição corporal e um coach de IA, todos na mesma app e com o coach a aceder aos dados de todos os módulos, em vez de ferramentas separadas (ex.: MyFitnessPal só para nutrição, Strava só para corrida).

## Operating Context

PWA instalável (Android/iOS), Supabase (Postgres + Edge Functions) como backend, API Gemini para leitura de prints/fotos, notificações push (Web Push) para lembretes de água. Navegação: Início, Provas (lista e hub de cada prova), o + de registo, Evolução (Geral, Corrida, Ginásio, Nutrição, Corpo) e Carol (chat). Calendário e Perfil no cabeçalho. Registos: corrida, ginásio, refeição (e água) e avaliação corporal. GraphicsLibrary é a biblioteca interna de widgets gráficos.

## Capabilities and Constraints

- Stack: React (Vite SPA), Tailwind CSS, Zustand para gestão de estado global, Lucide Icons, Chart.js, Supabase JS SDK. Testes unitários e de integração implementados com Vitest + Testing Library.
- CI/CD & Qualidade: Pipeline automático via GitHub Actions (`deploy-pages.yml`) que executa testes e build antes de publicar a app em produção (GitHub Pages).
- Infraestrutura de Agentes & Hooks: Sistema de qualidade automatizado em `.agents/` contendo 8 agentes especializados (`quality_orchestrator`, `test_engineer`, `supabase_guardian`, `pwa_auditor`, `a11y_checker`, `docs_keeper`, `spec_writer`, `pre_deploy_reviewer`) e 6 skills (`vitest`, `supabase`, `accessibility`, `pwa-development`, `code-review`, `find-skills`) para validações de código e documentação. Um Git hook de `pre-push` (`.githooks/pre-push`) bloqueia pushes que falhem nos testes ou compilação.
- Design System: o módulo `design-system/` existe como catálogo de componentes com Storybook, mas **não é consumido pela aplicação** — nenhum ficheiro de `src/` o importa. A fonte de verdade dos componentes é `src/components/` (e a `GraphicsLibrary/` interna), com a consistência garantida pelos tokens CSS de `src/styles/globals.css`. Ver PRD secção 4.3 para a dívida técnica registada (incompatibilidade de versões de React e dimensão da migração).
- Botões de Sistema & Ergonomia: Alvo tátil mínimo obrigatório de **44px × 44px**, superfícies neutras para botões de navegação/ações secundárias e botão flutuante (FAB) de 56px em gradiente âmbar (`#d97706` → `#fbbf24`, inline em `Layout.jsx`) — decisão de marca deliberada, não usa `var(--accent)`. (Substitui a decisão anterior de creme `#f3d5ab`/`var(--fab-bg)`, documentada até 2026-08-30 — ver adenda em `.impeccable/critique/ui_audit.md` §2.9.)
- Registo assistido por IA em 4 módulos (refeições, corridas, avaliações corporais, sessões de ginásio), sempre com alternativa de introdução manual.
- Idioma da interface: português (pt-PT), sem alternativa de idioma implementada.
- Três temas, escolhidos no Perfil: Ardósia (escuro, o padrão), Cinza (escuro) e Claro (`src/styles/v2.css`, `src/utils/uiTheme.js`).
- Design v2 (direção C, 2026-11): é a única interface da app desde 950f357b; já não há interruptor. Tipografia: Barlow e Barlow Condensed (self-hosted).
- Em aberto / não decidido: se haverá suporte a outros idiomas, e se o público-alvo se manterá restrito a corredores/atletas ou alargará a um público mais generalista.

## Brand Commitments

- Nome do produto: "IronCoach" (o repositório e o projeto Supabase ainda se chamam IronHealth; é só o nome técnico).
- Logótipo: o chevron duplo âmbar e ciano dentro de um hexágono, com "IRONCOACH" e "AI-POWERED". Não reabrir sem pedido explícito do utilizador.
- Cores com significado, uma cor um sentido:
  - ciano `--coach` `#22d3ee`: a Carol (e o foco de teclado); não serve para mais nada;
  - âmbar `--race` `#fbbf24`: a prova, só a prova;
  - as áreas em néon (decisão do Rui, 2026-12-20, a «dose forte»), na Ardósia: corrida lima `#c6f432`, ginásio azul `#78acff`, nutrição lilás `#dcb2ff`, corpo rosa `#ff7cc6`; o Cinza e o Claro têm os seus em `v2.css`. Dois papéis: `--run`, `--gym`, `--nutrition`, `--body` para texto, ícone, traço e gráfico (escuros no Claro); `--fill-*` para a cor cheia, sempre com a tinta `--fill-ink`;
  - as marcas da semana (Início) e do Calendário usam a cor cheia da área (`--v2-week-run` e `--v2-week-gym` = `--fill-*`, `--v2-week-race` = a prova), uma cor por módulo nos dois; no Claro com um aro escuro;
  - verde `--ok`, laranja `--warn` (nunca âmbar), vermelho `--danger`;
  - a cor cheia de uma área só enche o herói e o separador ativo da Evolução, a linha do título do treino do dia no Início, o ícone dos cartões das áreas e as marcas da semana e do Calendário; nunca botões de ação, navegação ou o «+», que ficam neutros (uma escolha marcada num registo, como o esforço, pode levar a cor da área). Sem brilhos nem gradientes. O nome, o ícone ou a forma acompanham sempre a cor.
  Fonte de verdade: `src/styles/tokens/colors.css` e `src/styles/v2.css`.
- A Carol é a voz do produto: a treinadora de IA, em primeira pessoa, com rosto próprio (avatar em croché, versão de cabelo castanho).
- Tom de voz: energético e informal/direto — não clínico nem formal.
- Idioma da interface e das respostas da Carol: sempre português de Portugal (pt-PT), sem gerúndio brasileiro, sem travessões e sem termos ingleses quando há palavra portuguesa (ritmo, afinação, leitura). Ritmo escreve-se «5:09 /km».

## Evidence on Hand

Dados reais vêm do backend Supabase do próprio utilizador (sem dados de demonstração/testemunhos fictícios). Nenhum estudo de caso, imprensa ou testemunho existe — trabalho futuro não deve inventar nenhum.

## Product Principles

1. Minimizar fricção de registo — a foto/print é o caminho principal, a introdução manual é sempre a alternativa, nunca a única via.
2. Um sistema, não cinco apps — o coach e o resumo do Início devem refletir dados de todos os módulos, não tratar cada vertical como silo.
3. Métricas para quem treina a sério — preferir precisão e detalhe (splits, esforço, macros) a simplificação excessiva, já que o público-alvo já treina com objetivos concretos.
4. A marca (nome, paleta, logótipo) é estável — mudanças visuais futuras são refinamento, não substituição, salvo pedido explícito em contrário.

## Accessibility & Inclusion

Padrão certificado nesta auditoria: **WCAG 2.1 AA** (contraste de texto `#0f172a` > 7:1, foco de teclado visível, alvos de toque ≥44×44px em todos os elementos interativos, FAB 56×56px e atributos `aria-label` em botões de ícones). Simulações de experiência validadas para as personas *Mariana* (Corredora de Maratonas), *Tiago* (Ginásio & Recomposição Corporal) e *Coach André* (Assistente Virtual IA).
