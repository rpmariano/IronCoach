import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import {
  buildWeeklyVolumeLine,
  computeRunRecordContext,
  formatHrZonesLine,
  formatSplitsLine,
  buildYesterdaySection,
  gymFacts,
  keepImageOnlyDetails,
  planningFrameSection,
  resolvePhotoPaths,
  resolveReanalysisTypes,
} from "./index.ts";
import { seriesPromptSection } from "../_shared/seriesBlock.ts";

Deno.test("planningFrameSection: com plano e com prova deve retornar vazio", () => {
  assertEquals(planningFrameSection(true, true), "");
});

Deno.test("planningFrameSection: com plano e sem prova deve retornar nota de enquadramento de manutencao", () => {
  const bloco = planningFrameSection(true, false);
  assertStringIncludes(bloco, "NOTA DE ENQUADRAMENTO");
  assertStringIncludes(bloco, "NÃO serve nenhuma prova");
});

Deno.test("planningFrameSection: sem plano e com prova deve retornar enquadramento de prova sem plano", () => {
  const bloco = planningFrameSection(false, true);
  assertStringIncludes(bloco, "PROVA AGENDADA, SEM PLANO");
  assertStringIncludes(bloco, "NUNCA digas que este registo está");
});

Deno.test("planningFrameSection: sem plano e sem prova deve retornar enquadramento livre", () => {
  const bloco = planningFrameSection(false, false);
  assertStringIncludes(bloco, "SEM PROVA E SEM PLANO");
  assertStringIncludes(bloco, "quer MANTER os seus hábitos");
});

Deno.test("resolvePhotoPaths: sem keep_paths fica tudo; com keep_paths só o que a corrida já tinha", () => {
  assertEquals(resolvePhotoPaths(["u/a.jpg", "u/b.jpg"], undefined), { kept: ["u/a.jpg", "u/b.jpg"], dropped: [] });
  assertEquals(resolvePhotoPaths(["u/a.jpg", "u/b.jpg"], ["u/b.jpg", "u/inventado.jpg"]), { kept: ["u/b.jpg"], dropped: ["u/a.jpg"] });
  assertEquals(resolvePhotoPaths(["u/a.jpg"], []), { kept: [], dropped: ["u/a.jpg"] });
  assertEquals(resolvePhotoPaths(null, ["u/a.jpg"]), { kept: [], dropped: [] });
});

// Régua única do recorde (ação 5.3): computeRunRecordContext substitui o
// antigo min(pace) de qualquer distância — com escalão e margem, a mesma
// régua que @formulas/runRecord.ts usa no cliente (RecordConfirmation), para
// o comentário da corrida e o cartão de confirmação não poderem discordar.
Deno.test("computeRunRecordContext: sem candidatos, tudo null", () => {
  const run = { id: "n", date: "2026-09-20", distance_km: 10, duration_seconds: 2880, details: null };
  assertEquals(computeRunRecordContext(run, []), { bestPacesLine: null, personalRecordKind: null });
});

Deno.test("computeRunRecordContext: bate o ritmo no escalão dos 10 km — recorde de pace", () => {
  const candidates = [{ date: "2026-08-01", distance_km: 10, duration_seconds: 3000 }]; // 5:00/km
  const run = { id: "n", date: "2026-09-20", distance_km: 10, duration_seconds: 2880, details: null }; // 4:48/km
  const { bestPacesLine, personalRecordKind } = computeRunRecordContext(run, candidates);
  assertEquals(personalRecordKind, "pace");
  assertStringIncludes(bestPacesLine!, "10k 5:00/km (2026-08-01)");
});

Deno.test("computeRunRecordContext: mais longa do que sempre, com pelo menos três corridas antes — recorde de distância", () => {
  const candidates = [
    { date: "2026-07-01", distance_km: 8, duration_seconds: 2400 },
    { date: "2026-07-08", distance_km: 9, duration_seconds: 2700 },
    { date: "2026-07-15", distance_km: 7, duration_seconds: 2100 },
  ];
  const run = { id: "n", date: "2026-09-20", distance_km: 12.5, duration_seconds: 4500, details: null };
  assertEquals(computeRunRecordContext(run, candidates).personalRecordKind, "distance");
});

