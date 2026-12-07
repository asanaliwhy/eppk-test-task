declare module "@/lib/plan-store.mjs" {
  import type { PlanState } from "@/lib/plan";

  export function loadPlanState(): Promise<PlanState | null>;
  export function savePlanState(state: PlanState): Promise<void>;
}
