import type { Budget, Course, Employee, Idp, Rates, Route, StaffCategory } from "./types";

export const MAX_MANUAL_PRICE = 50_000_000;
export const MAX_MANUAL_HOURS = 500;

export type Participant = { employeeId: string; category: StaffCategory; city: string };
export type PlanPosition = {
  id: string;
  courseId?: string;
  title: string;
  academy: string;
  provider: "internal" | "external";
  format: "offline" | "online";
  hours: number;
  pricePerParticipant: number;
  city: string | null;
  purchaseType: string;
  month: number;
  participants: Participant[];
  manual?: boolean;
};
export type MissingCourse = { idpId: string; employeeId: string; courseId: string; month: number };
export type Exclusion = { positionId: string; employeeId?: string; reason: string; at: string; by: string };
export type PlanHistoryEntry = { id: string; type: string; text: string; by: string; at: string };
export type PlanCalculationInputs = { rates: Rates; travel: Route[]; budget: Budget };
export type PlanCalculationSnapshot = PlanCalculationInputs & {
  capturedAt: string;
  source: "approval" | "legacy-baseline";
};
export type ApprovedPlanRevision = {
  revision: number;
  approvedAt: string;
  positions: PlanPosition[];
  exclusions: Exclusion[];
  history: PlanHistoryEntry[];
  approvalNote: string;
  returnComment: string;
  calculationSnapshot: PlanCalculationSnapshot;
};
export type PlanState = {
  status: "draft" | "review" | "approved" | "returned";
  positions: PlanPosition[];
  exclusions: Exclusion[];
  history: PlanHistoryEntry[];
  approvalNote: string;
  returnComment: string;
  revision?: number;
  approvedRevisions?: ApprovedPlanRevision[];
  approvedSnapshot?: PlanCalculationSnapshot;
};
export function calculationInputsForPlan(
  plan: Pick<PlanState, "status" | "approvedSnapshot">,
  currentInputs: PlanCalculationInputs,
): PlanCalculationInputs {
  return plan.status === "approved" && plan.approvedSnapshot ? plan.approvedSnapshot : currentInputs;
}
export type ParticipantCost = { training: number; travel: number; sba: number; total: number; routeMissing?: boolean };
export type PositionTotals = { training: number; travel: number; sba: number; total: number };
export type PlanTotals = PositionTotals & {
  participants: number;
  articles: Record<StaffCategory, PositionTotals>;
  budgets: Record<StaffCategory, number>;
};

export const normalizeExternalName = (value: string) =>
  value
    .toLocaleLowerCase("ru-RU")
    .replace(/[\u00AB\u00BB\u201C\u201D\u201E\u201F\u2018\u2019\u0022\u0027]/g, "")
    .replace(/\s+/g, " ")
    .trim();
const normalize = normalizeExternalName;
const extKey = (title: string, city: string | null) => `${normalize(title)}|${normalize(city ?? "")}`;
const courseKey = (position: Pick<PlanPosition, "courseId" | "title" | "city">) =>
  position.courseId ? `course:${position.courseId}` : `external:${extKey(position.title, position.city)}`;

export function buildInitialPlan(
  employees: Employee[],
  courses: Course[],
  idps: Idp[],
): { positions: PlanPosition[]; missing: MissingCourse[] } {
  const employeeById = new Map(employees.map((employee) => [employee.id, employee]));
  const courseById = new Map(courses.map((course) => [course.id, course]));
  const grouped = new Map<string, PlanPosition>();
  const missing: MissingCourse[] = [];
  const earliest = new Map<
    string,
    { employee: Employee; month: number; course: Course | Omit<Course, "id" | "academy">; courseId?: string }
  >();

  for (const idp of idps) {
    if (idp.status !== "approved") continue;
    const employee = employeeById.get(idp.employeeId);
    if (!employee || employee.status !== "active") continue;
    for (const item of idp.items) {
      if (item.courseId) {
        const course = courseById.get(item.courseId);
        if (!course) {
          missing.push({ idpId: idp.id, employeeId: employee.id, courseId: item.courseId, month: item.month });
          continue;
        }
        const dedupeKey = `${employee.id}|course:${course.id}`;
        const previous = earliest.get(dedupeKey);
        if (!previous || item.month < previous.month)
          earliest.set(dedupeKey, { employee, month: item.month, course, courseId: course.id });
      } else if (item.external) {
        const dedupeKey = `${employee.id}|external:${extKey(item.external.title, item.external.city)}`;
        const previous = earliest.get(dedupeKey);
        if (!previous || item.month < previous.month)
          earliest.set(dedupeKey, { employee, month: item.month, course: item.external });
      }
    }
  }

  for (const { employee, month, course, courseId } of earliest.values()) {
    const title = course.title.trim();
    const academy = "academy" in course ? course.academy : "Внешнее обучение";
    const base = {
      courseId,
      title,
      academy,
      provider: course.provider,
      format: course.format,
      hours: course.hours,
      pricePerParticipant: course.pricePerParticipant,
      city: course.city,
      purchaseType: course.purchaseType,
      month,
    } as const;
    const key = `${courseKey(base)}|${month}`;
    let position = grouped.get(key);
    if (!position) {
      position = { id: `seed-${key}`, ...base, participants: [] };
      grouped.set(key, position);
    }
    if (!position.participants.some((participant) => participant.employeeId === employee.id)) {
      position.participants.push({ employeeId: employee.id, category: employee.staffCategory, city: employee.city });
    }
  }
  return {
    positions: [...grouped.values()].sort((a, b) => a.month - b.month || a.title.localeCompare(b.title, "ru")),
    missing,
  };
}