Deno.test("computeRunRecordContext: mais lenta do que o melhor não é recorde, mas os melhores por escalão aparecem na mesma", () => {
  const candidates = [{ date: "2026-08-01", distance_km: 10, duration_seconds: 2800 }]; // 4:40/km
  const run = { id: "n", date: "2026-09-20", distance_km: 10, duration_seconds: 3000, details: null }; // 5:00/km
  const { bestPacesLine, personalRecordKind } = computeRunRecordContext(run, candidates);
  assertEquals(personalRecordKind, null);
  assertStringIncludes(bestPacesLine!, "10k 4:40/km (2026-08-01)");
});

Deno.test("resolveReanalysisTypes: o corpo válido ganha; inválido ou ausente fica o gravado; tipo de outro kind nunca passa", () => {
  const existing = { kind: "treino", training_type: "continuo", details: { race_type: null } };
  assertEquals(resolveReanalysisTypes(existing, {}), { kind: "treino", trainingType: "continuo", raceType: null });
  assertEquals(resolveReanalysisTypes(existing, { training_type: "longo" }), { kind: "treino", trainingType: "longo", raceType: null });
  assertEquals(resolveReanalysisTypes(existing, { training_type: "inventado" }), { kind: "treino", trainingType: "continuo", raceType: null });
  assertEquals(resolveReanalysisTypes(existing, { kind: "competicao", race_type: "10k" }), { kind: "competicao", trainingType: null, raceType: "10k" });
  assertEquals(resolveReanalysisTypes({ kind: "competicao", training_type: null, details: { race_type: "trail" } }, { kind: "lixo" }), { kind: "competicao", trainingType: null, raceType: "trail" });
});

// ── buildWeeklyVolumeLine ────────────────────────────────────────────────
// Bug relatado 2026-09-21: "A análise diz que terminei o volume semanal...
// Sendo hoje o primeiro dia da semana. Está errado." Havia aqui uma janela
// ROLANTE dos "7 dias terminados hoje": numa segunda-feira essa janela cobre
// quase toda a semana anterior, e a Carol lia o número como a semana
// cumprida — quando a semana de calendário (segunda a domingo) tinha
// acabado de começar.
Deno.test("buildWeeklyVolumeLine: numa segunda-feira, só conta o que se correu HOJE — não a semana anterior inteira", () => {
  const runs = [
    { date: "2026-09-14", distance_km: 10 }, // segunda anterior
    { date: "2026-09-16", distance_km: 8 },
    { date: "2026-09-18", distance_km: 12 },
    { date: "2026-09-20", distance_km: 21 }, // domingo anterior
    { date: "2026-09-21", distance_km: 8 },  // hoje, segunda — a corrida acabada de registar
  ];
  const linha = buildWeeklyVolumeLine(runs, "2026-09-21");
  assertStringIncludes(linha, "8.0 km em 1 corrida(s)");
  assertStringIncludes(linha, "ainda a decorrer (dia 1 de 7, segunda a domingo)");
  // A janela rolante do bug dava 8+21+12+8 = 49 km — não pode voltar a aparecer.
  assertEquals(linha.includes("49.0"), false);
});

Deno.test("buildWeeklyVolumeLine: ao domingo a semana está completa — sem \"ainda a decorrer\"", () => {
  const runs = [
    { date: "2026-09-14", distance_km: 10 },
    { date: "2026-09-20", distance_km: 21 },
  ];
  const linha = buildWeeklyVolumeLine(runs, "2026-09-20");
  assertStringIncludes(linha, "31.0 km em 2 corrida(s)");
  assertEquals(linha.includes("ainda a decorrer"), false);
});

