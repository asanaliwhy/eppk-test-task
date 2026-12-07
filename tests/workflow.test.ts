import { describe, expect, it } from "vitest";
import type { PlanState } from "@/lib/plan";
import { validateWorkflowUpdate } from "@/lib/workflow";

const plan = (status: PlanState["status"]): PlanState => ({ status, positions: [], exclusions: [], history: [], approvalNote: "", returnComment: "" });

describe("переходы согласования", () => {
  it("разрешает только создавать черновик", () => {
    expect(validateWorkflowUpdate(null, plan("draft"), false).ok).toBe(true);
    expect(validateWorkflowUpdate(null, plan("approved"), false).ok).toBe(false);
  });
  it("требует пояснение при превышении бюджета", () => {
    expect(validateWorkflowUpdate(plan("draft"), plan("review"), true).ok).toBe(false);
    expect(validateWorkflowUpdate(plan("draft"), { ...plan("review"), approvalNote: "Подтверждено филиалом" }, true).ok).toBe(true);
    expect(validateWorkflowUpdate(plan("draft"), plan("review"), false).ok).toBe(true);
  });
  it("блокирует отправку при отсутствующем тарифе маршрута", () => {
    expect(validateWorkflowUpdate(plan("draft"), plan("review"), false, true).ok).toBe(false);
    expect(validateWorkflowUpdate(plan("draft"), plan("review"), false, false).ok).toBe(true);
  });
  it("разрешает утверждение или возврат только из согласования и требует комментарий", () => {
    expect(validateWorkflowUpdate(plan("review"), plan("approved"), false).ok).toBe(true);
    expect(validateWorkflowUpdate(plan("review"), plan("returned"), false).ok).toBe(false);
    expect(validateWorkflowUpdate(plan("review"), { ...plan("returned"), returnComment: "Уточнить состав" }, false).ok).toBe(true);
  });
  it("возвращает план в черновик и блокирует прямое утверждение и правки утверждённого", () => {
    expect(validateWorkflowUpdate(plan("returned"), plan("draft"), false).ok).toBe(true);
    expect(validateWorkflowUpdate(plan("approved"), plan("draft"), false).ok).toBe(false);
    expect(validateWorkflowUpdate(plan("draft"), plan("approved"), false).ok).toBe(false);
  });
});
