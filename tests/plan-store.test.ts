import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GET, PUT } from "@/app/api/plan/route";

const sampleState = {
  status: "draft",
  positions: [],
  exclusions: [{ positionId: "position-1", reason: "Не планируем обучение", by: "EX-менеджер", at: "2026-12-07T10:00:00.000Z" }],
  history: [{ id: "event-1", type: "exclude-position", text: "Позиция исключена", by: "EX-менеджер", at: "2026-12-07T10:00:00.000Z" }],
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
    const write = await PUT(new Request("http://localhost/api/plan", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(sampleState) }));
    expect(write.status).toBe(200);
    const response = await GET();
    const result = await response.json();
    expect(result.state).toEqual(sampleState);
  });

  it("не сохраняет исключение без причины", async () => {
    const invalid = { ...sampleState, exclusions: [{ positionId: "position-1", reason: "   " }] };
    const response = await PUT(new Request("http://localhost/api/plan", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(invalid) }));
    expect(response.status).toBe(400);
    expect(await GET().then((result) => result.json())).toEqual({ state: null });
  });

  it("запрещает менять утверждённый план на уровне API", async () => {
    const directApproval = { ...sampleState, status: "approved" };
    expect((await PUT(new Request("http://localhost/api/plan", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(directApproval) }))).status).toBe(409);
    await PUT(new Request("http://localhost/api/plan", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(sampleState) }));
    const review = { ...sampleState, status: "review" };
    expect((await PUT(new Request("http://localhost/api/plan", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(review) }))).status).toBe(200);
    const approved = { ...review, status: "approved" };
    expect((await PUT(new Request("http://localhost/api/plan", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(approved) }))).status).toBe(200);

    const changed = { ...approved, approvalNote: "Изменение после утверждения" };
    const secondWrite = await PUT(new Request("http://localhost/api/plan", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(changed) }));
    expect(secondWrite.status).toBe(409);
    expect(await GET().then((result) => result.json())).toEqual({ state: approved });
  });

  it("отклоняет позицию с отрицательной стоимостью на уровне API", async () => {
    const invalid = { ...sampleState, positions: [{ id: "manual-1", title: "Тест", academy: "Внешнее обучение", provider: "external", format: "online", hours: 8, pricePerParticipant: -1, city: null, purchaseType: "КУ", month: 1, participants: [] }] };
    const response = await PUT(new Request("http://localhost/api/plan", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(invalid) }));
    expect(response.status).toBe(400);
    expect(await GET().then((result) => result.json())).toEqual({ state: null });
  });

  it("не разрешает отправить на согласование позицию без тарифа маршрута", async () => {
    const position = {
      id: "route-gap", title: "Выездной курс", academy: "Внешнее обучение", provider: "external", format: "offline",
      hours: 8, pricePerParticipant: 1000, city: "Неизвестный город", purchaseType: "КУ", month: 1,
      participants: [{ employeeId: "E001", category: "pp", city: "Атырау" }],
    };
    const draft = { ...sampleState, positions: [position] };
    expect((await PUT(new Request("http://localhost/api/plan", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(draft) }))).status).toBe(200);
    const submit = { ...draft, status: "review" };
    const response = await PUT(new Request("http://localhost/api/plan", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(submit) }));
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "Нельзя отправить план: для командировки не найден тариф маршрута." });
  });
});