Deno.test("buildWeeklyVolumeLine: a meio da semana (quinta, dia 4 de 7), soma só segunda a quinta", () => {
  const runs = [
    { date: "2026-09-14", distance_km: 10 }, // segunda desta semana
    { date: "2026-09-16", distance_km: 8 },  // quarta
    { date: "2026-09-17", distance_km: 6 },  // quinta, hoje
  ];
  const linha = buildWeeklyVolumeLine(runs, "2026-09-17");
  assertStringIncludes(linha, "24.0 km em 3 corrida(s)");
  assertStringIncludes(linha, "ainda a decorrer (dia 4 de 7, segunda a domingo)");
});

Deno.test("buildWeeklyVolumeLine: sem corridas nenhumas, string vazia — sem crash", () => {
  assertEquals(buildWeeklyVolumeLine([], "2026-09-21"), "");
});

Deno.test("keepImageOnlyDetails: editar à mão não apaga a app de origem nem o que só os prints dão", () => {
  const antes = { source_app: "samsung_health", regularity_score: 82, recommended_hydration_ml: 600, avg_heart_rate_bpm: 140 };
  const formulario = { avg_heart_rate_bpm: 150, cadence_spm: 170 };
  assertEquals(keepImageOnlyDetails(antes, formulario), {
    avg_heart_rate_bpm: 150, cadence_spm: 170,
    source_app: "samsung_health", regularity_score: 82, recommended_hydration_ml: 600,
  });
  // O que o formulário traz ganha; sem nada antes, fica como veio.
  assertEquals(keepImageOnlyDetails(antes, { source_app: "garmin" })?.source_app, "garmin");
  assertEquals(keepImageOnlyDetails(null, formulario), formulario);
  // Sem métricas no formulário (details null): fica só o que os prints davam.
  assertEquals(keepImageOnlyDetails({ source_app: "strava" }, null), { source_app: "strava" });
  assertEquals(keepImageOnlyDetails({}, null), null);
});

Deno.test("keepImageOnlyDetails: a temperatura do relógio sobrevive a uma edição manual — incluindo 0 °C (5.6)", () => {
  assertEquals(keepImageOnlyDetails({ temperature_c: 0, source_app: "garmin" }, { cadence_spm: 170 }), { cadence_spm: 170, temperature_c: 0, source_app: "garmin" });
  assertEquals(keepImageOnlyDetails({ temperature_c: -3 }, null), { temperature_c: -3 });
  // Uma temperatura nova (reanálise) ganha à antiga.
  assertEquals(keepImageOnlyDetails({ temperature_c: 12 }, { temperature_c: 24 }), { temperature_c: 24 });
});

// ── A gestão do esforço ao longo da corrida (feedback de 2026-09-25) ──────

Deno.test("formatSplitsLine: o ritmo de cada volta, com o número da volta mesmo quando uma falha", () => {
  assertEquals(
    formatSplitsLine([
      { distance_km: 1, time_seconds: 300 },
      { distance_km: 1, time_seconds: null },
      { distance_km: 1, time_seconds: 312 },
      { distance_km: 0.5, time_seconds: 160 },
    ]),
    "Parciais (ritmo de cada volta, por km): 1: 5:00 · 3: 5:12 · 4 (500 m): 5:20. Km mais rápido: o 1 (5:00); mais lento: o 3 (5:12)" +
      ". As voltas que não são de 1 km (4: 500 m) nunca são «um km» — nem o mais rápido, nem o mais lento, nem «o último km», nem " +
      "«1 km em …»; se falares de uma, diz a distância («os 500 m da volta 4 a 5:20/km»)",
  );
});

Deno.test("formatSplitsLine: sem parciais, ou com um só, não há nada a ler", () => {
  assertEquals(formatSplitsLine(null), null);
  assertEquals(formatSplitsLine([]), null);
  assertEquals(formatSplitsLine([{ distance_km: 1, time_seconds: 300 }]), null);
});

Deno.test("formatHrZonesLine: minutos por zona, sem as zonas vazias", () => {
  assertEquals(
    formatHrZonesLine([{ zone: 1, minutes: 4.6 }, { zone: 2, minutes: 31 }, { zone: 3, minutes: 0 }, { zone: null, minutes: 3 }]),
    "Tempo por zona de FC: Z1 5 min, Z2 31 min",
  );
  assertEquals(formatHrZonesLine(null), null);
});

