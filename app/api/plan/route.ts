import { loadPlanState, savePlanState } from "@/lib/plan-store.mjs";
import type { PlanState } from "@/lib/plan";
import { calculatePlan, findMissingRoutes, isOverBudget } from "@/lib/plan";
import { data } from "@/lib/data";
import { validateWorkflowUpdate } from "@/lib/workflow";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const STATUSES = new Set(["draft", "review", "approved", "returned"]);
let writeQueue = Promise.resolve();

function serializeWrite<T>(action: () => Promise<T>): Promise<T> {
  const next = writeQueue.then(action, action);
  writeQueue = next.then(() => undefined, () => undefined);
  return next;
}

function isPlanState(value: unknown): value is PlanState {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const state = value as Record<string, unknown>;
  if (!STATUSES.has(String(state.status))) return false;
  if (!Array.isArray(state.positions) || !Array.isArray(state.exclusions) || !Array.isArray(state.history)) return false;
  if (typeof state.approvalNote !== "string" || typeof state.returnComment !== "string") return false;
  if (JSON.stringify(state).length > 1_000_000) return false;
  return state.positions.every((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return false;
    const position = item as Record<string, unknown>;
    if (!(typeof position.id === "string" && position.id.length > 0 && typeof position.title === "string" && position.title.trim().length > 0 &&
      typeof position.academy === "string" && (position.provider === "internal" || position.provider === "external") &&
      (position.format === "offline" || position.format === "online") && Number.isFinite(position.hours) && Number(position.hours) > 0 &&
      Number.isFinite(position.pricePerParticipant) && Number(position.pricePerParticipant) >= 0 &&
      (position.city === null || typeof position.city === "string") && typeof position.purchaseType === "string" && position.purchaseType.length > 0 &&
      Number.isInteger(position.month) &&
      Number(position.month) >= 1 && Number(position.month) <= 12 && Array.isArray(position.participants))) {
      return false;
    }
    if (!position.participants.every((person) => {
      if (!person || typeof person !== "object" || Array.isArray(person)) return false;
      const participant = person as Record<string, unknown>;
      return typeof participant.employeeId === "string" && participant.employeeId.length > 0 &&
        (participant.category === "pp" || participant.category === "ap") && typeof participant.city === "string";
    })) return false;
    return true;
  }) && state.exclusions.every((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return false;
    const exclusion = item as Record<string, unknown>;
    return typeof exclusion.positionId === "string" && typeof exclusion.reason === "string" && exclusion.reason.trim().length > 0 &&
      typeof exclusion.at === "string" && typeof exclusion.by === "string" &&
      (exclusion.employeeId === undefined || typeof exclusion.employeeId === "string");
  });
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
  if (!isPlanState(state)) {
    return Response.json({ error: "Данные плана не прошли проверку." }, { status: 400 });
  }
  try {
    return await serializeWrite(async () => {
      const current = await loadPlanState();
      const nextState = state as PlanState;
      const totals = calculatePlan(nextState.positions, nextState.exclusions, data.rates, data.travel, data.budget);
      const missingRoute = findMissingRoutes(nextState.positions, nextState.exclusions, data.travel).length > 0;
      const check = validateWorkflowUpdate(current, nextState, isOverBudget(totals), missingRoute);
      if (!check.ok) return Response.json({ error: check.error }, { status: 409 });
      await savePlanState(state);
      return Response.json({ saved: true });
    });
  } catch {
    return Response.json({ error: "Не удалось сохранить план в SQLite." }, { status: 500 });
  }
}
