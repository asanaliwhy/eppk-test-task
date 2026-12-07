import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GET, PUT } from "@/app/api/plan/route";
import { savePlanState } from "@/lib/plan-store.mjs";
import { data } from "@/lib/data";
import { MAX_MANUAL_HOURS, MAX_MANUAL_PRICE, type PlanState } from "@/lib/plan";

const approvalInputs = { rates: data.rates, travel: data.travel, budget: data.budget };
const approvalSnapshot = { ...approvalInputs, capturedAt: "2026-12-07T10:30:00.000Z", source: "approval" as const };

const sampleState = {
  status: "draft",
  positions: [],
  exclusions: [
    { positionId: "position-1", reason: "Не планируем обучение", by: "EX-менеджер", at: "2026-12-07T10:00:00.000Z" },
  ],
  history: [
    {
      id: "event-1",
      type: "exclude-position",
      text: "Позиция исключена",
      by: "EX-менеджер",
      at: "2026-12-07T10:00:00.000Z",
    },
  ],
  approvalNote: "",
  returnComment: "",
};

describe("SQLite-хранилище ЕППК", () => {
  let directory = "";
  let previousPath: string | undefined;

  beforeEach(() => {
    previousPath = process.env.EPPK_DATABASE_PATH;
    directory = mkdtempSync(join(tmpdir(), "eppk-sqlite-"));
    process.env.EPPK_DATABASE_PATH = join(directory, "plan.sqlite");
  });

  afterEach(() => {
    if (previousPath === undefined) delete process.env.EPPK_DATABASE_PATH;
    else process.env.EPPK_DATABASE_PATH = previousPath;
    rmSync(directory, { recursive: true, force: true });
  });

  it("сохраняет план, статус, историю и причины между открытиями базы", async () => {
    const write = await PUT(
      new Request("http://localhost/api/plan", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sampleState),
      }),
    );
    expect(write.status).toBe(200);
    const response = await GET();
    const result = await response.json();
    expect(result.state).toEqual(sampleState);
  });

  it("не сохраняет исключение без причины", async () => {
    const invalid = { ...sampleState, exclusions: [{ positionId: "position-1", reason: "   " }] };
    const response = await PUT(
      new Request("http://localhost/api/plan", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(invalid),
      }),
    );
    expect(response.status).toBe(400);
    expect(await GET().then((result) => result.json())).toEqual({ state: null });
  });

  it("запрещает менять утверждённый план на уровне API", async () => {
    const directApproval = { ...sampleState, status: "approved" };
    expect(
      (
        await PUT(
          new Request("http://localhost/api/plan", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(directApproval),
          }),
        )
      ).status,
    ).toBe(409);
    await PUT(
      new Request("http://localhost/api/plan", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sampleState),
      }),
    );
    const review = { ...sampleState, status: "review" };
    expect(
      (
        await PUT(
          new Request("http://localhost/api/plan", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(review),
          }),
        )
      ).status,
    ).toBe(200);
    const approved = { ...review, status: "approved", approvedSnapshot: approvalSnapshot };
    expect(
      (
        await PUT(
          new Request("http://localhost/api/plan", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(approved),
          }),
        )
      ).status,
    ).toBe(200);

    const changed = { ...approved, approvalNote: "Изменение после утверждения" };
    const secondWrite = await PUT(
      new Request("http://localhost/api/plan", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(changed),
      }),
    );
    expect(secondWrite.status).toBe(409);
    expect(await GET().then((result) => result.json())).toEqual({ state: approved });
  });

  it("мигрирует старый план, удаляя архивные редакции", async () => {
    const legacyState = {
      ...sampleState,
      revision: 2,
      approvedRevisions: [{ revision: 1, positions: [] }],
      history: [
        { id: "revision", type: "new-revision", text: "Создана редакция №2", by: "EX-менеджер", at: "2026-12-07" },
        ...sampleState.history,
      ],
    };
    await savePlanState(legacyState as unknown as PlanState);

    const response = await GET();
    const result = await response.json();
    expect(result.state).toEqual(sampleState);
    expect(await GET().then((response) => response.json())).toEqual({ state: sampleState });
  });

  it("не принимает данные архива редакций через API", async () => {
    const response = await PUT(
      new Request("http://localhost/api/plan", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...sampleState, revision: 1, approvedRevisions: [] }),
      }),
    );
    expect(response.status).toBe(400);
  });

  it("отклоняет позицию с отрицательной стоимостью на уровне API", async () => {
    const invalid = {
      ...sampleState,
      positions: [
        {
          id: "manual-1",
          title: "Тест",
          academy: "Внешнее обучение",
          provider: "external",
          format: "online",
          hours: 8,
          pricePerParticipant: -1,
          city: null,
          purchaseType: "КУ",
          month: 1,
          participants: [],
        },
      ],
    };
    const response = await PUT(
      new Request("http://localhost/api/plan", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(invalid),
      }),
    );
    expect(response.status).toBe(400);
    expect(await GET().then((result) => result.json())).toEqual({ state: null });
  });

  it.each([
    { field: "цены", hours: 8, pricePerParticipant: MAX_MANUAL_PRICE + 1 },
    { field: "длительности", hours: MAX_MANUAL_HOURS + 1, pricePerParticipant: 1_000 },
  ])("отклоняет позицию с превышением лимита $field на уровне API", async ({ hours, pricePerParticipant }) => {
    const invalid = {
      ...sampleState,
      positions: [
        {
          id: "manual-limit-test",
          title: "Внешнее обучение",
          academy: "Внешнее обучение",
          provider: "external",
          format: "online",
          hours,
          pricePerParticipant,
          city: null,
          purchaseType: "КУ",
          month: 1,
          participants: [],
        },
      ],
    };
    const response = await PUT(
      new Request("http://localhost/api/plan", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(invalid),
      }),
    );
    expect(response.status).toBe(400);
    expect(await GET().then((result) => result.json())).toEqual({ state: null });
  });

  it("позволяет исключить старую ошибочную позицию и продолжить работу с планом", async () => {
    const invalidPosition = {
      id: "manual-legacy-invalid",
      title: "Слишком дорогой курс",
      academy: "Внешнее обучение",
      provider: "external",
      format: "online",
      hours: 8,
      pricePerParticipant: MAX_MANUAL_PRICE + 1,
      city: null,
      purchaseType: "КУ",
      month: 1,
      participants: [{ employeeId: "E001", category: "pp", city: "Атырау" }],
      manual: true,
    };
    const current = { ...sampleState, positions: [invalidPosition] };
    await savePlanState(current as PlanState);

    const corrected = {
      ...current,
      exclusions: [
        ...current.exclusions,
        {
          positionId: invalidPosition.id,
          reason: "Исключена ошибочно введённая цена",
          at: "2026-12-07T12:00:00.000Z",
          by: "EX-менеджер",
        },
      ],
      history: [
        {
          id: "event-invalid-excluded",
          type: "exclude-position",
          text: "Исключена ошибочно введённая цена",
          by: "EX-менеджер",
          at: "2026-12-07T12:00:00.000Z",
        },
        ...current.history,
      ],
    };
    const response = await PUT(
      new Request("http://localhost/api/plan", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(corrected),
      }),
    );

    expect(response.status).toBe(200);
    expect((await GET().then((result) => result.json())).state.exclusions).toEqual(corrected.exclusions);
  });

  it("не разрешает отправить на согласование позицию без тарифа маршрута", async () => {
    const position = {
      id: "route-gap",
      title: "Выездной курс",
      academy: "Внешнее обучение",
      provider: "external",
      format: "offline",
      hours: 8,
      pricePerParticipant: 1000,
      city: "Неизвестный город",
      purchaseType: "КУ",
      month: 1,
      participants: [{ employeeId: "E001", category: "pp", city: "Атырау" }],
    };
    const draft = { ...sampleState, positions: [position] };
    expect(
      (
        await PUT(
          new Request("http://localhost/api/plan", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(draft),
          }),
        )
      ).status,
    ).toBe(200);
    const submit = { ...draft, status: "review" };
    const response = await PUT(
      new Request("http://localhost/api/plan", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(submit),
      }),
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      error: "Нельзя отправить план: для командировки не найден тариф маршрута.",
    });
  });
});