Deno.test("formatSplitsLine: o resto de 0,02 km (relógio a parar) não é uma volta (bug #61)", () => {
  assertEquals(
    formatSplitsLine([
      { distance_km: 1, time_seconds: 385 },
      { distance_km: 1, time_seconds: 387 },
      { distance_km: 0.02, time_seconds: 6 },
    ]),
    "Parciais (ritmo de cada volta, por km): 1: 6:25 · 2: 6:27. Km mais rápido: o 1 (6:25); mais lento: o 2 (6:27)",
  );
});

Deno.test("formatSplitsLine: 4:59,6 arredonda para 5:00, nunca 4:60", () => {
  assertEquals(
    formatSplitsLine([{ distance_km: 1, time_seconds: 299.6 }, { distance_km: 1, time_seconds: 305 }]),
    "Parciais (ritmo de cada volta, por km): 1: 5:00 · 2: 5:05. Km mais rápido: o 1 (5:00); mais lento: o 2 (5:05)",
  );
});

// Fase 0 do Troféu (2026-09-26): a prova de referência vai no enquadramento
// "prova agendada, sem plano" — e só lá; sem ela, o texto fica igual.
Deno.test("planningFrameSection: sem plano e com prova, diz qual é a prova de referência", () => {
  const principal = { id: "m1", name: "Maratona de Lisboa", date: "2026-10-11", distance_km: 42.195, race_priority: "a" };
  const bloco = planningFrameSection(false, true, principal);
  assertStringIncludes(bloco, `A prova de referência é "Maratona de Lisboa" (2026-10-11, 42,2 km), a próxima prova principal.`);
  assertEquals(planningFrameSection(false, true, null), planningFrameSection(false, true));
  assertEquals(planningFrameSection(true, true, principal), "");
});

// ── Competição por jornadas (specs/trofeu.md §5, Fase 2, 2026-09-26) ──────
// O comentário da corrida leva o bloco da competição logo a seguir à
// memória — e, sem inscrição, uma secção vazia (o prompt fica igual).
Deno.test("jornadas: o bloco da competição entra no prompt do comentário só quando existe", async () => {
  assertEquals(seriesPromptSection(null), "");
  assertEquals(seriesPromptSection(undefined), "");
  // generateCoachNotes não é exportável sem refatorar: confirma-se a montagem no código.
  const src = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
  assertStringIncludes(src, "memoryPromptSection(memoryBlock) + seriesPromptSection(seriesBlock) +\n    `REGRAS OBRIGATÓRIAS:");
  assertStringIncludes(src, 'fetchSeriesBlock(sb, userId, ctx.date, { channel: "run", statusTodayISO: lisbonTodayISO() })');
  // O bloco é o último argumento, DEPOIS do prazo (passado por posição).
  assertStringIncludes(src, "      deadline,\n      (await seriesPromise)?.text ?? null,\n    );");
  assertStringIncludes(src, "  deadline = Number.POSITIVE_INFINITY,\n  // O bloco da competição por jornadas");
});

// ── Caminhada (2026-10-05, runKinds.ts) ──────────────────────────────────
import { buildWalkAnalysisSection, TRAINING_TYPE_KEYS } from "./index.ts";

Deno.test("caminhada: 'caminhada' é um training_type aceite (sem isto gravava-se como treino sem tipo)", () => {
  assertEquals(TRAINING_TYPE_KEYS.includes("caminhada"), true);
  const existing = { kind: "treino", training_type: "continuo", details: { race_type: null } };
  assertEquals(resolveReanalysisTypes(existing, { training_type: "caminhada" }), { kind: "treino", trainingType: "caminhada", raceType: null });
});

Deno.test("caminhada: a análise não a julga como corrida — ritmo esperado, fora da carga, avaliada como recuperação", () => {
  const bloco = buildWalkAnalysisSection(2400);
  assertStringIncludes(bloco, "CAMINHADA, NÃO UMA CORRIDA");
  assertStringIncludes(bloco, "NUNCA julgues o ritmo como se fosse corrida");
  assertStringIncludes(bloco, "corrida pontual");
  assertStringIncludes(bloco, "NÃO conta para a carga de corrida");
  assertStringIncludes(bloco, "(40 min)");
  assertStringIncludes(bloco, "FC média");
  assertStringIncludes(bloco, "cirurgia");
  assertStringIncludes(bloco, "nunca digas \"já podes correr\"");
});