export function calculateParticipant(
  position: PlanPosition,
  participant: Participant,
  rates: Rates,
  routes: Route[],
): ParticipantCost {
  const training = position.pricePerParticipant;
  let travel = 0;
  let routeMissing = false;
  if (position.format === "offline" && position.city && position.city !== participant.city) {
    const days = Math.ceil(position.hours / rates.hoursPerDay);
    const route = routes.find((item) => item.from === participant.city && item.to === position.city);
    routeMissing = !route;
    const fare = route?.transport === "flight" ? rates.flight : route?.transport === "rail" ? rates.rail : 0;
    travel = rates.perDiem * days + rates.lodging * Math.max(0, days - 1) + fare;
  }
  const sba = position.purchaseType === "СБА" ? Math.round((training * rates.sbaPercent) / 100) : 0;
  return { training, travel, sba, total: training + travel + sba, ...(routeMissing ? { routeMissing: true } : {}) };
}

export function findMissingRoutes(positions: PlanPosition[], exclusions: Exclusion[], routes: Route[]) {
  return positions.flatMap((position) => {
    if (exclusions.some((item) => item.positionId === position.id && !item.employeeId)) return [];
    if (position.format !== "offline" || !position.city) return [];
    return activeParticipants(position, exclusions)
      .filter(
        (participant) =>
          participant.city !== position.city &&
          !routes.some((route) => route.from === participant.city && route.to === position.city),
      )
      .map((participant) => ({ position, participant }));
  });
}

export function calculatePlan(
  positions: PlanPosition[],
  exclusions: Exclusion[],
  rates: Rates,
  routes: Route[],
  budget: Budget,
): PlanTotals {
  const articles: Record<StaffCategory, PositionTotals> = {
    pp: { training: 0, travel: 0, sba: 0, total: 0 },
    ap: { training: 0, travel: 0, sba: 0, total: 0 },
  };
  let training = 0,
    travel = 0,
    sba = 0,
    total = 0,
    participants = 0;
  for (const position of positions) {
    if (exclusions.some((item) => item.positionId === position.id && !item.employeeId)) continue;
    for (const participant of position.participants) {
      if (exclusions.some((item) => item.positionId === position.id && item.employeeId === participant.employeeId))
        continue;
      const cost = calculateParticipant(position, participant, rates, routes);
      training += cost.training;
      travel += cost.travel;
      sba += cost.sba;
      total += cost.total;
      participants += 1;
      const article = articles[participant.category];
      article.training += cost.training;
      article.travel += cost.travel;
      article.sba += cost.sba;
      article.total += cost.total;
    }
  }
  return { training, travel, sba, total, participants, articles, budgets: budget.articles };
}

export function emptyPlan(): PlanState {
  return {
    status: "draft",
    positions: [],
    exclusions: [],
    history: [],
    approvalNote: "",
    returnComment: "",
    revision: 1,
    approvedRevisions: [],
  };
}

export function activeParticipants(position: PlanPosition, exclusions: Exclusion[]) {
  return position.participants.filter(
    (participant) =>
      !exclusions.some((item) => item.positionId === position.id && item.employeeId === participant.employeeId),
  );
}

export function isOverBudget(totals: PlanTotals) {
  return (Object.keys(totals.articles) as StaffCategory[]).some(
    (category) => totals.articles[category].total > totals.budgets[category],
  );
}

export function formatMonth(month: number) {
  return new Intl.DateTimeFormat("ru-RU", { month: "long" }).format(new Date(2027, month - 1, 1));
}
