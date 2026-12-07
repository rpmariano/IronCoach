# V2 único UI: o que ainda é v1 por dentro (Frontend, atualizado a 2026-12-07)

A lista de 2026-12-06 (22 ecrãs v1 por dentro, mais 5 parciais) ficou fechada nos lotes 1 a 3:

- **Lote 1:** registos, Evolução, BI, Água e Plano.
- **Lote 2:** arranque, Perfil, folhas e modais, Início e peças partilhadas.
- **Lote 3:** Despensa, Armário, Admin, Troféu, memórias, mural, eliminar prova, reportar problema, ginásio e as peças partilhadas dos registos.

Todos os ecrãs da lista antiga já usam a marcação e as classes v2. Os ramos v1 de RunCard, GymSessionCard e PremiumModal saíram.

## Restos conhecidos (não são ecrãs inteiros)

Foram encontrados por grep de `GlassCard|SectionLabel|uppercase|rgba(` em `src/components`. Uma parte são comentários ou o desenho da marca. Rever ficheiro a ficheiro antes de mexer.

- **Ainda com marcadores v1:** RaceHubView, RacePacingPlanCard, CheckinCard (o Início veste-o por fora, em `.v2-embed [data-testid="checkin-card"]`), RunRegistration, OverviewDashboard, RaceCard, RaceBalanceCard, LoadProfileCard, RunAgenda, CoachInsightModal, ScatterTrendChart, AnalysisState, BadgesCard e os gráficos de GraphicsLibrary.
- **GlassCard, SectionLabel e Warning:** continuam a existir para quem ainda os usa. Apagar quando o último importador sair.
- **App.jsx:**
  - Ainda tem ramos v2 de compatibilidade (closeCreationV2, etc.).
  - O lockup do loader tem letter-spacing. É da marca? Decidir.
- **globals.css:** `.brand-coach-word` tem um gradiente em hex. Também é marca.
- **LogoLoader:** os gradientes são o desenho do logo (public/brand/ironcoach-icon.svg). Ficam.
- **CarolCard.jsx:** MessageAction e MessageActions ainda têm `rounded-[11px]` e `font-extrabold`. No Início v2 são vestidos por `.v2-say-act`.
- **CoachInsightButton.jsx:** tem `rgba(0,0,0,0)` no keyframe `coach-pulse-ring`.
- **StatusCard:**
  - O ramo cheio (os anéis) já só é montado pelos testes.
  - WeeklyPlanCard.css tem as classes `wpc-*` sem uso (o DesignSystem/buttonsData.js ainda as cita).
- **v2.css:** a exceção `:not([data-tinta-branca] *)` ficou sem uso e está fixada no v2.themes.test.
- **Por verificar no browser:**
  - O contraste AA no Claro do interruptor do Admin.
  - A opção escolhida do Troféu (`.v2-cup-opt.is-on`) e os botões âmbar.