Deno.test("caminhada: nunca é recorde de corrida, e não esconde os recordes das corridas", () => {
  const candidates = [
    { date: "2026-09-01", distance_km: 5, duration_seconds: 1500, kind: "treino", training_type: "continuo" },
    { date: "2026-09-08", distance_km: 6, duration_seconds: 1800, kind: "treino", training_type: "continuo" },
    { date: "2026-09-15", distance_km: 7, duration_seconds: 2100, kind: "treino", training_type: "continuo" },
    { date: "2026-09-20", distance_km: 5, duration_seconds: 900, kind: "treino", training_type: "caminhada" },
  ];
  const walk = computeRunRecordContext(
    { id: "w", date: "2026-10-05", distance_km: 20, duration_seconds: 14400, details: null, kind: "treino", training_type: "caminhada" },
    candidates,
  );
  assertEquals(walk.personalRecordKind, null);
  // A "caminhada" absurda a 3'/km não é o melhor dos 5 km.
  assertStringIncludes(walk.bestPacesLine ?? "", "5k 5:00/km");
});

Deno.test("TRAINING_TYPE_KEYS: a ativação pré-prova grava-se como tipo de treino (bug #84)", () => {
  assertEquals(TRAINING_TYPE_KEYS.includes("ativacao"), true);
});

// ── Bug #94 (Rui, 28/10): o km mais rápido, o «0 km de corrida» e o ginásio de ontem ──
const RUI_SPLITS = [
  { distance_km: 1, time_seconds: 333 }, { distance_km: 1, time_seconds: 330 }, { distance_km: 1, time_seconds: 317 },
  { distance_km: 1, time_seconds: 317 }, { distance_km: 1, time_seconds: 325 }, { distance_km: 0.12, time_seconds: 35 },
];

Deno.test("formatSplitsLine (bug #94): a sobra de 0,12 km não é um km — o mais rápido é o de 5:17", () => {
  const line = formatSplitsLine(RUI_SPLITS)!;
  assert(line.includes("6 (120 m): 4:52"), line);
  assert(line.includes("Km mais rápido: o 3 (5:17); mais lento: o 1 (5:33)"), line);
  assert(line.includes("nunca são «um km»") && line.includes("«os 120 m da volta 6 a 4:52/km»"), line);
  assert(!line.includes("6: 4:52"), line);
});

Deno.test("formatSplitsLine: voltas de 400 m (intervalos) — sem «km mais rápido», com a distância", () => {
  const line = formatSplitsLine([{ distance_km: 0.4, time_seconds: 100 }, { distance_km: 0.4, time_seconds: 98 }, { distance_km: 0.4, time_seconds: 101 }])!;
  assert(line.startsWith("Parciais (ritmo de cada volta, por km): 1 (400 m): 4:10 · 2 (400 m): 4:05"), line);
  assert(!line.includes("Km mais rápido"), line);
  // 0,98 km do GPS é um km.
  assert(formatSplitsLine([{ distance_km: 0.98, time_seconds: 300 }, { distance_km: 1.02, time_seconds: 310 }])!.includes("Km mais rápido: o 2 (5:04); mais lento: o 1 (5:06)"));
});

