import { describe, it, expect } from 'vitest';
import { subDays, format } from 'date-fns';
import { mondayOf, addDaysISO } from '@formulas/calendarPeriod.ts';
import { todayISO } from '../lib/utils';
import { detectCoachInsights, calculateVolumeLoad, acwrStatusLabel, acwrMissingWeeks, sessionVolumeKg, calculateACWRHistory } from './biEngine';

// Datas relativas a "agora" — daysAgo negativo devolve uma data futura
// (útil para simular uma prova agendada).
const iso = (daysAgo) => format(subDays(new Date(), daysAgo), 'yyyy-MM-dd');

// As últimas 4 semanas FECHADAS (seg–dom até ao domingo passado): `closedWeekDay(0)`
// é a segunda da semana fechada mais recente, `closedWeekDay(-7)` a da anterior…
// Relativo a hoje, sem datas fixas (o teste vale em qualquer dia da semana).
const lastClosedSunday = () => addDaysISO(mondayOf(todayISO()), -1);
const closedWeekDay = (offsetFromLastMonday) => addDaysISO(addDaysISO(lastClosedSunday(), -6), offsetFromLastMonday);

// Print do utilizador de 23/08: o cartão Ginásio da Visão Geral não tinha
// nem KPI nem mini-gráfico apesar de haver sessões registadas.
// `workout_session_sets` (não `volume_kg`, que nunca é escrito) é o campo
// real de onde a app grava as séries — ver GymRegistration.jsx.
describe('sessionVolumeKg', () => {
  it('soma peso × repetições de todas as séries', () => {
    const session = {
      workout_session_sets: [
        { weight: 80, reps: 10 },
        { weight: 80, reps: 8 },
        { weight: 60, reps: 12 },
      ],
    };
    expect(sessionVolumeKg(session)).toBe(80 * 10 + 80 * 8 + 60 * 12);
  });

  it('sem séries, devolve 0 em vez de rebentar', () => {
    expect(sessionVolumeKg({})).toBe(0);
    expect(sessionVolumeKg({ workout_session_sets: [] })).toBe(0);
  });

  it('usa volume_kg como atalho, se algum dia vier preenchido', () => {
    expect(sessionVolumeKg({ volume_kg: 4200, workout_session_sets: [{ weight: 1, reps: 1 }] })).toBe(4200);
  });
});

// Auditoria de 23/08: calculateVolumeLoad devolvia sempre acwr: 1.0 fixo
// ("Simplificação"), que o GymDashboard mostrava como se fosse real.
describe('calculateVolumeLoad — ACWR do ginásio', () => {
  it('calcula um rácio real a partir do volume-carga, não um valor fixo', () => {
    // G5 (2026-10-04): "dados suficientes" pede treino de força em 3 das 4
    // últimas semanas (a regra da corrida) — duas sessões já não chegam.
    const gymSessions = [
      { date: iso(3), volume_kg: 9000 },  // semana aguda
      { date: iso(10), volume_kg: 3000 }, // base crónica
      { date: iso(17), volume_kg: 3000 },
    ];
    const result = calculateVolumeLoad(gymSessions, 'mes');
    // ratio = 9000 / ((9000+3000+3000)/4) = 9000/3750 = 2.4
    expect(result.acwr).toBeCloseTo(2.4, 1);
    expect(result.acwrStatus).toBe('danger');
    expect(result.historyWeeks).toBe(3);
    expect(result.acwrHasEnoughData).toBe(true);
  });

  it('G5: uma sessão antiga mais uma recente não bastam para o ACWR (antes dava "Perigo")', () => {
    const gymSessions = [
      { date: iso(15), volume_kg: 3000 },
      { date: iso(3), volume_kg: 9000 },
    ];
    const result = calculateVolumeLoad(gymSessions, 'mes');
    expect(result.historyWeeks).toBe(2);
    expect(result.acwrHasEnoughData).toBe(false);
  });

  it('sem sessões fora da última semana, sinaliza dados insuficientes em vez de "seguro"', () => {
    const gymSessions = [{ date: iso(2), volume_kg: 5000 }];
    const result = calculateVolumeLoad(gymSessions, 'mes');
    expect(result.acwrHasEnoughData).toBe(false);
  });

  it('sem nenhuma sessão, não rebenta e devolve rácio zero', () => {
    const result = calculateVolumeLoad([], 'mes');
    expect(result.acwr).toBe(0);
    expect(result.acwrHasEnoughData).toBe(false);
  });
});

// Auditoria de 23/08: o RunDashboard traduzia o status do ACWR com um
// ternário que só cobria 'safe'/'caution' — 'undertrained' (carga baixa,
// estado seguro) e 'unknown'/sem dados caíam no "senão" e mostravam
// "Perigo", incluindo a um atleta com zero corridas registadas.
describe('acwrStatusLabel', () => {
  it('carga baixa não é "Perigo"', () => {
    expect(acwrStatusLabel('undertrained', true)).toEqual({ label: 'Carga baixa', tone: 'neutral' });
  });

  it('sem dados suficientes não é "Perigo"', () => {
    expect(acwrStatusLabel('undertrained', false)).toEqual({ label: 'Sem dados', tone: 'neutral' });
    expect(acwrStatusLabel('unknown', true)).toEqual({ label: 'Sem dados', tone: 'neutral' });
  });

  it('mantém os rótulos corretos para os estados normais', () => {
    expect(acwrStatusLabel('safe', true)).toEqual({ label: 'Ideal', tone: 'safe' });
    expect(acwrStatusLabel('caution', true)).toEqual({ label: 'Atenção', tone: 'caution' });
    expect(acwrStatusLabel('danger', true)).toEqual({ label: 'Perigo', tone: 'danger' });
  });
});

