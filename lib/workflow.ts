import type { ApprovedPlanRevision, PlanCalculationInputs, PlanCalculationSnapshot, PlanState } from "@/lib/plan";

export type WorkflowCheck = { ok: true } | { ok: false; error: string };

function snapshotOfApprovedPlan(plan: PlanState, calculationSnapshot: PlanCalculationSnapshot): ApprovedPlanRevision {
  return {
    revision: plan.revision ?? (plan.approvedRevisions?.length ?? 0) + 1,
    approvedAt:
      plan.history.find((item) => item.type === "approve")?.at ?? plan.history[0]?.at ?? new Date(0).toISOString(),
    positions: plan.positions,
    exclusions: plan.exclusions,
    history: plan.history,
    approvalNote: plan.approvalNote,
    returnComment: plan.returnComment,
    calculationSnapshot,
  };
}

function isApprovedPlanRevision(current: PlanState, next: PlanState, currentInputs?: PlanCalculationInputs): boolean {
  const currentRevision = current.revision ?? (current.approvedRevisions?.length ?? 0) + 1;
  const currentArchive = current.approvedRevisions ?? [];
  const nextArchive = next.approvedRevisions ?? [];
  const archivedSnapshot = nextArchive.at(-1)?.calculationSnapshot;
  if (next.approvedSnapshot !== undefined || !archivedSnapshot) return false;
  let snapshot = current.approvedSnapshot;
  if (!snapshot) {
    if (
      !currentInputs ||
      archivedSnapshot.source !== "legacy-baseline" ||
      JSON.stringify({
        rates: archivedSnapshot.rates,
        travel: archivedSnapshot.travel,
        budget: archivedSnapshot.budget,
      }) !== JSON.stringify(currentInputs) ||
      !Number.isFinite(Date.parse(archivedSnapshot.capturedAt))
    )
      return false;
    snapshot = archivedSnapshot;
  }
  const expectedArchive = [...currentArchive, snapshotOfApprovedPlan(current, snapshot)];
  return (
    next.status === "draft" &&
    next.revision === currentRevision + 1 &&
    JSON.stringify(nextArchive) === JSON.stringify(expectedArchive) &&
    JSON.stringify(next.positions) === JSON.stringify(current.positions) &&
    JSON.stringify(next.exclusions) === JSON.stringify(current.exclusions) &&
    next.approvalNote === "" &&
    next.returnComment === "" &&
    next.history.length === current.history.length + 1 &&
    JSON.stringify(next.history.slice(1)) === JSON.stringify(current.history)
  );
}

function revisionMetadataUnchanged(current: PlanState, next: PlanState): boolean {
  const currentRevision = current.revision ?? (current.approvedRevisions?.length ?? 0) + 1;
  const nextRevision = next.revision ?? (next.approvedRevisions?.length ?? 0) + 1;
  return (
    currentRevision === nextRevision &&
    JSON.stringify(current.approvedRevisions ?? []) === JSON.stringify(next.approvedRevisions ?? [])
  );
}

function approvalSnapshotMatches(
  snapshot: PlanCalculationSnapshot | undefined,
  inputs: PlanCalculationInputs | undefined,
): boolean {
  return Boolean(
    snapshot &&
    inputs &&
    snapshot.source === "approval" &&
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
    return isApprovedPlanRevision(current, next, calculationInputs)
      ? { ok: true }
      : { ok: false, error: "Утверждённую редакцию нельзя менять. Для правок создайте новую редакцию." };
  }

  if (
    current.status === "draft" &&
    next.status === "draft" &&
    JSON.stringify(current.approvedSnapshot) === JSON.stringify(next.approvedSnapshot)
  )
    return revisionMetadataUnchanged(current, next)
      ? { ok: true }
      : { ok: false, error: "Нельзя менять номер или архив редакций при редактировании черновика." };

  if (current.status === "draft" && next.status === "review") {
    if (!revisionMetadataUnchanged(current, next))
      return { ok: false, error: "Архив утверждённых редакций нельзя менять при отправке плана." };
    if (JSON.stringify(current.approvedSnapshot) !== JSON.stringify(next.approvedSnapshot))
      return { ok: false, error: "Нельзя менять снимок утверждения до отправки плана." };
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
    if (!revisionMetadataUnchanged(current, next))
      return { ok: false, error: "Архив утверждённых редакций нельзя менять во время согласования." };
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
    if (!revisionMetadataUnchanged(current, next))
      return { ok: false, error: "Архив утверждённых редакций нельзя менять при возврате в черновик." };
    if (JSON.stringify(current.approvedSnapshot) !== JSON.stringify(next.approvedSnapshot))
      return { ok: false, error: "Нельзя менять снимок утверждения при возврате в черновик." };
    return JSON.stringify(current.positions) === JSON.stringify(next.positions) &&
      JSON.stringify(current.exclusions) === JSON.stringify(next.exclusions)
      ? { ok: true }
      : { ok: false, error: "Верните план в черновик перед его редактированием." };
  }

  return { ok: false, error: `Недопустимый переход: ${current.status} → ${next.status}.` };
}
