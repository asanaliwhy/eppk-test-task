import { describe, expect, it } from "vitest";
import { data } from "@/lib/data";
import {
  buildInitialPlan,
  calculateParticipant,
  calculatePlan,
  calculationInputsForPlan,
  normalizeExternalName,
} from "@/lib/plan";

describe("правила формирования ЕППК", () => {
  it("включает только работников с согласованными ИПР и активным статусом", () => {
    const result = buildInitialPlan(data.employees, data.courses, data.idps);
    const ids = new Set(
      result.positions.flatMap((position) => position.participants.map((person) => person.employeeId)),
    );
    expect(ids.has("E013")).toBe(false); // Уволен, хотя ИПР согласован
    expect(ids.has("E004")).toBe(false); // ИПР отклонён
    expect(ids.has("E001")).toBe(true);
  });

  it("учитывает повтор курса работника один раз в самом раннем месяце", () => {
    const result = buildInitialPlan(data.employees, data.courses, data.idps);
    const repeated = result.positions.filter(
      (position) => position.courseId === "C07" && position.participants.some((person) => person.employeeId === "E006"),
    );
    expect(repeated).toHaveLength(1);
    expect(repeated[0].month).toBe(10);
  });

  it("нормализует название и объединяет внешнее обучение с кавычками и пробелами", () => {
    const result = buildInitialPlan(data.employees, data.courses, data.idps);
    const conference = result.positions.find((position) =>
      position.title.toLocaleLowerCase("ru-RU").includes("цифровой оператор"),
    );
    expect(conference?.participants.map((person) => person.employeeId).sort()).toEqual(["E003", "E028"]);
  });

  it("игнорирует русские и типографские варианты кавычек при сравнении внешних названий", () => {
    expect(normalizeExternalName("  “ ЦИФРОВОЙ оператор ” ")).toBe(normalizeExternalName("«цифровой оператор»"));
  });

  it("сообщает о курсе, отсутствующем в каталоге", () => {
    const result = buildInitialPlan(data.employees, data.courses, data.idps);
    expect(result.missing).toContainEqual({ idpId: "IDP-E021", employeeId: "E021", courseId: "C99", month: 4 });
  });

  it("считает командировку и СБА на одного участника", () => {
    const course = data.courses.find((item) => item.id === "C05")!;
    const cost = calculateParticipant(
      { ...course, month: 4, participants: [] },
      { employeeId: "E001", category: "pp", city: "Атырау" },
      data.rates,
      data.travel,
    );
    expect(cost.training).toBe(210000);
    expect(cost.travel).toBe(8650 * 5 + 30000 * 4 + 95000);
    expect(cost.sba).toBe(16800);
    expect(cost.total).toBe(cost.training + cost.travel + cost.sba);
  });

  it("проверяет границу учебных дней и тариф ЖД по направлению", () => {
    const course = data.courses.find((item) => item.id === "C05")!;
    const participant = { employeeId: "E001", category: "pp" as const, city: "Атырау" };
    const atEightHours = calculateParticipant(
      { ...course, hours: 8, city: "Актау", month: 4, participants: [] },
      participant,
      data.rates,
      data.travel,
    );
    const atNineHours = calculateParticipant(
      { ...course, hours: 9, city: "Актау", month: 4, participants: [] },
      participant,
      data.rates,
      data.travel,
    );
    expect(atEightHours.travel).toBe(data.rates.perDiem + data.rates.rail);
    expect(atNineHours.travel).toBe(data.rates.perDiem * 2 + data.rates.lodging + data.rates.rail);
    expect(
      calculateParticipant(
        { ...course, hours: 8, city: "Атырау", month: 4, participants: [] },
        participant,
        data.rates,
        data.travel,
      ).travel,
    ).toBe(0);
  });

  it("не начисляет командировку для онлайн-курса или обучения в городе работника", () => {
    const course = data.courses.find((item) => item.id === "C05")!;
    const sameCity = calculateParticipant(
      { ...course, city: "Атырау", month: 4, participants: [] },
      { employeeId: "E001", category: "pp", city: "Атырау" },
      data.rates,
      data.travel,
    );
    const online = calculateParticipant(
      { ...course, format: "online", city: null, month: 4, participants: [] },
      { employeeId: "E001", category: "pp", city: "Атырау" },
      data.rates,
      data.travel,
    );
    expect(sameCity.travel).toBe(0);
    expect(online.travel).toBe(0);
  });

  it("помечает отсутствие маршрута, чтобы не согласовать неполный расчёт", () => {
    const course = data.courses.find((item) => item.id === "C05")!;
    const cost = calculateParticipant(
      { ...course, month: 4, participants: [] },
      { employeeId: "E001", category: "pp", city: "Несуществующий город" },
      data.rates,
      data.travel,
    );
    expect(cost.routeMissing).toBe(true);
  });

  it("округляет СБА до целого тенге для каждого участника", () => {
    const cost = calculateParticipant(
      {
        id: "rounding",
        title: "Курс",
        academy: "Тест",
        provider: "external",
        format: "online",
        hours: 1,
        pricePerParticipant: 1007,
        city: null,
        purchaseType: "СБА",
        month: 1,
        participants: [],
      },
      { employeeId: "E001", category: "pp", city: "Атырау" },
      data.rates,
      data.travel,
    );
    expect(cost.sba).toBe(81);
    expect(cost.total).toBe(1088);
  });

  it("даёт устойчивый общий итог на всём исходном наборе данных", () => {
    const plan = buildInitialPlan(data.employees, data.courses, data.idps);
    const totals = calculatePlan(plan.positions, [], data.rates, data.travel, data.budget);
    expect(plan.positions).toHaveLength(59);
    expect(totals.participants).toBe(69);
    expect(totals.training).toBe(4_890_000);
    expect(totals.travel).toBe(5_465_400);
    expect(totals.sba).toBe(107_200);
    expect(totals.total).toBe(10_462_600);
    expect(totals.articles.pp.total).toBe(7_085_600);
    expect(totals.articles.ap.total).toBe(3_377_000);
    expect(totals.articles.pp.total - totals.budgets.pp).toBe(785_600);
    expect(totals.budgets.ap - totals.articles.ap.total).toBe(523_000);
  });

  it("использует сохранённые ставки и бюджет для утверждённой редакции", () => {
    const current = { rates: data.rates, travel: data.travel, budget: data.budget };
    const approvedSnapshot = {
      ...current,
      rates: { ...data.rates, flight: data.rates.flight + 10_000 },
      capturedAt: "2026-12-07T10:00:00.000Z",
      source: "approval" as const,
    };
    expect(calculationInputsForPlan({ status: "approved", approvedSnapshot }, current)).toEqual(approvedSnapshot);
    expect(calculationInputsForPlan({ status: "draft" }, current)).toBe(current);
  });

  it("разносит затраты по статье работника и исключает участника из итогов", () => {
    const position = {
      id: "test",
      title: "Курс",
      academy: "Тест",
      provider: "external" as const,
      format: "online" as const,
      hours: 8,
      pricePerParticipant: 100000,
      city: null,
      purchaseType: "СБА",
      month: 1,
      participants: [
        { employeeId: "E001", category: "pp" as const, city: "Атырау" },
        { employeeId: "E004", category: "ap" as const, city: "Атырау" },
      ],
    };
    const totals = calculatePlan(
      [position],
      [{ positionId: "test", employeeId: "E001", reason: "Проверка", at: "", by: "" }],
      data.rates,
      data.travel,
      data.budget,
    );
    expect(totals.articles.pp.total).toBe(0);
    expect(totals.articles.ap.total).toBe(108000);
  });
});
