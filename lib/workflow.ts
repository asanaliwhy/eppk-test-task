import type { PlanCalculationInputs, PlanCalculationSnapshot, PlanState } from "@/lib/plan";

export type WorkflowCheck = { ok: true } | { ok: false; error: string };

function approvalSnapshotMatches(
  snapshot: PlanCalculationSnapshot | undefined,
  inputs: PlanCalculationInputs | undefined,
): boolean {
  return Boolean(
    snapshot &&
    inputs &&
    (snapshot.source === undefined || snapshot.source === "approval") &&
    Number.isFinite(Date.parse(snapshot.capturedAt)) &&
    JSON.stringify({ rates: snapshot.rates, travel: snapshot.travel, budget: snapshot.budget }) ===
      JSON.stringify(inputs),
  );
}

export function validateWorkflowUpdate(
  current: PlanState | null,
  next: PlanState,
  overBudget: boolean,
  missingRoute: boolean = false,
  calculationInputs?: PlanCalculationInputs,
): WorkflowCheck {
  if (!current)
    return next.status === "draft"
      ? { ok: true }
      : { ok: false, error: "Новый план должен начинаться со статуса «Черновик»." };
  if (JSON.stringify(current) === JSON.stringify(next)) return { ok: true };

  if (current.status === "approved") {
    return { ok: false, error: "Утверждённый план нельзя менять." };
  }

  if (current.status === "draft" && next.status === "draft") return { ok: true };

  if (current.status === "draft" && next.status === "review") {
    if (
      JSON.stringify(current.positions) !== JSON.stringify(next.positions) ||
      JSON.stringify(current.exclusions) !== JSON.stringify(next.exclusions)
    ) {
      return { ok: false, error: "Сначала сохраните правки в черновике, затем отправьте план." };
    }
    if (missingRoute) return { ok: false, error: "Нельзя отправить план: для командировки не найден тариф маршрута." };
    return overBudget && !next.approvalNote.trim()
      ? { ok: false, error: "Для отправки плана с превышением бюджета добавьте пояснение." }
      : { ok: true };
  }

  if (current.status === "review" && (next.status === "approved" || next.status === "returned")) {
    if (
      JSON.stringify(current.positions) !== JSON.stringify(next.positions) ||
      JSON.stringify(current.exclusions) !== JSON.stringify(next.exclusions)
    ) {
      return { ok: false, error: "План нельзя редактировать во время согласования." };
    }
    if (next.status === "approved" && !approvalSnapshotMatches(next.approvedSnapshot, calculationInputs)) {
      return { ok: false, error: "При утверждении сохраните действующие ставки, маршруты и бюджет." };
    }
    if (next.status === "returned" && next.approvedSnapshot !== undefined) {
      return { ok: false, error: "Для возвращённого плана нельзя задать снимок утверждения." };
    }
    return next.status === "returned" && !next.returnComment.trim()
      ? { ok: false, error: "Для возврата плана добавьте комментарий." }
      : { ok: true };
  }

  if (current.status === "returned" && next.status === "draft") {
    return JSON.stringify(current.positions) === JSON.stringify(next.positions) &&
      JSON.stringify(current.exclusions) === JSON.stringify(next.exclusions)
      ? { ok: true }
      : { ok: false, error: "Верните план в черновик перед его редактированием." };
  }

  return { ok: false, error: `Недопустимый переход: ${current.status} → ${next.status}.` };
}
