import { describe, expect, it } from "vitest";
import type { PlanCalculationSnapshot, PlanState } from "@/lib/plan";
import { data } from "@/lib/data";
import { validateWorkflowUpdate } from "@/lib/workflow";

const plan = (status: PlanState["status"]): PlanState => ({
  status,
  positions: [],
  exclusions: [],
  history: [],
  approvalNote: "",
  returnComment: "",
});
const inputs = { rates: data.rates, travel: data.travel, budget: data.budget };
const approvedSnapshot: PlanCalculationSnapshot = {
  ...inputs,
  capturedAt: "2026-12-07T10:00:00.000Z",
  source: "approval",
};

describe("переходы согласования", () => {
  it("разрешает только создавать черновик", () => {
    expect(validateWorkflowUpdate(null, plan("draft"), false).ok).toBe(true);
    expect(validateWorkflowUpdate(null, plan("approved"), false).ok).toBe(false);
  });
  it("требует пояснение при превышении бюджета", () => {
    expect(validateWorkflowUpdate(plan("draft"), plan("review"), true).ok).toBe(false);
    expect(
      validateWorkflowUpdate(plan("draft"), { ...plan("review"), approvalNote: "Подтверждено филиалом" }, true).ok,
    ).toBe(true);
    expect(validateWorkflowUpdate(plan("draft"), plan("review"), false).ok).toBe(true);
  });
  it("блокирует отправку при отсутствующем тарифе маршрута", () => {
    expect(validateWorkflowUpdate(plan("draft"), plan("review"), false, true).ok).toBe(false);
    expect(validateWorkflowUpdate(plan("draft"), plan("review"), false, false).ok).toBe(true);
  });
  it("разрешает утверждение или возврат только из согласования и требует комментарий", () => {
    expect(
      validateWorkflowUpdate(plan("review"), { ...plan("approved"), approvedSnapshot }, false, false, inputs).ok,
    ).toBe(true);
    expect(validateWorkflowUpdate(plan("review"), plan("approved"), false, false, inputs).ok).toBe(false);
    expect(
      validateWorkflowUpdate(
        plan("review"),
        {
          ...plan("approved"),
          approvedSnapshot: { ...approvedSnapshot, rates: { ...data.rates, flight: data.rates.flight + 1 } },
        },
        false,
        false,
        inputs,
      ).ok,
    ).toBe(false);
    expect(validateWorkflowUpdate(plan("review"), plan("returned"), false).ok).toBe(false);
    expect(
      validateWorkflowUpdate(plan("review"), { ...plan("returned"), returnComment: "Уточнить состав" }, false).ok,
    ).toBe(true);
  });
  it("возвращает план в черновик и блокирует прямое утверждение и правки утверждённого", () => {
    expect(validateWorkflowUpdate(plan("returned"), plan("draft"), false).ok).toBe(true);
    expect(validateWorkflowUpdate(plan("approved"), plan("draft"), false).ok).toBe(false);
    expect(validateWorkflowUpdate(plan("draft"), plan("approved"), false).ok).toBe(false);
  });
  it("создаёт новую редакцию из утверждённой и сохраняет исходный снимок", () => {
    const approval = {
      id: "approval",
      type: "approve",
      text: "План утверждён",
      by: "Согласующий",
      at: "2026-12-07T10:00:00.000Z",
    };
    const approved = { ...plan("approved"), revision: 1, approvedRevisions: [], approvedSnapshot, history: [approval] };
    const snapshot = {
      revision: 1,
      approvedAt: approval.at,
      positions: approved.positions,
      exclusions: approved.exclusions,
      history: approved.history,
      approvalNote: "",
      returnComment: "",
      calculationSnapshot: approvedSnapshot,
    };
    const created = {
      ...approved,
      status: "draft" as const,
      revision: 2,
      approvedRevisions: [snapshot],
      approvedSnapshot: undefined,
      history: [
        {
          id: "new-revision",
          type: "new-revision",
          text: "Создана редакция №2",
          by: "EX-менеджер",
          at: "2026-12-07T11:00:00.000Z",
        },
        ...approved.history,
      ],
    };
    expect(validateWorkflowUpdate(approved, created, false).ok).toBe(true);
    expect(validateWorkflowUpdate(approved, { ...created, approvedRevisions: [] }, false).ok).toBe(false);
    expect(
      validateWorkflowUpdate(
        approved,
        { ...created, approvedRevisions: [{ ...snapshot, approvalNote: "Изменено" }] },
        false,
      ).ok,
    ).toBe(false);
    expect(validateWorkflowUpdate(created, { ...created, revision: 3 }, false).ok).toBe(false);
  });
  it("создаёт базовый снимок текущих справочников для старой утверждённой версии", () => {
    const approval = {
      id: "approval",
      type: "approve",
      text: "План утверждён",
      by: "Согласующий",
      at: "2026-12-07T10:00:00.000Z",
    };
    const legacy = { ...plan("approved"), revision: 1, approvedRevisions: [], history: [approval] };
    const baseline: PlanCalculationSnapshot = {
      ...inputs,
      capturedAt: "2026-12-07T11:00:00.000Z",
      source: "legacy-baseline",
    };
    const archived = {
      revision: 1,
      approvedAt: approval.at,
      positions: legacy.positions,
      exclusions: legacy.exclusions,
      history: legacy.history,
      approvalNote: "",
      returnComment: "",
      calculationSnapshot: baseline,
    };
    const next = {
      ...legacy,
      status: "draft" as const,
      revision: 2,
      approvedRevisions: [archived],
      history: [
        { id: "new", type: "new-revision", text: "Создана редакция №2", by: "EX-менеджер", at: baseline.capturedAt },
        ...legacy.history,
      ],
    };
    expect(validateWorkflowUpdate(legacy, next, false, false, inputs).ok).toBe(true);
    expect(validateWorkflowUpdate(legacy, next, false).ok).toBe(false);
  });
});