Deno.test("buildYesterdaySection (bug #94): só ginásio ontem — nada de «0 km de corrida», cardio à parte", () => {
  const gym = {
    name: "Pernas", categories: ["Pernas"], exertion: 7, duration_seconds: 3257,
    workout_session_sets: [
      { exercise_name: "Cadeira extensora", reps: 12, weight: 40, duration_seconds: null },
      { exercise_name: "Bicicleta estacionária", reps: null, weight: null, duration_seconds: 948 },
    ],
  };
  const s = buildYesterdaySection("2026-10-27", [], [gym]);
  assert(!/0[.,]0 ?km|0 corrida|Corridas ontem/.test(s), s);
  assertStringIncludes(s, "Ginásio Pernas (Pernas; 54 min registados, com 16 min de cardio (Bicicleta estacionária) — não deduzas daqui o tempo de força; esforço 7/10)");
  assertStringIncludes(s, "(ex.: o treino de ginásio de ontem)");
  assertStringIncludes(s, "nunca digas «0 km» nem «0 min»");
  assertEquals(buildYesterdaySection("2026-10-27", [], []), "");
});

Deno.test("buildYesterdaySection / gymFacts: zeros e ausentes não entram", () => {
  const s = buildYesterdaySection("2026-10-27", [{ distance_km: 8, effort_rpe: null }, { distance_km: 0, effort_rpe: 0 }], []);
  assertStringIncludes(s, "- Corridas ontem: 2, 8.0 km no total [1.ª corrida: 8.0 km, 2.ª corrida].");
  assert(!s.includes("RPE ?") && !s.includes("0.0 km"), s);
  assertEquals(gymFacts({ name: "Treino", categories: [], duration_seconds: 0, exertion: null }), "Ginásio Treino");
  assertEquals(gymFacts({ name: "Força", categories: ["Peito"], duration_seconds: 2700, exertion: 6 }), "Ginásio Força (Peito; 45 min; esforço 6/10)");
});

// ── Bug #101 (corrida de 30-10): os km 4 e 5 foram a subir ────────────────
import { previousRunLine, recentPaceLine, sameDayRunLine, SPLIT_ANOMALY_RULE } from "./index.ts";

Deno.test("formatSplitsLine (bug #101): a subida de cada parcial, quando a leitura a trouxe", () => {
  const line = formatSplitsLine([
    { distance_km: 1, time_seconds: 312 }, { distance_km: 1, time_seconds: 356, elevation_gain_m: 24 },
    { distance_km: 1, time_seconds: 359, elevation_gain_m: 21.6 }, { distance_km: 1, time_seconds: 317, elevation_gain_m: 0 },
  ])!;
  assert(line.includes("1: 5:12 · 2: 5:56 (+24 m) · 3: 5:59 (+22 m) · 4: 5:17 (+0 m)"), line);
  // Sem subida por parcial, nada muda.
  assert(!formatSplitsLine([{ distance_km: 1, time_seconds: 312 }, { distance_km: 1, time_seconds: 356 }])!.includes(" m)"));
});

Deno.test("SPLIT_ANOMALY_RULE (bug #101): explicar com os dados, ou perguntar — nunca atribuir a causa às cegas", async () => {
  assert(SPLIT_ANOMALY_RULE.includes("a subida desse parcial") && SPLIT_ANOMALY_RULE.includes("pergunta-lhe"));
  assert(SPLIT_ANOMALY_RULE.includes("NUNCA lhe atribuas uma causa"));
  const src = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
  assert(src.includes(String.raw`` + "`- ${SPLIT_ANOMALY_RULE}\\n` +"), "a regra vai no prompt da análise");
  assert(src.includes("elevation_gain_m: { type: \"NUMBER\", nullable: true },"), "e a leitura pede a subida por parcial");
});

// Revisão de 2026-11-01 (bloqueante): uma sessão de intervalos com as paragens
// («Rest» a 0,00 km) não pode dar um recorde de 5 km pelo ritmo só das
// repetições — o recorde entra no comentário da Carol (personalRecordKind).
Deno.test("computeRunRecordContext: uma sessão de intervalos não inventa um recorde de 5 km", () => {
  // O melhor 5 km de antes: 5,0 km em 26:40 (5:20/km).
  const candidates = [{ date: "2026-08-01", distance_km: 5.0, duration_seconds: 1600 }];
  // 4 × 1 km a 4:00 com 1:30 parado entre cada, aquecimento e arrefecimento a 6:00/km.
  const splits = [
    { distance_km: 1.5, time_seconds: 540 },
    { distance_km: 1, time_seconds: 240 }, { distance_km: 0, time_seconds: 90 },
    { distance_km: 1, time_seconds: 240 }, { distance_km: 0, time_seconds: 90 },
    { distance_km: 1, time_seconds: 240 }, { distance_km: 0, time_seconds: 90 },
    { distance_km: 1, time_seconds: 240 }, { distance_km: 1.5, time_seconds: 540 },
  ];
  const run = { id: "n", date: "2026-09-06", kind: "treino", training_type: "intervalos", distance_km: 7, duration_seconds: 2370, details: { splits } };
  const { personalRecordKind } = computeRunRecordContext(run, candidates);
  // Os primeiros 5 km com as paragens: 1650 s, 5:30/km — mais lento do que 5:20.
  assertEquals(personalRecordKind, null);
});

