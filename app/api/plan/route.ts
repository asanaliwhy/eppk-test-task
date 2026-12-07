import { loadPlanState, savePlanState } from "@/lib/plan-store.mjs";
import type {
  PlanState,
  PlanPosition,
  Exclusion,
  PlanHistoryEntry,
  ApprovedPlanRevision,
  PlanCalculationInputs,
  PlanCalculationSnapshot,
} from "@/lib/plan";
import { calculatePlan, findMissingRoutes, isOverBudget, MAX_MANUAL_HOURS, MAX_MANUAL_PRICE } from "@/lib/plan";
import { data } from "@/lib/data";
import { validateWorkflowUpdate } from "@/lib/workflow";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STATUSES = new Set(["draft", "review", "approved", "returned"]);
let writeQueue = Promise.resolve();

function serializeWrite<T>(action: () => Promise<T>): Promise<T> {
  const next = writeQueue.then(action, action);
  writeQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

function isPosition(value: unknown, allowOverLimit = false): value is PlanPosition {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const position = value as Record<string, unknown>;
  if (!(
    typeof position.id === "string" &&
    position.id.length > 0 &&
    typeof position.title === "string" &&
    position.title.trim().length > 0 &&
    typeof position.academy === "string" &&
    (position.provider === "internal" || position.provider === "external") &&
    (position.format === "offline" || position.format === "online") &&
    Number.isFinite(position.hours) &&
    Number(position.hours) > 0 &&
    (allowOverLimit || Number(position.hours) <= MAX_MANUAL_HOURS) &&
    Number.isFinite(position.pricePerParticipant) &&
    Number(position.pricePerParticipant) >= 0 &&
    (allowOverLimit || Number(position.pricePerParticipant) <= MAX_MANUAL_PRICE) &&
    (position.city === null || typeof position.city === "string") &&
    typeof position.purchaseType === "string" &&
    position.purchaseType.length > 0 &&
    Number.isInteger(position.month) &&
    Number(position.month) >= 1 &&
    Number(position.month) <= 12 &&
    Array.isArray(position.participants)
  ))
    return false;
  return position.participants.every((person) => {
    if (!person || typeof person !== "object" || Array.isArray(person)) return false;
    const participant = person as Record<string, unknown>;
    return (
      typeof participant.employeeId === "string" &&
      participant.employeeId.length > 0 &&
      (participant.category === "pp" || participant.category === "ap") &&
      typeof participant.city === "string"
    );
  });
}

function isExclusion(value: unknown): value is Exclusion {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const exclusion = value as Record<string, unknown>;
  return (
    typeof exclusion.positionId === "string" &&
    typeof exclusion.reason === "string" &&
    exclusion.reason.trim().length > 0 &&
    typeof exclusion.at === "string" &&
    typeof exclusion.by === "string" &&
    (exclusion.employeeId === undefined || typeof exclusion.employeeId === "string")
  );
}

function isHistoryEntry(value: unknown): value is PlanHistoryEntry {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.id === "string" &&
    typeof item.type === "string" &&
    typeof item.text === "string" &&
    typeof item.by === "string" &&
    typeof item.at === "string"
  );
}

function isCalculationSnapshot(value: unknown): value is PlanCalculationSnapshot {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const snapshot = value as Record<string, unknown>;
  if (
    typeof snapshot.capturedAt !== "string" ||
    !Number.isFinite(Date.parse(snapshot.capturedAt)) ||
    (snapshot.source !== "approval" && snapshot.source !== "legacy-baseline")
  )
    return false;
  const inputs = snapshot as unknown as PlanCalculationInputs;
  const rates = inputs.rates;
  const budget = inputs.budget;
  return Boolean(
    rates &&
    Number.isInteger(rates.year) &&
    Number.isFinite(rates.perDiem) &&
    rates.perDiem >= 0 &&
    Number.isFinite(rates.lodging) &&
    rates.lodging >= 0 &&
    Number.isFinite(rates.flight) &&
    rates.flight >= 0 &&
    Number.isFinite(rates.rail) &&
    rates.rail >= 0 &&
    Number.isFinite(rates.sbaPercent) &&
    rates.sbaPercent >= 0 &&
    Number.isFinite(rates.hoursPerDay) &&
    rates.hoursPerDay > 0 &&
    budget &&
    Number.isInteger(budget.year) &&
    typeof budget.branch === "string" &&
    budget.currency === "KZT" &&
    Number.isFinite(budget.articles?.pp) &&
    Number.isFinite(budget.articles?.ap) &&
    Array.isArray(inputs.travel) &&
    inputs.travel.every(
      (route) =>
        route &&
        typeof route.from === "string" &&
        typeof route.to === "string" &&
        (route.transport === "flight" || route.transport === "rail"),
    ),
  );
}