// detectCoachInsights() é o motor por trás da "memória proativa" da Carol:
// corre em useMemo no Dashboard (ver Dashboard.jsx) sobre o estado global
// (runs/gymSessions/meals/bodyAssessments/raceEvents), por isso qualquer
// registo novo faz o React recalcular estes insights automaticamente — sem
// pedido explícito nem refresh manual. O resultado alimenta o botão
// flutuante + persiana (CoachInsightButton/CoachInsightModal). Estes testes
// cobrem os limiares da doutrina, não a UI.
describe('detectCoachInsights', () => {
  it('devolve lista vazia sem dados', () => {
    expect(detectCoachInsights({}, {})).toEqual([]);
  });

  it('não rebenta com dados malformados — devolve lista vazia em vez de atirar erro', () => {
    expect(detectCoachInsights({ runs: null, bodyAssessments: 'x' }, null)).toEqual([]);
  });

  describe('ACWR — carga de treino', () => {
    // A partir da Fase C o ACWR usa km (distância), não sRPE (duração×RPE) —
    // ver specs/formulas-checklist.md Fase C / formulas-centralizacao.md §5.1.
    it('alerta crítico quando a carga aguda triplica a crónica', () => {
      // Base crónica espalhada por 3 semanas: desde 2026-09-24 o rácio só
      // existe com corridas em 3 das 4 semanas (runAcwr.ts).
      const runs = [
        { date: iso(3), distance_km: 30 },  // semana aguda (últimos 7 dias)
        { date: iso(10), distance_km: 4 },  // base crónica (8-28 dias)
        { date: iso(17), distance_km: 3 },
        { date: iso(24), distance_km: 3 },
      ];
      // acuteKm=30; chronicWeeklyKm=(30+10)/4=10; ratio=30/10=3.0 → danger
      const insights = detectCoachInsights({ runs }, { experience_level: 'medio' });
      const acwr = insights.find((i) => i.id === 'acwr_danger');
      expect(acwr).toBeTruthy();
      expect(acwr.severity).toBe('critical');
      expect(acwr.module).toBe('corrida');
      expect(acwr.value).toBeCloseTo(3.0, 1);
      // Revisão de 2026-09-26: vírgula decimal e sem "Considera" (CAROL.md).
      // 2026-10-04: "3,00 vezes acima" lia-se como 4× — é 3,0× o habitual (+200%).
      expect(acwr.message).toBe('A carga desta semana está em 3,0× o habitual (+200%). Esta semana, o próximo treino forte passa a fácil.');
      expect(acwr.message).not.toMatch(/considera|vezes acima|\d\.\d/i);
    });

    // Revisão da Fase 0 (2026-09-26): sem nível declarado, a distribuição
    // usa 'medio' — a mesma omissão da Carol (coach-chat chama
    // computeTrainingDistribution(runs, experienceLevel || "medio")).
    it('sem nível declarado, a distribuição 80/20 usa o alvo de "medio" (o mesmo da Carol)', () => {
      // 2026-10-04: o insight olha só para as últimas 4 semanas fechadas — as corridas
      // vão para a semana fechada mais recente (não para "ontem", que à segunda-feira
      // ou ao domingo cai na semana em curso).
      // Bug #59: corridas em pelo menos 3 das 4 semanas — uma por semana.
      const runs = Array.from({ length: 4 }, (_, i) => ({
        date: closedWeekDay(-7 * i), distance_km: 8, duration_seconds: 40 * 60,
        details: { hr_zones: [{ zone: 4, minutes: 40 }] }, // toda a alta intensidade
      }));
      const insights = detectCoachInsights({ runs }, {});
      const intensity = insights.find((i) => i.id === 'intensity_imbalance');
      // 'medio' → targetLowPct 80 → "no máximo 20%"; 'iniciante' diria 5%.
      expect(intensity?.message).toContain('no máximo 20%');
    });

    describe('80/20 sobre as últimas 4 semanas fechadas', () => {
      const forte = (date) => ({
        date, distance_km: 8, duration_seconds: 40 * 60,
        details: { hr_zones: [{ zone: 4, minutes: 40 }] },
      });
      const facil = (date) => ({
        date, distance_km: 8, duration_seconds: 40 * 60,
        details: { hr_zones: [{ zone: 2, minutes: 40 }] },
      });

      it('diz o intervalo na frase', () => {
        const runs = Array.from({ length: 3 }, (_, i) => forte(closedWeekDay(-7 * i)));
        const msg = detectCoachInsights({ runs }, {}).find((i) => i.id === 'intensity_imbalance').message;
        expect(msg).toMatch(/^Nas últimas 4 semanas fechadas \(\d{1,2} [a-z]{3} – \d{1,2} [a-z]{3}\), 100% do tempo foi em intensidade média\/alta\./);
        expect(msg).not.toMatch(/Estás com/);
      });

      it('a semana em curso não conta: corridas fortes só de hoje para trás até segunda não alertam', () => {
        const segunda = mondayOf(todayISO());
        const runs = [forte(segunda), forte(segunda), forte(segunda)];
        expect(detectCoachInsights({ runs }, {}).find((i) => i.id === 'intensity_imbalance')).toBeUndefined();
      });

      it('um histórico antigo forte não pesa (corridas de há mais de 4 semanas fechadas)', () => {
        const velhas = Array.from({ length: 5 }, (_, i) => forte(closedWeekDay(-28 - i - 1)));
        expect(detectCoachInsights({ runs: velhas }, {}).find((i) => i.id === 'intensity_imbalance')).toBeUndefined();
      });

      it('o que está dentro das 4 semanas manda: fortes antigas + fáceis recentes não alertam', () => {
        const runs = [
          ...Array.from({ length: 5 }, (_, i) => forte(closedWeekDay(-60 - i))),
          ...Array.from({ length: 5 }, (_, i) => facil(closedWeekDay(i))),
        ];
        expect(detectCoachInsights({ runs }, {}).find((i) => i.id === 'intensity_imbalance')).toBeUndefined();
      });

      it('a 1.ª semana da janela (há 4 semanas fechadas) ainda conta', () => {
        const runs = [forte(closedWeekDay(-21)), forte(closedWeekDay(-14)), forte(closedWeekDay(-7))];
        expect(detectCoachInsights({ runs }, {}).find((i) => i.id === 'intensity_imbalance')).toBeTruthy();
      });

      it('bug #59: duas semanas parado — corridas fortes só nas 2 semanas mais antigas não alertam', () => {
        const runs = [forte(closedWeekDay(-21)), forte(closedWeekDay(-19)), forte(closedWeekDay(-14))];
        expect(detectCoachInsights({ runs }, {}).find((i) => i.id === 'intensity_imbalance')).toBeUndefined();
      });

      it('bug #59: muitas corridas fortes numa só semana também não chegam', () => {
        const runs = Array.from({ length: 5 }, (_, i) => forte(closedWeekDay(i)));
        expect(detectCoachInsights({ runs }, {}).find((i) => i.id === 'intensity_imbalance')).toBeUndefined();
      });
    });

    it('alerta de cautela quando o rácio fica dentro da banda 1,31-1,50', () => {
      const runs = [
        { date: iso(3), distance_km: 42 },  // semana aguda
        { date: iso(10), distance_km: 26 }, // base crónica, 3 semanas
        { date: iso(17), distance_km: 26 },
        { date: iso(24), distance_km: 26 },
      ];
      // acuteKm=42; chronicWeeklyKm=(42+78)/4=30; ratio=42/30=1.4 → caution
      const insights = detectCoachInsights({ runs }, {});
      const acwr = insights.find((i) => i.id === 'acwr_caution');
      expect(acwr).toBeTruthy();
      expect(acwr.severity).toBe('warning');
    });

    it('não alerta com corridas em só 2 das 4 semanas (pedido 2026-09-24)', () => {
      // O caso que motivou a regra: 10 km, uma semana vazia, e 12 km agora.
      const runs = [
        { date: iso(11), distance_km: 10 },
        { date: iso(3), distance_km: 7 },
        { date: iso(0), distance_km: 5 },
      ];
      const insights = detectCoachInsights({ runs }, {});
      expect(insights.find((i) => i.id === 'acwr_danger' || i.id === 'acwr_caution')).toBeUndefined();
    });

    it('não alerta sem histórico suficiente (todas as corridas na última semana)', () => {
      const runs = [
        { date: iso(1), distance_km: 20 },
        { date: iso(3), distance_km: 20 },
      ];
      const insights = detectCoachInsights({ runs }, {});
      expect(insights.find((i) => i.id === 'acwr_danger' || i.id === 'acwr_caution')).toBeUndefined();
    });
  });

  describe('Composição corporal', () => {
    it('alerta crítico quando a gordura corporal está abaixo do limiar masculino', () => {
      const bodyAssessments = [{ date: iso(0), weight_kg: 70, body_fat_pct: 5 }];
      const insights = detectCoachInsights({ bodyAssessments }, { gender: 'M' });
      const bf = insights.find((i) => i.id === 'bf_low');
      expect(bf).toBeTruthy();
      expect(bf.severity).toBe('critical');
    });

    it('usa o limiar feminino quando o perfil é F', () => {
      // 15% está acima do limiar masculino (8%) mas abaixo do feminino (16%)
      const bodyAssessments = [{ date: iso(0), weight_kg: 60, body_fat_pct: 15 }];
      expect(detectCoachInsights({ bodyAssessments }, { gender: 'M' }).find((i) => i.id === 'bf_low')).toBeUndefined();
      expect(detectCoachInsights({ bodyAssessments }, { gender: 'F' }).find((i) => i.id === 'bf_low')).toBeTruthy();
    });

    // Revisão da Fase 0 (2026-09-26): sem género declarado, o piso é o
    // masculino — o mesmo do coach-chat e do coach-daily-summary. Um alerta
    // crítico que só o BI dá, e a Carol não, é pior do que nenhum.
    it('sem género declarado, usa o limiar masculino (paridade com o servidor)', () => {
      const bodyAssessments = [{ date: iso(0), weight_kg: 60, body_fat_pct: 12 }];
      expect(detectCoachInsights({ bodyAssessments }, {}).find((i) => i.id === 'bf_low')).toBeUndefined();
      expect(detectCoachInsights({ bodyAssessments }, { gender: null }).find((i) => i.id === 'bf_low')).toBeUndefined();
      const low = [{ date: iso(0), weight_kg: 60, body_fat_pct: 7 }];
      expect(detectCoachInsights({ bodyAssessments: low }, {}).find((i) => i.id === 'bf_low')).toBeTruthy();
    });

    it('alerta crítico quando a gordura visceral está em risco elevado (≥15)', () => {
      const bodyAssessments = [{ date: iso(0), weight_kg: 70, body_fat_pct: 20, visceral_fat: 15 }];
      const insights = detectCoachInsights({ bodyAssessments }, { gender: 'M' });
      const visceral = insights.find((i) => i.id === 'visceral_high');
      expect(visceral).toBeTruthy();
      expect(visceral.severity).toBe('critical');
    });

    describe('alertas de gordura: a última avaliação QUE TEM a métrica, ≤30 dias, com a data', () => {
      it('uma pesagem mais recente sem gordura não apaga o alerta da avaliação anterior', () => {
        const bodyAssessments = [
          { date: iso(10), weight_kg: 70, body_fat_pct: 5 },
          { date: iso(0), weight_kg: 69.5 }, // só balança
        ];
        const bf = detectCoachInsights({ bodyAssessments }, { gender: 'M' }).find((i) => i.id === 'bf_low');
        expect(bf).toBeTruthy();
        // diz a data da avaliação (a de há 10 dias), não a da pesagem de hoje
        const dia = Number(iso(10).slice(8, 10));
        expect(bf.message).toMatch(new RegExp(`^Na avaliação de ${dia} [a-z]{3}, a tua gordura corporal estava em 5%`));
      });

      it('a avaliação mais recente com gordura é a que vale (a antiga em baixo não dispara)', () => {
        const bodyAssessments = [
          { date: iso(20), weight_kg: 70, body_fat_pct: 5 },
          { date: iso(5), weight_kg: 70, body_fat_pct: 14 },
        ];
        expect(detectCoachInsights({ bodyAssessments }, { gender: 'M' }).find((i) => i.id === 'bf_low')).toBeUndefined();
      });

      it('uma avaliação com gordura de há mais de 30 dias é ignorada', () => {
        const bodyAssessments = [
          { date: iso(40), weight_kg: 70, body_fat_pct: 5, visceral_fat: 16 },
          { date: iso(0), weight_kg: 70 },
        ];
        const ids = detectCoachInsights({ bodyAssessments }, { gender: 'M' }).map((i) => i.id);
        expect(ids).not.toContain('bf_low');
        expect(ids).not.toContain('visceral_high');
      });

      it('a visceral vem da sua última avaliação, mesmo que a gordura seja de outra', () => {
        const bodyAssessments = [
          { date: iso(12), weight_kg: 70, visceral_fat: 16 },
          { date: iso(3), weight_kg: 70, body_fat_pct: 20 }, // sem visceral
        ];
        const v = detectCoachInsights({ bodyAssessments }, { gender: 'M' }).find((i) => i.id === 'visceral_high');
        expect(v).toBeTruthy();
        expect(v.message).toContain(`Na avaliação de ${Number(iso(12).slice(8, 10))} `);
      });

      it('a gordura a zero (campo vazio gravado como 0) não é uma medição', () => {
        const bodyAssessments = [{ date: iso(2), weight_kg: 70, body_fat_pct: 0 }];
        expect(detectCoachInsights({ bodyAssessments }, { gender: 'M' }).find((i) => i.id === 'bf_low')).toBeUndefined();
      });
    });

    describe('perda de peso rápida: recência de 30 dias', () => {
      const tres = (fim) => [
        { date: iso(fim + 12), weight_kg: 80 },
        { date: iso(fim + 6), weight_kg: 77 },
        { date: iso(fim), weight_kg: 74 },
      ];
      it('com a última pesagem de há 20 dias ainda alerta, e diz até que pesagem vai a janela', () => {
        const loss = detectCoachInsights({ bodyAssessments: tres(20) }, { experience_level: 'medio' })
          .find((i) => i.id === 'weight_loss_fast');
        expect(loss).toBeTruthy();
        expect(loss.message).toContain(`até à pesagem de ${Number(iso(20).slice(8, 10))} `);
      });
      it('com a última pesagem de há 35 dias já não alerta', () => {
        expect(detectCoachInsights({ bodyAssessments: tres(35) }, { experience_level: 'medio' })
          .find((i) => i.id === 'weight_loss_fast')).toBeUndefined();
      });
    });

    it('alerta de aviso (não crítico) quando a gordura visceral está na faixa de alerta (10-14)', () => {
      // Antes da Fase C isto não disparava nada (o código só verificava >= 14).
      const bodyAssessments = [{ date: iso(0), weight_kg: 70, body_fat_pct: 20, visceral_fat: 12 }];
      const insights = detectCoachInsights({ bodyAssessments }, { gender: 'M' });
      const visceral = insights.find((i) => i.id === 'visceral_alert');
      expect(visceral).toBeTruthy();
      expect(visceral.severity).toBe('warning');
    });

    it('alerta quando a perda de peso semanal excede o máximo seguro do nível', () => {
      // 80kg → 74kg em 12 dias (3 pesagens, ≥10 dias — o mínimo do contrato de
      // weightTrend desde 2026-10-04): −3,5 kg/semana, bem acima do teto de
      // 0,5%/semana (nível médio).
      const bodyAssessments = [
        { date: iso(12), weight_kg: 80 },
        { date: iso(6), weight_kg: 77 },
        { date: iso(0), weight_kg: 74 },
      ];
      const insights = detectCoachInsights({ bodyAssessments }, { experience_level: 'medio' });
      const loss = insights.find((i) => i.id === 'weight_loss_fast');
      expect(loss).toBeTruthy();
      expect(loss.severity).toBe('warning');
    });

    it('não alerta perda de peso com um único registo (sem tendência calculável)', () => {
      const bodyAssessments = [{ date: iso(0), weight_kg: 70 }];
      const insights = detectCoachInsights({ bodyAssessments }, {});
      expect(insights.find((i) => i.id === 'weight_loss_fast')).toBeUndefined();
    });
  });

  describe('Disponibilidade energética (RED-S)', () => {
    it('alerta crítico com défice calórico sustentado ≥5 dias', () => {
      // 1000 kcal/dia de ingestão, sem exercício, massa magra 50kg → EA=20 (<30 crítico)
      const meals = Array.from({ length: 5 }, (_, i) => ({
        date: iso(i + 1),
        meal_items: [{ quantity_grams: 500, calories_per_100g: 200 }],
      }));
      const bodyAssessments = [{ date: iso(1), weight_kg: 65, lean_body_mass_kg: 50 }];
      const insights = detectCoachInsights({ meals, bodyAssessments, runs: [], gymSessions: [] }, {});
      const reds = insights.find((i) => i.id === 'reds_risk');
      expect(reds).toBeTruthy();
      expect(reds.severity).toBe('critical');
    });

    it('não alerta com ingestão calórica suficiente', () => {
      const meals = Array.from({ length: 5 }, (_, i) => ({
        date: iso(i + 1),
        meal_items: [{ quantity_grams: 1200, calories_per_100g: 200 }], // 2400 kcal/dia
      }));
      const bodyAssessments = [{ date: iso(1), weight_kg: 65, lean_body_mass_kg: 50 }];
      const insights = detectCoachInsights({ meals, bodyAssessments, runs: [], gymSessions: [] }, {});
      expect(insights.find((i) => i.id === 'reds_risk')).toBeUndefined();
    });

    // 2026-10-04: a média sai com vírgula decimal, como no pilar da Nutrição.
    it('escreve a EA média com vírgula decimal nos dois avisos', () => {
      const body = [{ date: iso(1), weight_kg: 65, lean_body_mass_kg: 50 }];
      const meal = (d, g) => ({ date: iso(d), meal_items: [{ quantity_grams: g, calories_per_100g: 200 }] });
      // 990 kcal / 50 kg = 19,8 em 5 dias → RED-S
      const reds = detectCoachInsights({ meals: [1, 2, 3, 4, 5].map((d) => meal(d, 495)), bodyAssessments: body, runs: [], gymSessions: [] }, {})
        .find((i) => i.id === 'reds_risk');
      // Frase aprovada pelo Rui (2026-12-22): à unidade.
      expect(reds.title).toBe('Estás a comer pouco para o que treinas');
      expect(reds.message).toBe('Esta semana ficaram-te em média 20 kcal por quilo de massa magra, e o mínimo é 30. A manter-se, pode afetar as hormonas e os ossos. Come mais, sobretudo nos dias de treino.');
      // 2 dias a 19,8 e 3 a 49,8 → média 37,8 (subótima)
      const meals = [meal(1, 495), meal(2, 495), meal(3, 1245), meal(4, 1245), meal(5, 1245)];
      const sub = detectCoachInsights({ meals, bodyAssessments: body, runs: [], gymSessions: [] }, {})
        .find((i) => i.id === 'ea_subclinical');
      // Frase aprovada pelo Rui (2026-12-23), à unidade.
      expect(sub.title).toBe('Comeste um pouco menos do que precisas');
      expect(sub.message).toBe('Esta semana ficaram-te em média 38 kcal por quilo de massa magra. Está acima do mínimo, que é 30, mas abaixo das 45 que o treino pede. Junta um pouco mais nos dias de treino.');
    });

    it('subótima: com uma casa quando a unidade dá o mínimo; exatamente no mínimo, a frase dos dias', () => {
      const body = [{ date: iso(1), weight_kg: 65, lean_body_mass_kg: 50 }];
      const meal = (d, g) => ({ date: iso(d), meal_items: [{ quantity_grams: g, calories_per_100g: 200 }] });
      const sub = (g) => detectCoachInsights({ meals: [meal(1, 495), meal(2, 495), meal(3, g), meal(4, g), meal(5, g)], bodyAssessments: body, runs: [], gymSessions: [] }, {})
        .find((i) => i.id === 'ea_subclinical');
      expect(sub(928.5).message).toContain('em média 30,2 kcal por quilo de massa magra. Está acima do mínimo');
      const noMinimo = sub(920);
      expect(noMinimo.message).toBe('Em 2 dias desta semana comeste menos de 30 kcal por quilo de massa magra, que é o mínimo. A repetir-se, pode afetar as hormonas e os ossos. Come mais nesses dias, sobretudo se treinas.');
    });

    // 20.ª crítica, P1 3: 2 a 4 dias abaixo e a média também abaixo de 30 diziam «entre 30 e 45. Aceitável».
    it('2 a 4 dias abaixo do mínimo com a média abaixo de 30: aviso com a frase da média', () => {
      const body = [{ date: iso(1), weight_kg: 65, lean_body_mass_kg: 50 }];
      const meal = (d, g) => ({ date: iso(d), meal_items: [{ quantity_grams: g, calories_per_100g: 200 }] });
      // 3 dias a 19,8 e 1 a 36: média 23,85
      const meals = [meal(1, 495), meal(2, 495), meal(3, 495), meal(4, 900)];
      const insights = detectCoachInsights({ meals, bodyAssessments: body, runs: [], gymSessions: [] }, {});
      expect(insights.find((i) => i.id === 'ea_subclinical')).toBeUndefined();
      expect(insights.find((i) => i.id === 'reds_risk')).toBeUndefined();
      const baixo = insights.find((i) => i.id === 'ea_low');
      expect(baixo.severity).toBe('warning');
      expect(baixo.title).toBe('Estás a comer pouco para o que treinas');
      expect(baixo.message).toBe('Esta semana ficaram-te em média 24 kcal por quilo de massa magra, e o mínimo é 30. A manter-se, pode afetar as hormonas e os ossos. Come mais, sobretudo nos dias de treino.');
    });
    it('2 a 4 dias abaixo do mínimo com a média a 0: aviso com a frase dos dias', () => {
      const body = [{ date: iso(1), weight_kg: 65, lean_body_mass_kg: 50 }];
      const meals = [1, 2].map((d) => ({ date: iso(d), meal_items: [{ quantity_grams: 0, calories_per_100g: 200 }] }));
      const baixo = detectCoachInsights({ meals, bodyAssessments: body, runs: [], gymSessions: [] }, {}).find((i) => i.id === 'ea_low');
      expect(baixo.severity).toBe('warning');
      expect(baixo.message).toBe('Em 2 dias desta semana comeste menos de 30 kcal por quilo de massa magra, que é o mínimo. A repetir-se, pode afetar as hormonas e os ossos. Come mais nesses dias, sobretudo se treinas.');
    });

    // Revisão 2 da 19.ª, médio 2: 5 dias abaixo do mínimo e 2 muito acima, média acima de 30. A frase da
    // média contradizia-se; sai a dos dias (aprovada pelo Rui, 2026-12-22), e o alerta não se cala.
    it('vários dias abaixo do mínimo com a média acima: a frase dos dias', () => {
      const body = [{ date: iso(1), weight_kg: 65, lean_body_mass_kg: 50 }];
      const meal = (d, g) => ({ date: iso(d), meal_items: [{ quantity_grams: g, calories_per_100g: 200 }] });
      // 5 dias a 28 (700 g) e 2 a 52 (1300 g): média 35
      const meals = [1, 2, 3, 4, 5].map((d) => meal(d, 700)).concat([meal(6, 1300), meal(7, 1300)]);
      const reds = detectCoachInsights({ meals, bodyAssessments: body, runs: [], gymSessions: [] }, {})
        .find((i) => i.id === 'reds_risk');
      expect(reds.severity).toBe('critical');
      expect(reds.title).toBe('Estás a comer pouco para o que treinas');
      expect(reds.message).toBe('Em 5 dias desta semana comeste menos de 30 kcal por quilo de massa magra, que é o mínimo. A repetir-se, pode afetar as hormonas e os ossos. Come mais nesses dias, sobretudo se treinas.');
    });

    // A unidade que dá o próprio mínimo («30, e o mínimo é 30») diz-se com uma casa.
    it('com a média a arredondar para o mínimo, uma casa decimal', () => {
      const body = [{ date: iso(1), weight_kg: 65, lean_body_mass_kg: 50 }];
      const meal = (d, g) => ({ date: iso(d), meal_items: [{ quantity_grams: g, calories_per_100g: 200 }] });
      // 1490 kcal / 50 kg = 29,8
      const reds = detectCoachInsights({ meals: [1, 2, 3, 4, 5].map((d) => meal(d, 745)), bodyAssessments: body, runs: [], gymSessions: [] }, {})
        .find((i) => i.id === 'reds_risk');
      expect(reds.message).toContain('em média 29,8 kcal por quilo de massa magra, e o mínimo é 30.');
    });
  });

  describe('Volume para prova', () => {
    it('alerta quando o volume semanal médio é insuficiente para a próxima prova', () => {
      const runs = [1, 8, 15, 22].map((daysAgo) => ({
        date: iso(daysAgo),
        distance_km: 10,
        duration_seconds: 3600,
      }));
      const raceEvents = [{
        status: 'agendada',
        date: iso(-30), // daqui a 30 dias
        distance_km: 42,
        name: 'Maratona Teste',
      }];
      const insights = detectCoachInsights({ runs, raceEvents }, {});
      const vol = insights.find((i) => i.id.startsWith('race_volume_'));
      expect(vol).toBeTruthy();
      // 21.ª crítica, n.º 7: com o id da prova, um «Percebi» numa prova não cala o aviso da seguinte.
      expect(detectCoachInsights({ runs, raceEvents: [{ ...raceEvents[0], id: 'r9' }] }, {}).map((i) => i.id)).toContain('race_volume_r9');
      expect(vol.severity).toBe('warning');
      expect(vol.title).toContain('Maratona Teste');
      expect(vol.value).toBeCloseTo(10, 0);
      // Números com espaço (inseparável) antes da unidade.
      expect(vol.message).toContain('(10\u00a0km)');
      expect(vol.message).toContain('distância de 42\u00a0km');
    });

    // 20.ª crítica, P1 4: dentro do polimento, «Recomendo-te aumentar a carga» (ou reduzir a distância) já não vem.
    it('dentro do polimento, nem aumentar a carga nem mudar a distância', () => {
      const runs = [1, 8, 15, 22].map((daysAgo) => ({ date: iso(daysAgo), distance_km: 10, duration_seconds: 3600 }));
      for (const diasAte of [1, 5, 10]) {
        const insights = detectCoachInsights({ runs, raceEvents: [{ status: 'agendada', date: iso(-diasAte), distance_km: 42, name: 'Maratona Teste' }] }, {});
        expect(insights.some((i) => /aumentar a carga|reduzir a distância/.test(i.message))).toBe(false);
      }
      const ultra = detectCoachInsights({ runs, raceEvents: [{ status: 'agendada', date: iso(-2), distance_km: 100, race_type: 'trail', name: 'Ultra Teste' }] }, { experience_level: 'iniciante' });
      expect(ultra.find((i) => i.id.startsWith('race_tactic_ultra_'))).toBeUndefined();
      // O caminho contrário: longe da prova, os dois avisos continuam.
      const longe = detectCoachInsights({ runs, raceEvents: [{ status: 'agendada', date: iso(-90), distance_km: 100, race_type: 'trail', name: 'Ultra Teste' }] }, { experience_level: 'iniciante' });
      expect(longe.find((i) => i.id.startsWith('race_tactic_ultra_'))).toBeTruthy();
    });

    it('"Dia da prova" só no próprio dia: na véspera é "Reta Final" com 1 dia (bug 2026-09-12)', () => {
      const hoje = detectCoachInsights({ runs: [], raceEvents: [{ id: 'ev-1', status: 'agendada', date: iso(0), distance_km: 10, name: 'Corrida do Tejo' }] }, {});
      expect(hoje.find((i) => i.id === 'race_day_ev-1')).toBeTruthy();
      expect(hoje.find((i) => i.id === 'race_day_ev-1').value).toBe('hoje');
      const vespera = detectCoachInsights({ runs: [], raceEvents: [{ id: 'ev-1', status: 'agendada', date: iso(-1), distance_km: 10, name: 'Corrida do Tejo' }] }, {});
      expect(vespera.find((i) => i.id === 'race_day_ev-1')).toBeUndefined();
      expect(vespera.find((i) => i.id === 'race_final_week_ev-1').message).toMatch(/^Falta 1 dia para Corrida do Tejo \(10 km\)\./);
    });

    it('alerta sobre a reta final quando faltam poucos dias para a prova', () => {
      const raceEvents = [{
        id: 'ev-1',
        status: 'agendada',
        date: iso(-5), // daqui a 5 dias
        distance_km: 21,
        name: 'Meia Maratona',
      }];
      const insights = detectCoachInsights({ runs: [], raceEvents }, {});
      const finalWeek = insights.find((i) => i.id === 'race_final_week_ev-1');
      expect(finalWeek).toBeTruthy();
      expect(finalWeek.severity).toBe('warning');
      expect(finalWeek.title).toContain('Reta final');
      expect(finalWeek.message).toContain('Meia Maratona');
    });

    it('alerta sobre a fase de polimento (tapering)', () => {
      // Fase C: o limiar vem de @formulas/taper.ts — iniciante numa meia
      // maratona (A-race, omissão) tem taper de 10 dias (doutrina: 7-10
      // dias, limite superior). 9 dias antes cai dentro dessa janela.
      const raceEvents = [{
        id: 'ev-2',
        status: 'agendada',
        date: iso(-9), // daqui a 9 dias para meia maratona
        distance_km: 21,
        name: 'Meia Maratona',
      }];
      const insights = detectCoachInsights({ runs: [], raceEvents }, {});
      const taper = insights.find((i) => i.id === 'race_tapering_ev-2');
      expect(taper).toBeTruthy();
      expect(taper.title).toContain('polimento');
    });

    /* Revisão de 2026-09-26: o texto de cada marco diz só o que se sabe —
       sem distância inventada, sem plano de ritmo que não existe, sem
       "carga máxima" sem corridas, sem objetivo de tempo que não há. */
    describe('texto dos marcos da prova', () => {
      const race = (over = {}) => ({ id: 'ev-9', status: 'agendada', name: 'Corrida do Tejo', ...over });
      const find = (insights, id) => insights.find((i) => i.id === id || i.id.startsWith(`${id}_`));

      it('dia da prova sem objetivo nem previsão: sem plano km a km e sem distância inventada', () => {
        const insights = detectCoachInsights({ runs: [], raceEvents: [race({ date: iso(0) })] }, {});
        const msg = find(insights, 'race_day_ev-9').message;
        expect(msg).toBe('Hoje é dia de prova: Corrida do Tejo. Parte com calma: a primeira metade é para guardar.');
        expect(msg).not.toMatch(/10 km|ritmo e nutrição/);
      });

      it('dia da prova com objetivo de tempo: aponta para o plano km a km do hub', () => {
        const insights = detectCoachInsights({ runs: [], raceEvents: [race({ date: iso(0), distance_km: 10, target_time: '50:00' })] }, {});
        expect(find(insights, 'race_day_ev-9').message).toBe('Hoje é dia de prova: Corrida do Tejo. Parte com calma: a primeira metade é para guardar. O plano km a km está no hub da prova.');
      });

      it('reta final sem distância registada não inventa "(10 km)"', () => {
        const insights = detectCoachInsights({ runs: [], raceEvents: [race({ date: iso(-3) })] }, {});
        const msg = find(insights, 'race_final_week_ev-9').message;
        expect(msg).toMatch(/^Faltam 3 dias para Corrida do Tejo\./);
        expect(msg).not.toMatch(/km\)|apenas|Foco em/);
      });

      it('reta final de uma prova A: é polimento', () => {
        const insights = detectCoachInsights({ runs: [], raceEvents: [race({ date: iso(-5), distance_km: 21.1 })] }, {});
        const found = find(insights, 'race_final_week_ev-9');
        expect(found.message).toBe('Faltam 5 dias para Corrida do Tejo (21,1 km). Esta semana é polimento: menos quilómetros e nada de novo.');
        expect(found.severity).toBe('warning');
      });

      it('reta final de uma prova C: sem polimento nem o destaque de uma A', () => {
        const insights = detectCoachInsights({ runs: [], raceEvents: [race({ date: iso(-2), distance_km: 10, race_priority: 'c' })] }, {});
        const found = find(insights, 'race_final_week_ev-9');
        expect(found.message).toBe('Faltam 2 dias para Corrida do Tejo (10 km).');
        expect(found.severity).toBe('info');
      });

      it('reta final de uma prova B: o polimento só nos últimos 4 dias', () => {
        const seis = detectCoachInsights({ runs: [], raceEvents: [race({ date: iso(-6), distance_km: 10, race_priority: 'b' })] }, {});
        expect(find(seis, 'race_final_week_ev-9').message).not.toContain('polimento');
        const tres = detectCoachInsights({ runs: [], raceEvents: [race({ date: iso(-3), distance_km: 10, race_priority: 'b' })] }, {});
        expect(find(tres, 'race_final_week_ev-9').message).toContain('Esta semana é polimento');
      });

      it('polimento a 8 dias diz os dias, não "2 semanas", e sem corridas não fala de volume a descer', () => {
        const insights = detectCoachInsights({ runs: [], raceEvents: [race({ date: iso(-8), distance_km: 42.2 })] }, {});
        const msg = find(insights, 'race_tapering_ev-9').message;
        expect(msg).toBe('Faltam 8 dias para Corrida do Tejo: começou o polimento.');
        expect(msg).not.toMatch(/semanas|carga máxima/);
      });

      it('polimento com corridas nas últimas 3 semanas: o volume desce a partir daqui', () => {
        const runs = [{ date: iso(4), distance_km: 12, duration_seconds: 4200 }];
        const insights = detectCoachInsights({ runs, raceEvents: [race({ date: iso(-9), distance_km: 21.1 })] }, {});
        expect(find(insights, 'race_tapering_ev-9').message).toBe('Faltam 9 dias para Corrida do Tejo: começou o polimento. O volume desce a partir daqui.');
      });

      it('início do ciclo só à volta do início real (racePlanEngine), não pela distância', () => {
        // Avançado, maratona: 12 semanas (84 dias). A 100 dias o ciclo ainda
        // não começou — o hub diz "Faltam 16 dias para começarmos o ciclo".
        const avancado = { experience_level: 'avancado' };
        const cedo = detectCoachInsights({ runs: [], raceEvents: [race({ date: iso(-100), distance_km: 42.2 })] }, avancado);
        expect(find(cedo, 'race_cycle_start_ev-9')).toBeUndefined();
        const agora = detectCoachInsights({ runs: [], raceEvents: [race({ date: iso(-81), distance_km: 42.2 })] }, avancado);
        expect(find(agora, 'race_cycle_start_ev-9').message).toBe('O ciclo para Corrida do Tejo começa esta semana: 12 semanas, a começar pela base.');
        const passou = detectCoachInsights({ runs: [], raceEvents: [race({ date: iso(-77), distance_km: 42.2 })] }, avancado);
        expect(find(passou, 'race_cycle_start_ev-9')).toBeUndefined();
      });

      it('ciclo comprimido (prova registada tarde) não anuncia o início da base', () => {
        const insights = detectCoachInsights(
          { runs: [], raceEvents: [race({ date: iso(-81), distance_km: 42.2, created_at: `${iso(0)}T09:00:00Z` })] },
          { experience_level: 'avancado' },
        );
        expect(find(insights, 'race_cycle_start_ev-9')).toBeUndefined();
      });

      describe('calendário apertado', () => {
        const runs = [1, 8, 15, 22].map((daysAgo) => ({ date: iso(daysAgo), distance_km: 10, duration_seconds: 3600 }));
        // Registada hoje a 28 dias: 4 semanas, contra as 24 de um iniciante.
        const apertada = (over = {}) => race({ date: iso(-28), distance_km: 42.2, created_at: `${iso(0)}T09:00:00Z`, ...over });

        it('sem objetivo de tempo não fala de expectativas de tempo', () => {
          const msg = find(detectCoachInsights({ runs, raceEvents: [apertada()] }, {}), 'race_tactic_time').message;
          expect(msg).toBe('Faltam 4 semanas para 42,2 km, menos do que a distância pede. O plano fica na adaptação.');
          expect(msg).not.toMatch(/objetivo|expectativa/);
        });

        it('com objetivo de tempo, o objetivo tem de baixar', () => {
          const msg = find(detectCoachInsights({ runs, raceEvents: [apertada({ target_time: '4:30:00' })] }, {}), 'race_tactic_time').message;
          expect(msg).toBe('Faltam 4 semanas para 42,2 km, menos do que a distância pede. O plano fica na adaptação, e o objetivo de tempo tem de baixar.');
        });

        it('semanas só quando são certas: fora disso, os dias (sem arredondar para baixo)', () => {
          const trinta = find(detectCoachInsights({ runs, raceEvents: [apertada({ date: iso(-30) })] }, {}), 'race_tactic_time').message;
          expect(trinta).toMatch(/^Faltam 30 dias para 42,2 km,/);
          // 10 km de um iniciante: polimento de 7 dias, por isso aos 12 ainda aparece.
          const doze = find(detectCoachInsights({ runs, raceEvents: [apertada({ date: iso(-12), distance_km: 10 })] }, {}), 'race_tactic_time').message;
          expect(doze).toMatch(/^Faltam 12 dias para 10 km,/);
          expect(doze).not.toMatch(/semana/);
        });

        it('dentro do polimento não diz que o plano fica na adaptação', () => {
          // Maratona de um iniciante: polimento de 14 dias.
          const treze = detectCoachInsights({ runs, raceEvents: [apertada({ date: iso(-13) })] }, {});
          expect(find(treze, 'race_tapering_ev-9').message).toMatch(/^Faltam 13 dias para Corrida do Tejo: começou o polimento\./);
          expect(find(treze, 'race_tactic_time')).toBeUndefined();
          const cinco = detectCoachInsights({ runs, raceEvents: [apertada({ date: iso(-5) })] }, {});
          expect(find(cinco, 'race_final_week_ev-9').message).toContain('Esta semana é polimento');
          expect(find(cinco, 'race_tactic_time')).toBeUndefined();
        });
      });
    });

    // Fase 0 do Troféu (2026-09-26): a "Reta Final" seguia a próxima prova
    // por DATA — uma prova de treino amanhã escondia a maratona-objetivo
    // de daqui a 9 dias, que é a que precisa mesmo do aviso.
    it('a "Reta Final" prefere a próxima prova PRINCIPAL, mesmo que não seja a mais próxima por data', () => {
      const raceEvents = [
        { id: 'treino-amanha', status: 'agendada', date: iso(-1), distance_km: 10, name: 'Corrida de treino', race_priority: 'c' },
        { id: 'objetivo', status: 'agendada', date: iso(-9), distance_km: 21, name: 'Meia Maratona', race_priority: 'a' },
      ];
      const insights = detectCoachInsights({ runs: [], raceEvents }, {});
      expect(insights.find((i) => i.id?.includes('treino-amanha'))).toBeUndefined();
      expect(insights.find((i) => i.id === 'race_tapering_objetivo')).toBeTruthy();
    });

    it('sem nenhuma prova principal no futuro, mantém-se a mais próxima por data', () => {
      const raceEvents = [
        { id: 'perto', status: 'agendada', date: iso(-5), distance_km: 21, name: 'Meia B', race_priority: 'b' },
        { id: 'longe', status: 'agendada', date: iso(-20), distance_km: 42, name: 'Maratona C', race_priority: 'c' },
      ];
      const insights = detectCoachInsights({ runs: [], raceEvents }, {});
      expect(insights.find((i) => i.id === 'race_final_week_perto')).toBeTruthy();
    });

    it('não alerta quando não há provas futuras agendadas', () => {
      const runs = [{ date: iso(1), distance_km: 5, duration_seconds: 1800 }];
      const insights = detectCoachInsights({ runs, raceEvents: [] }, {});
      expect(insights.find((i) => i.id.startsWith('race_volume_'))).toBeUndefined();
    });
  });

  describe('desgaste das sapatilhas', () => {
    const shoe = (over = {}) => ({
      id: 'shoe-1', brand: 'Nike', model: 'Pegasus 40',
      initial_km: 0, lifespan_km: 700, status: 'ativa', ...over,
    });
    const runsWith = (km) => [{ date: iso(1), shoe_id: 'shoe-1', distance_km: km }];

    it('não diz nada sobre um par ainda em bom estado', () => {
      const insights = detectCoachInsights({ shoes: [shoe()], runs: runsWith(200) }, { weight_kg: 70 });
      expect(insights.find((i) => i.id.startsWith('shoe_wear_'))).toBeUndefined();
    });

    it('não gasta um insight no patamar intermédio (75%) — isso é só a barra do armário', () => {
      const insights = detectCoachInsights({ shoes: [shoe()], runs: runsWith(550) }, { weight_kg: 70 });
      expect(insights.find((i) => i.id.startsWith('shoe_wear_'))).toBeUndefined();
    });

    it('avisa quando o par está perto do fim', () => {
      const insights = detectCoachInsights({ shoes: [shoe()], runs: runsWith(650) }, { weight_kg: 70 });
      const found = insights.find((i) => i.id === 'shoe_wear_shoe-1');
      expect(found).toBeTruthy();
      expect(found.severity).toBe('info');
      expect(found.message).toContain('Nike Pegasus 40');
      // Revisão de 2026-09-26: sem "apanhado" (masculino) a quem não sabemos o género.
      expect(found.message).toContain('Compra já o par seguinte, para o amaciares antes de estas acabarem.');
      expect(found.message).not.toMatch(/apanhad/);
    });

    it('perto do fim, os km com vírgula decimal', () => {
      const insights = detectCoachInsights({ shoes: [shoe()], runs: runsWith(650.5) }, { weight_kg: 70 });
      const msg = insights.find((i) => i.id === 'shoe_wear_shoe-1').message;
      expect(msg).toContain('vão em 650,5 km');
      expect(msg).toContain('Faltam cerca de 49,5 km');
    });

    it('sobe a severidade quando a vida útil já foi excedida', () => {
      const insights = detectCoachInsights({ shoes: [shoe()], runs: runsWith(800) }, { weight_kg: 70 });
      const found = insights.find((i) => i.id === 'shoe_wear_shoe-1');
      expect(found.severity).toBe('warning');
      expect(found.title).toBe('Sapatilhas fora de prazo');
    });

    it('fora de prazo, os km também com vírgula decimal', () => {
      const insights = detectCoachInsights({ shoes: [shoe()], runs: runsWith(812.3) }, { weight_kg: 70 });
      const msg = insights.find((i) => i.id === 'shoe_wear_shoe-1').message;
      expect(msg).toContain('já levam 812,3 km');
      expect(msg).not.toContain('812.3');
    });

    it('o peso do atleta antecipa o aviso no mesmo par e nos mesmos km', () => {
      const runs = runsWith(600);
      const leve = detectCoachInsights({ shoes: [shoe()], runs }, { weight_kg: 60 });
      const pesado = detectCoachInsights({ shoes: [shoe()], runs }, { weight_kg: 95 });
      expect(leve.find((i) => i.id === 'shoe_wear_shoe-1')).toBeUndefined();
      expect(pesado.find((i) => i.id === 'shoe_wear_shoe-1').severity).toBe('warning');
    });

    it('ignora pares aposentados', () => {
      const insights = detectCoachInsights(
        { shoes: [shoe({ status: 'aposentada' })], runs: runsWith(900) }, { weight_kg: 70 },
      );
      expect(insights.find((i) => i.id.startsWith('shoe_wear_'))).toBeUndefined();
    });

    it('avisa só sobre o par mais gasto, para não enterrar os outros insights', () => {
      const shoes = [shoe({ id: 'a' }), shoe({ id: 'b' })];
      const runs = [
        { date: iso(1), shoe_id: 'a', distance_km: 690 },
        { date: iso(1), shoe_id: 'b', distance_km: 660 },
      ];
      const found = detectCoachInsights({ shoes, runs }, { weight_kg: 70 })
        .filter((i) => i.id.startsWith('shoe_wear_'));
      expect(found).toHaveLength(1);
      expect(found[0].id).toBe('shoe_wear_a');
    });

    it('não avisa sobre um par sem vida útil definida, por muitos km que leve', () => {
      const insights = detectCoachInsights(
        { shoes: [shoe({ lifespan_km: null })], runs: runsWith(2000) }, { weight_kg: 70 },
      );
      expect(insights.find((i) => i.id.startsWith('shoe_wear_'))).toBeUndefined();
    });
  });

  it('ordena os insights por severidade: critical > warning > info', () => {
    const runs = [
      { date: iso(3), distance_km: 30 },
      { date: iso(10), distance_km: 4 },
      { date: iso(17), distance_km: 3 },
      { date: iso(24), distance_km: 3 },
    ];
    const bodyAssessments = [{ date: iso(0), weight_kg: 70, body_fat_pct: 20, visceral_fat: 15 }];
    const insights = detectCoachInsights({ runs, bodyAssessments }, { gender: 'M' });
    expect(insights.length).toBeGreaterThanOrEqual(2);
    const order = { critical: 0, warning: 1, info: 2 };
    for (let i = 1; i < insights.length; i++) {
      expect(order[insights[i].severity]).toBeGreaterThanOrEqual(order[insights[i - 1].severity]);
    }
  });
});