// Revisão do f363cb5d: as três linhas do prompt que ainda faziam o ritmo à mão
// (5'3", sem o zero à esquerda, e 4'60") e os melhores por escalão sem «/km».
Deno.test("analyze-run (revisão do f363cb5d): corridas anteriores, média e outras corridas hoje no formato 5:03/km", () => {
  // 10 km em 50:30 → 5:03/km; 10 km em 49:57 → 299,7 s/km → 5:00, nunca 4:60.
  assertEquals(
    previousRunLine({ date: "2026-09-01", distance_km: 10, duration_seconds: 3030, effort_rpe: 5, details: { avg_heart_rate_bpm: 150 } }),
    "- 2026-09-01: 10.00km a 5:03/km RPE 5/10 FC 150",
  );
  assertEquals(previousRunLine({ date: "2026-09-02", distance_km: 10, duration_seconds: 2997, details: null }), "- 2026-09-02: 10.00km a 5:00/km");
  assertEquals(previousRunLine({ date: "2026-09-03", distance_km: null, duration_seconds: 2997, details: null }), "- 2026-09-03: ?km a —");
  assertEquals(recentPaceLine(303), "Média de pace recente: 5:03/km\n");
  assertEquals(recentPaceLine(299.7), "Média de pace recente: 5:00/km\n");
  assertEquals(recentPaceLine(null), "");
  assertEquals(sameDayRunLine({ name: "Rodagem", distance_km: 5, duration_seconds: 1515, effort_rpe: 4 }), "Rodagem - 5.0km, Pace: 5:03/km, RPE: 4/10");
  assertEquals(sameDayRunLine({ distance_km: 5, duration_seconds: null }), "Corrida - 5.0km, Pace: ?, RPE: ?/10");
  // Nenhuma das três volta ao formato antigo.
  for (const line of [
    previousRunLine({ date: "2026-09-01", distance_km: 10, duration_seconds: 3030, details: null }),
    recentPaceLine(303),
    sameDayRunLine({ distance_km: 5, duration_seconds: 1515 }),
  ]) assert(!/\d'\d/.test(line), line);
});

Deno.test("computeRunRecordContext (revisão do f363cb5d): os melhores por escalão levam «/km», para não se lerem como tempos", () => {
  const candidates = [{ date: "2026-08-01", distance_km: 5, duration_seconds: 1545 }]; // 5:09/km
  const run = { id: "n", date: "2026-09-20", distance_km: 5, duration_seconds: 1600, details: null };
  const { bestPacesLine } = computeRunRecordContext(run, candidates);
  assertEquals(bestPacesLine, "5k 5:09/km (2026-08-01)");
});

// Data, hora e tipo lidos do print (2026-11-30): só o que está escrito; o ano em
// falta infere-se (o mais recente que não fique no futuro).
import { READABLE_TRAINING_TYPES, readRunWhen, readTrainingType } from "./index.ts";

Deno.test("readRunWhen: com o ano no print, a data tal e qual; no futuro ou impossível, null", () => {
  const today = "2026-11-30";
  assertEquals(readRunWhen({ date_day: 27, date_month: 11, date_year: 2026, start_time: "07:05" }, today), { date: "2026-11-27", start_time: "07:05" });
  assertEquals(readRunWhen({ date_day: 27, date_month: 11, date_year: 2025 }, today).date, "2025-11-27");
  assertEquals(readRunWhen({ date_day: 1, date_month: 12, date_year: 2026 }, today).date, null); // amanhã
  assertEquals(readRunWhen({ date_day: 31, date_month: 2, date_year: 2026 }, today).date, null);
  assertEquals(readRunWhen({ date_day: 27, date_month: 11, date_year: 26.5 }, today).date, null);
});

Deno.test("readRunWhen: sem ano, o mais recente que não seja no futuro", () => {
  // 27 nov. lido a 30 nov. 2026 → este ano.
  assertEquals(readRunWhen({ date_day: 27, date_month: 11, date_year: null }, "2026-11-30").date, "2026-11-27");
  // 27 nov. lido a 3 jan. 2027 → o ano passado.
  assertEquals(readRunWhen({ date_day: 27, date_month: 11 }, "2027-01-03").date, "2026-11-27");
  // Hoje conta: não é futuro.
  assertEquals(readRunWhen({ date_day: 30, date_month: 11 }, "2026-11-30").date, "2026-11-30");
  // 29 fev. sem ano: o último ano bissexto que já passou.
  assertEquals(readRunWhen({ date_day: 29, date_month: 2 }, "2026-11-30").date, "2024-02-29");
  // Sem dia ou sem mês, ou partes que não são inteiros: null.
  assertEquals(readRunWhen({ date_day: null, date_month: 11 }, "2026-11-30").date, null);
  assertEquals(readRunWhen({ date_day: 27, date_month: 13 }, "2026-11-30").date, null);
  assertEquals(readRunWhen({ date_day: "27", date_month: 11 }, "2026-11-30").date, null);
  assertEquals(readRunWhen({}, "2026-11-30"), { date: null, start_time: null });
});

Deno.test("readRunWhen: a hora em HH:MM de 24 h, senão null", () => {
  const t = (v: unknown) => readRunWhen({ start_time: v }, "2026-11-30").start_time;
  assertEquals(t("7:05"), "07:05");
  assertEquals(t(" 18:30 "), "18:30");
  assertEquals(t("00:00"), "00:00");
  assertEquals(t("24:00"), null);
  assertEquals(t("7:65"), null);
  assertEquals(t("7:05 PM"), null);
  assertEquals(t("07:05:12"), null);
  assertEquals(t(705), null);
  assertEquals(t(null), null);
});

Deno.test("readTrainingType: só o vocabulário do registo, sem a ativação pré-prova", () => {
  assertEquals(readTrainingType("intervalos"), "intervalos");
  assertEquals(readTrainingType("longo"), "longo");
  assertEquals(readTrainingType("caminhada"), "caminhada");
  assertEquals(readTrainingType("ativacao"), null);
  assertEquals(readTrainingType("Long Run"), null);
  assertEquals(readTrainingType(null), null);
  assertEquals(READABLE_TRAINING_TYPES, ["continuo", "longo", "recuperacao", "tempo", "fartlek", "intervalos", "subidas", "trail", "tecnico", "caminhada"]);
});

Deno.test("analyze-run: a data, a hora e o tipo vão no preview e não entram em details", async () => {
  const src = await Deno.readTextFile(new URL("./index.ts", import.meta.url));
  assertStringIncludes(src, "...readRunWhen(parsed, lisbonTodayISO()),");
  assertStringIncludes(src, "training_type: readTrainingType(parsed.training_type),");
  assertStringIncludes(src, "return jsonResponse({ preview: extraction, questions, usage });");
  const details = src.slice(src.indexOf("function detailsFromExtraction("), src.indexOf("function shoeId("));
  for (const k of ["e.date", "e.start_time", "e.training_type"]) assert(!details.includes(k), k);
  // O prompt manda o ano a null quando o print não o tem, e não deduz o tipo.
  assertStringIncludes(src, "date_year só se o ANO estiver escrito; sem ano, date_year = null (não o adivinhes).");
  assertStringIncludes(src, "Nunca o deduzas ");
  assertStringIncludes(src, "do ritmo, da distância ou da frequência cardíaca; um título genérico");
});