function isApprovedRevision(value: unknown): value is ApprovedPlanRevision {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const revision = value as Record<string, unknown>;
  return (
    Number.isInteger(revision.revision) &&
    Number(revision.revision) > 0 &&
    typeof revision.approvedAt === "string" &&
    typeof revision.approvalNote === "string" &&
    typeof revision.returnComment === "string" &&
    isCalculationSnapshot(revision.calculationSnapshot) &&
    Array.isArray(revision.positions) &&
    revision.positions.every((position) => isPosition(position)) &&
    Array.isArray(revision.exclusions) &&
    revision.exclusions.every(isExclusion) &&
    Array.isArray(revision.history) &&
    revision.history.every(isHistoryEntry)
  );
}

function isPlanState(value: unknown, current: PlanState | null): value is PlanState {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const state = value as Record<string, unknown>;
  if (!STATUSES.has(String(state.status))) return false;
  if (
    !Array.isArray(state.positions) ||
    !Array.isArray(state.exclusions) ||
    !state.exclusions.every(isExclusion) ||
    !Array.isArray(state.history) ||
    !state.history.every(isHistoryEntry)
  )
    return false;
  const currentPositions = new Map((current?.positions ?? []).map((position) => [position.id, position]));
  const exclusions = state.exclusions as Exclusion[];
  if (
    !state.positions.every((value) => {
      if (isPosition(value)) return true;
      if (!isPosition(value, true)) return false;
      const position = value as PlanPosition;
      const previous = currentPositions.get(position.id);
      const unchanged = previous && JSON.stringify(previous) === JSON.stringify(position);
      const excluded = exclusions.some((item) => item.positionId === position.id && !item.employeeId);
      return Boolean(unchanged && excluded);
    })
  )
    return false;
  if (typeof state.approvalNote !== "string" || typeof state.returnComment !== "string") return false;
  if (
    state.approvedSnapshot !== undefined &&
    (!isCalculationSnapshot(state.approvedSnapshot) || state.status !== "approved")
  )
    return false;
  if (state.revision !== undefined && (!Number.isInteger(state.revision) || Number(state.revision) < 1)) return false;
  if (
    state.approvedRevisions !== undefined &&
    (!Array.isArray(state.approvedRevisions) ||
      state.approvedRevisions.length > 100 ||
      !state.approvedRevisions.every(isApprovedRevision))
  )
    return false;
  const archivedRevisions = (state.approvedRevisions ?? []) as ApprovedPlanRevision[];
  const currentRevision = Number(state.revision ?? archivedRevisions.length + 1);
  if (
    currentRevision !== archivedRevisions.length + 1 ||
    archivedRevisions.some((revision, index) => revision.revision !== index + 1)
  )
    return false;
  if (JSON.stringify(state).length > 1_000_000) return false;
  return true;
}

export async function GET() {
  try {
    return Response.json({ state: await loadPlanState() });
  } catch {
    return Response.json({ error: "Не удалось прочитать план из SQLite." }, { status: 500 });
  }
}

export async function PUT(request: Request) {
  let state: unknown;
  try {
    state = await request.json();
  } catch {
    return Response.json({ error: "Передайте корректный JSON плана." }, { status: 400 });
  }
  try {
    return await serializeWrite(async () => {
      const current = await loadPlanState();
      if (!isPlanState(state, current)) {
        return Response.json({ error: "Данные плана не прошли проверку." }, { status: 400 });
      }
      const nextState = state as PlanState;
      const totals = calculatePlan(nextState.positions, nextState.exclusions, data.rates, data.travel, data.budget);
      const missingRoute = findMissingRoutes(nextState.positions, nextState.exclusions, data.travel).length > 0;
      const calculationInputs: PlanCalculationInputs = { rates: data.rates, travel: data.travel, budget: data.budget };
      const check = validateWorkflowUpdate(current, nextState, isOverBudget(totals), missingRoute, calculationInputs);
      if (!check.ok) return Response.json({ error: check.error }, { status: 409 });
      await savePlanState(state);
      return Response.json({ saved: true });
    });
  } catch {
    return Response.json({ error: "Не удалось сохранить план в SQLite." }, { status: 500 });
  }
}