/* O gráfico semanal do ACWR com a regra de histórico (2026-09-24): semanas
   sem corridas em 3 das 4 não têm rácio — buraco na linha, não um pico. */
describe('calculateACWRHistory — sem histórico, sem rácio', () => {
  it('as semanas sem histórico ficam com ratio null e hasEnoughData false', () => {
    // Hoje, e não ontem: à segunda-feira ontem é a semana anterior, e a
    // semana atual ficava sem carga (o teste falhava todas as segundas).
    const runs = [{ date: iso(0), distance_km: 10 }];
    const weeks = calculateACWRHistory(runs, 4);
    expect(weeks).toHaveLength(4);
    const last = weeks[weeks.length - 1];
    expect(last.hasEnoughData).toBe(false);
    expect(last.ratio).toBeNull();
    expect(last.acuteLoad).toBeGreaterThan(0);
  });

  it('com corridas em 3 das 4 semanas há rácio', () => {
    const runs = [iso(1), iso(8), iso(15), iso(22)].map((date) => ({ date, distance_km: 10 }));
    const last = calculateACWRHistory(runs, 4).at(-1);
    expect(last.hasEnoughData).toBe(true);
    expect(typeof last.ratio).toBe('number');
  });
});

// Auditoria de onboarding (2026-09-27): "Sem dados" passa a dizer quanto falta.
describe('acwrMissingWeeks', () => {
  it('semanas com corridas que faltam para 3 de 4', () => {
    expect(acwrMissingWeeks({ hasEnoughData: false, historyWeeks: 0 })).toBe(3);
    expect(acwrMissingWeeks({ hasEnoughData: false, historyWeeks: 2 })).toBe(1);
  });
  it('com histórico, ou sem saber, nada', () => {
    expect(acwrMissingWeeks({ hasEnoughData: true, historyWeeks: 4 })).toBeNull();
    expect(acwrMissingWeeks({ hasEnoughData: false })).toBeNull();
    expect(acwrMissingWeeks(null)).toBeNull();
  });
});
