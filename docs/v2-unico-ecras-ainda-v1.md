# V2 único UI: os ecrãs que ainda são v1 por dentro (Frontend, 2026-12-06)

Desde que a v2 é o único UI, todos estes já aparecem com os tokens da v2 (fundo, painéis, texto) e o tema escolhido. Mas a marcação continua a ser a da v1: não usam componentes nem classes v2.

«Moldura» quer dizer que o ecrã abre dentro do PremiumModal v2 (o contorno, o fundo e o raio são v2), mas o conteúdo continua v1.

## V1 por dentro (sem nada específico da v2)
1. Auth (o ecrã de entrada) e o OfflineBootScreen
2. Onboarding (Onboarding, OnboardingSteps)
3. AppTutorial
4. Admin: todos os separadores e todos os painéis de Competições
5. Registo de refeição (MealRegistration)
6. Registo corporal (BodyRegistration)
7. Evolução › Nutrição (Nutrition, NutritionDashboard e os gráficos e cartões)
8. Evolução › Corpo (Body, BodyDashboard, BodyCharts, BodyCalendar, BodyAssessmentDay)
9. Evolução › Ginásio (GymDashboard; só muda uma cor)
10. Despensa: PantrySection e as três folhas (com moldura)
11. Armário: Armario, ExerciseLockerSection e ExerciseSheet (com moldura), e o ExerciseLockerPicker (dentro do editor v2)
12. Água: WaterSheet e WaterTracker
13. Calculadora de ritmo (PaceCalculatorSheet)
14. PlanoScreen e MealSheet
15. Reportar problema (🐞, ReportIssueButton) e BugNotificationsHandler (com moldura)
16. Troféu (Cup*): inscrição, Troféu, jornada, classificação, promover, etc.
17. RaceMemoriesSheet, RaceMuralSheet, RaceRemoveDialog (com moldura)
18. PlanProposalBottomSheet (com moldura)
19. Folhas de ajuda (ExperienceLevelHelp, RunTrainingTypeHelp), ConfirmDeleteModal e UnsavedChangesModal (com moldura)
20. Dentro do Perfil: DataExportSection, AccountDeletionSection e a faixa do pedido de eliminação, Tabelas (consentimento e ecrã), OndeEstas, BadgeDetailSheet, BadgesPorGanharSheet, ShoeCabinet
21. BadgeMoment, RecordConfirmation, AchievementCard, RaceListCard
22. Peças v1 dentro do Início v2: RaceCard (only="extras", o Troféu), GettingStartedCard, WeekDoneRibbon

## Parciais (casca v2, conteúdo v1, ou só cor e texto)
- Evolução › Corrida (RunDashboard)
- Registo de ginásio: só o passo do print e o ExerciseEditor são v2
- CarolWelcome
- GymClassesCard
- Os gráficos e KPIs do BI: KPICard, IntensityDonut, StackedAreaChart, VolumeLoadChart, CrossMetricsChart, ACWRChart, PeriodNavigator
