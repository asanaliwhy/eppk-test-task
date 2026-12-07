"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { createPlanWorkbook } from "@/lib/export-plan";
import {
  AlertTriangle,
  ArrowDownToLine,
  BadgeCheck,
  CircleHelp,
  ClipboardList,
  Clock3,
  CopyPlus,
  FilePlus2,
  History,
  LockKeyhole,
  Send,
  UserRoundCog,
  Users,
  X,
} from "lucide-react";
import { Badge, Button, Card, Field, INPUT, MONTHS, money, Table } from "@/components/ui";
import { PlanPositionList } from "@/components/plan/PlanPositionList";
import { data } from "@/lib/data";
import {
  activeParticipants,
  buildInitialPlan,
  calculatePlan,
  calculationInputsForPlan,
  emptyPlan,
  findMissingRoutes,
  formatMonth,
  isOverBudget,
  MAX_MANUAL_HOURS,
  MAX_MANUAL_PRICE,
  normalizeExternalName,
  type ApprovedPlanRevision,
  type PlanCalculationInputs,
  type PlanCalculationSnapshot,
  type PlanPosition,
  type PlanState,
} from "@/lib/plan";
import type { StaffCategory } from "@/lib/types";

const seeded = buildInitialPlan(data.employees, data.courses, data.idps);
const categoryName = (category: StaffCategory) => (category === "pp" ? "ПП" : "АП");
const categoryDescription = (category: StaffCategory) =>
  category === "pp" ? "Производственный персонал" : "Административный персонал";
const statusText: Record<PlanState["status"], string> = {
  draft: "Черновик",
  review: "На согласовании",
  approved: "Утверждён",
  returned: "Возвращён на доработку",
};
const MANUAL_CITIES = [...new Set(data.travel.flatMap((route) => [route.from, route.to]))].sort((a, b) =>
  a.localeCompare(b, "ru"),
);

function routeCountLabel(count: number) {
  const lastTwoDigits = count % 100;
  if (lastTwoDigits >= 11 && lastTwoDigits <= 14) return `${count} поездок`;
  const lastDigit = count % 10;
  if (lastDigit === 1) return `${count} поездка`;
  if (lastDigit >= 2 && lastDigit <= 4) return `${count} поездки`;
  return `${count} поездок`;
}
type Role = "manager" | "approver";
type Notification = { text: string; tone: "success" | "error" };

function HistoryEntry({ item }: { item: PlanState["history"][number] }) {
  return (
    <li className="relative border-l border-slate-200 pb-5 pl-5 last:pb-0">
      <span className="absolute -left-[5px] top-1 h-2 w-2 rounded-full bg-sky-500" />
      <p className="text-sm font-medium text-slate-800">{item.text}</p>
      <p className="mt-1 text-xs text-slate-500">
        {item.by} · {new Date(item.at).toLocaleString("ru-RU")}
      </p>
    </li>
  );
}

export default function Home() {
  const [saved, setSaved] = useState<PlanState | null>(null);
  const [storageLoaded, setStorageLoaded] = useState(false);
  const saveQueue = useRef(Promise.resolve());
  const [role, setRole] = useState<Role>("manager");
  const [showAdd, setShowAdd] = useState(false);
  const [manualFormat, setManualFormat] = useState<"offline" | "online">("offline");
  const [manualCity, setManualCity] = useState("");
  const [approvalOpen, setApprovalOpen] = useState(false);
  const [approvalNote, setApprovalNote] = useState("");
  const [approvalNoteError, setApprovalNoteError] = useState("");
  const [returnComment, setReturnComment] = useState("");
  const [message, setMessage] = useState<Notification | null>(null);
  const initial = useMemo(() => ({ ...emptyPlan(), positions: seeded.positions }), []);
  const plan = saved ?? initial;
  const approvedActiveIdpCount = data.idps.filter(
    (idp) =>
      idp.status === "approved" &&
      data.employees.find((employee) => employee.id === idp.employeeId)?.status === "active",
  ).length;
  const canEdit = storageLoaded && plan.status === "draft" && role === "manager";
  const employeeById = useMemo(() => new Map(data.employees.map((employee) => [employee.id, employee])), []);
  const calculationInputs = useMemo<PlanCalculationInputs>(
    () => calculationInputsForPlan(plan, { rates: data.rates, travel: data.travel, budget: data.budget }),
    [plan.status, plan.approvedSnapshot],
  );
  const totals = useMemo(
    () =>
      calculatePlan(
        plan.positions,
        plan.exclusions,
        calculationInputs.rates,
        calculationInputs.travel,
        calculationInputs.budget,
      ),
    [plan, calculationInputs],
  );
  const overBudget = isOverBudget(totals);
  const routeGaps = findMissingRoutes(plan.positions, plan.exclusions, calculationInputs.travel);
  useEffect(() => {
    let active = true;
    fetch("/api/plan", { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("SQLite read failed");
        return response.json() as Promise<{ state: PlanState | null }>;
      })
      .then(({ state }) => {
        if (!active) return;
        setSaved(state ?? initial);
        setStorageLoaded(true);
      })
      .catch(() => {
        if (!active) return;
        setSaved(initial);
        setStorageLoaded(true);
        setMessage({
          text: "SQLite недоступна: показан исходный план. Проверьте сервер и путь к базе.",
          tone: "error",
        });
      });
    return () => {
      active = false;
    };
  }, [initial]);

  useEffect(() => {
    if (!storageLoaded || !saved) return;
    const snapshot = JSON.stringify(saved);
    saveQueue.current = saveQueue.current
      .then(async () => {
        const response = await fetch("/api/plan", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: snapshot,
        });
        if (!response.ok) throw new Error("SQLite write failed");
      })
      .catch(() =>
        setMessage({ text: "Не удалось сохранить изменения в SQLite. Проверьте сервер и путь к базе.", tone: "error" }),
      );
  }, [saved, storageLoaded]);

  function record(text: string, type: string, next: Partial<PlanState> = {}) {
    const event = {
      id: crypto.randomUUID(),
      type,
      text,
      by: role === "manager" ? "EX-менеджер" : "Согласующий",
      at: new Date().toISOString(),
    };
    setSaved({ ...plan, ...next, history: [event, ...plan.history] });
    setMessage({ text, tone: "success" });
  }

  function excludePosition(position: PlanPosition, reason: string) {
    if (!reason.trim()) {
      setMessage({ text: "Укажите причину исключения позиции.", tone: "error" });
      return;
    }
    record(`Исключена позиция «${position.title}» · ${reason.trim()}`, "exclude-position", {
      exclusions: [
        ...plan.exclusions,
        { positionId: position.id, reason: reason.trim(), at: new Date().toISOString(), by: "EX-менеджер" },
      ],
    });
  }

  function excludeParticipant(position: PlanPosition, employeeId: string, reason: string) {
    if (!reason.trim()) {
      setMessage({ text: "Укажите причину исключения участника.", tone: "error" });
      return;
    }
    const employee = employeeById.get(employeeId);
    record(
      `${employee?.fullName ?? employeeId} исключён из «${position.title}» · ${reason.trim()}`,
      "exclude-participant",
      {
        exclusions: [
          ...plan.exclusions,
          {
            positionId: position.id,
            employeeId,
            reason: reason.trim(),
            at: new Date().toISOString(),
            by: "EX-менеджер",
          },
        ],
      },
    );
  }

  function addPosition(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canEdit) return;
    const form = new FormData(event.currentTarget);
    const title = String(form.get("title") ?? "").trim();
    const reason = String(form.get("reason") ?? "").trim();
    const participantIds = form.getAll("participants").map(String);
    const format = String(form.get("format")) as "offline" | "online";
    const city = format === "online" ? "" : String(form.get("city") ?? "").trim();
    const hours = Number(form.get("hours"));
    const price = Number(form.get("price"));
    if (!title || !reason || (format === "offline" && !city) || participantIds.length === 0) {
      setMessage({
        text: "Заполните обязательные поля, укажите город для очного курса, причину и выберите хотя бы одного участника.",
        tone: "error",
      });
      return;
    }
    if (
      !Number.isFinite(hours) ||
      hours <= 0 ||
      hours > MAX_MANUAL_HOURS ||
      !Number.isFinite(price) ||
      price < 0 ||
      price > MAX_MANUAL_PRICE
    ) {
      setMessage({
        text: `Проверьте значения: цена — от 0 до ${money(MAX_MANUAL_PRICE)}, длительность — от 1 до ${MAX_MANUAL_HOURS} ч.`,
        tone: "error",
      });
      return;
    }
    const position: PlanPosition = {
      id: `manual-${crypto.randomUUID()}`,
      title,
      academy: "Внешнее обучение",
      provider: "external",
      format,
      hours,
      pricePerParticipant: price,
      city: format === "online" ? null : city,
      purchaseType: String(form.get("purchaseType")),
      month: Number(form.get("month")),
      manual: true,
      participants: participantIds.flatMap((id) => {
        const employee = employeeById.get(id);
        return employee ? [{ employeeId: employee.id, category: employee.staffCategory, city: employee.city }] : [];
      }),
    };
    const matching = plan.positions.find(
      (item) =>
        !item.courseId &&
        item.month === position.month &&
        normalizeExternalName(item.title) === normalizeExternalName(position.title) &&
        normalizeExternalName(item.city ?? "") === normalizeExternalName(position.city ?? ""),
    );
    if (
      matching &&
      (matching.format !== position.format ||
        matching.hours !== position.hours ||
        matching.pricePerParticipant !== position.pricePerParticipant ||
        matching.purchaseType !== position.purchaseType)
    ) {
      setMessage({
        text: `Позиция «${matching.title}» уже есть в этом месяце, но у неё другие формат, часы, цена или вид закупа. Измените параметры или месяц, чтобы не потерять введённые условия.`,
        tone: "error",
      });
      return;
    }
    const positions = matching
      ? plan.positions.map((item) =>
          item.id !== matching.id
            ? item
            : {
                ...item,
                participants: [
                  ...item.participants,
                  ...position.participants.filter(
                    (person) => !item.participants.some((existing) => existing.employeeId === person.employeeId),
                  ),
                ],
              },
        )
      : [...plan.positions, position];
    record(
      matching
        ? `Участники добавлены в «${matching.title}» · ${reason}`
        : `Добавлена позиция «${title}» с ${position.participants.length} участниками · ${reason}`,
      "add-position",
      { positions: positions.sort((a, b) => a.month - b.month || a.title.localeCompare(b.title, "ru")) },
    );
    setShowAdd(false);
  }

  function sendForApproval() {
    if (routeGaps.length) {
      setMessage({
        text: "Не найден маршрут для командировки. Проверьте города и справочник маршрутов перед отправкой.",
        tone: "error",
      });
      return;
    }
    if (!overBudget) {
      record("План отправлен на согласование", "submit", { status: "review", approvalNote: "" });
      setApprovalOpen(false);
      return;
    }
    if (!approvalNote.trim()) {
      setApprovalNoteError("Укажите пояснение по превышению бюджета.");
      setMessage({ text: "План превышает бюджет. Добавьте пояснение для согласующего.", tone: "error" });
      return;
    }
    record(`План отправлен с пояснением: ${approvalNote.trim()}`, "submit", {
      status: "review",
      approvalNote: approvalNote.trim(),
    });
    setApprovalOpen(false);
  }

  async function exportExcel() {
    await downloadPlanExcel(
      plan,
      `ЕППК_${calculationInputs.rates.year}_${plan.status === "approved" ? "утвержденный" : "текущий"}_редакция_${plan.revision ?? 1}.xlsx`,
      calculationInputs,
    );
  }

  async function exportApprovedRevision(revision: ApprovedPlanRevision) {
    const archivedPlan: PlanState = {
      status: "approved",
      revision: revision.revision,
      approvedRevisions: [],
      approvedSnapshot: revision.calculationSnapshot,
      positions: revision.positions,
      exclusions: revision.exclusions,
      history: revision.history,
      approvalNote: revision.approvalNote,
      returnComment: revision.returnComment,
    };
    await downloadPlanExcel(
      archivedPlan,
      `ЕППК_${revision.calculationSnapshot.rates.year}_утвержденная_редакция_${revision.revision}.xlsx`,
      revision.calculationSnapshot,
    );
  }

  async function downloadPlanExcel(
    planToExport: PlanState,
    filename: string,
    inputs: PlanCalculationInputs = calculationInputs,
  ) {
    const exportTotals = calculatePlan(
      planToExport.positions,
      planToExport.exclusions,
      inputs.rates,
      inputs.travel,
      inputs.budget,
    );
    const workbook = createPlanWorkbook(planToExport, data.employees, inputs.rates, inputs.travel, exportTotals);
    const buffer = await workbook.xlsx.writeBuffer();
    const url = URL.createObjectURL(
      new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  }

  function createNewRevision() {
    if (plan.status !== "approved" || role !== "manager") return;
    const currentRevision = plan.revision ?? (plan.approvedRevisions?.length ?? 0) + 1;
    const calculationSnapshot: PlanCalculationSnapshot = plan.approvedSnapshot ?? {
      ...calculationInputs,
      capturedAt: new Date().toISOString(),
      source: "legacy-baseline",
    };
    const archivedRevision: ApprovedPlanRevision = {
      revision: currentRevision,
      approvedAt:
        plan.history.find((item) => item.type === "approve")?.at ?? plan.history[0]?.at ?? new Date().toISOString(),
      positions: plan.positions,
      exclusions: plan.exclusions,
      history: plan.history,
      approvalNote: plan.approvalNote,
      returnComment: plan.returnComment,
      calculationSnapshot,
    };
    record(
      `Создана редакция №${currentRevision + 1} на основе утверждённой редакции №${currentRevision}`,
      "new-revision",
      {
        status: "draft",
        revision: currentRevision + 1,
        approvedRevisions: [...(plan.approvedRevisions ?? []), archivedRevision],
        approvedSnapshot: undefined,
        approvalNote: "",
        returnComment: "",
      },
    );
  }

  const statusTone =
    plan.status === "approved"
      ? "success"
      : plan.status === "review"
        ? "warning"
        : plan.status === "returned"
          ? "danger"
          : "neutral";

  return (
    <div className="space-y-6 pb-12">
      <header className="flex flex-col justify-between gap-5 md:flex-row md:items-start">
        <div>
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-sky-700">
            <span className="h-2 w-2 rounded-full bg-sky-600" />
            {data.budget.branch}
          </div>
          <h1 className="text-3xl font-bold tracking-tight">ЕППК филиала · {data.rates.year}</h1>
          <p className="mt-2 max-w-3xl text-sm text-slate-600">
            Единый план обучения из согласованных ИПР. Стоимость включает обучение, поездки и СБА для каждого участника.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={statusTone}>
            {statusText[plan.status]} · редакция №{plan.revision ?? 1}
          </Badge>
          <Button variant="secondary" onClick={() => void exportExcel()}>
            <ArrowDownToLine className="h-4 w-4" />
            Скачать Excel
          </Button>
        </div>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-3 shadow-sm">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <UserRoundCog className="h-4 w-4 text-sky-700" />
          Рабочая роль
        </div>
        <div className="flex items-center gap-3">
          <select
            aria-label="Рабочая роль"
            className={INPUT + " w-auto min-w-48"}
            value={role}
            onChange={(event) => setRole(event.target.value as Role)}
          >
            <option value="manager">EX-менеджер</option>
            <option value="approver">Согласующий</option>
          </select>
          <span className="hidden text-xs text-slate-500 sm:inline">Переключение без авторизации</span>
        </div>
      </div>
      {!storageLoaded && (
        <p role="status" className="text-sm text-slate-500">
          Загружаю сохранённый план из SQLite…
        </p>
      )}

      {message && (
        <div
          role={message.tone === "error" ? "alert" : "status"}
          aria-live={message.tone === "error" ? "assertive" : "polite"}
          className={`fixed bottom-4 left-4 right-4 z-[60] mx-auto flex max-w-xl items-start justify-between gap-3 rounded-md border px-4 py-3 text-sm shadow-lg ${message.tone === "error" ? "border-rose-200 bg-rose-50 text-rose-900" : "border-emerald-200 bg-emerald-50 text-emerald-900"}`}
        >
          <span className="min-w-0 break-words">{message.text}</span>
          <button
            className="shrink-0 rounded p-1 hover:bg-black/5"
            aria-label="Закрыть уведомление"
            onClick={() => setMessage(null)}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {plan.status === "returned" && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 p-4">
          <div className="flex gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-700" />
            <div>
              <p className="font-semibold text-rose-900">План возвращён на доработку</p>
              <p className="mt-1 text-sm text-rose-800">Комментарий: {plan.returnComment}</p>
              {role === "manager" && (
                <Button
                  className="mt-3"
                  onClick={() =>
                    record("План возвращён в черновик для доработки", "reopen", { status: "draft", returnComment: "" })
                  }
                >
                  Вернуть в черновик
                </Button>
              )}
            </div>
          </div>
        </div>
      )}
      {plan.status === "review" && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
          <p className="font-semibold text-amber-900">План ожидает решения согласующего</p>
          {plan.approvalNote && (
            <p className="mt-1 text-sm text-amber-800">Пояснение по бюджету: {plan.approvalNote}</p>
          )}
          {role === "approver" && (
            <div className="mt-4 flex flex-wrap gap-2">
              <Button
                onClick={() =>
                  record("План утверждён", "approve", {
                    status: "approved",
                    approvedSnapshot: {
                      rates: data.rates,
                      travel: data.travel,
                      budget: data.budget,
                      capturedAt: new Date().toISOString(),
                      source: "approval",
                    },
                  })
                }
              >
                <BadgeCheck className="h-4 w-4" />
                Утвердить план
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  if (!returnComment.trim()) {
                    setMessage({ text: "Добавьте комментарий с причиной возврата.", tone: "error" });
                    return;
                  }
                  record(`План возвращён: ${returnComment.trim()}`, "return", {
                    status: "returned",
                    returnComment: returnComment.trim(),
                  });
                  setReturnComment("");
                }}
              >
                <AlertTriangle className="h-4 w-4" />
                Вернуть на доработку
              </Button>
              <input
                aria-label="Комментарий к возврату"
                className={INPUT + " min-w-56 flex-1"}
                placeholder="Комментарий обязателен для возврата"
                value={returnComment}
                onChange={(event) => setReturnComment(event.target.value)}
              />
            </div>
          )}
        </div>
      )}
      {plan.status === "approved" && role === "manager" && (
        <div className="flex flex-col gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-semibold text-emerald-950">Редакция №{plan.revision ?? 1} утверждена и сохранена</p>
            <p className="mt-1 text-sm text-emerald-800">
              Создайте новую редакцию для изменений. Эта утверждённая версия останется в архиве без изменений.
            </p>
          </div>
          <Button className="shrink-0" onClick={createNewRevision}>
            <CopyPlus className="h-4 w-4" />
            Создать новую редакцию
          </Button>
        </div>
      )}

      {(plan.approvedRevisions?.length ?? 0) > 0 && (
        <Card title="Архив утверждённых редакций" icon={<History className="h-5 w-5 text-sky-700" />}>
          <ul className="space-y-3">
            {[...(plan.approvedRevisions ?? [])].reverse().map((revision) => {
              const inputs = revision.calculationSnapshot;
              const revisionTotals = calculatePlan(
                revision.positions,
                revision.exclusions,
                inputs.rates,
                inputs.travel,
                inputs.budget,
              );
              return (
                <li
                  key={revision.revision}
                  className="flex flex-col gap-2 rounded-md border border-slate-200 p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <p className="font-semibold">Утверждённая редакция №{revision.revision}</p>
                    <p className="text-sm text-slate-600">
                      {new Date(revision.approvedAt).toLocaleString("ru-RU")} · {revision.positions.length} позиций ·{" "}
                      {revisionTotals.participants} участий · {money(revisionTotals.total)}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {inputs.source === "approval"
                        ? "Ставки и бюджет на дату утверждения"
                        : "Ставки и бюджет зафиксированы при создании следующей редакции"}
                    </p>
                  </div>
                  <Button variant="secondary" onClick={() => void exportApprovedRevision(revision)}>
                    <ArrowDownToLine className="h-4 w-4" />
                    Скачать Excel
                  </Button>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      <section aria-label="Сводка плана" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Итого по плану</p>
              <p className="mt-2 text-2xl font-bold tabular-nums">{money(totals.total)}</p>
            </div>
            <span className="rounded-md bg-sky-50 p-2 text-sky-700">
              <ClipboardList className="h-5 w-5" />
            </span>
          </div>
          <p className="mt-2 text-xs text-slate-500">
            {totals.participants} участий ·{" "}
            {
              plan.positions.filter(
                (position) => !plan.exclusions.some((item) => item.positionId === position.id && !item.employeeId),
              ).length
            }{" "}
            позиций
          </p>
        </Card>
        <BudgetCard category="pp" totals={totals} />
        <BudgetCard category="ap" totals={totals} />
        <Card>
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Структура расходов</p>
          <div className="mt-3 space-y-2 text-sm">
            <div className="flex justify-between">
              <span>Обучение</span>
              <span className="font-semibold tabular-nums">{money(totals.training)}</span>
            </div>
            <div className="flex justify-between">
              <span>Командировки</span>
              <span className="font-semibold tabular-nums">{money(totals.travel)}</span>
            </div>
            <div className="flex justify-between">
              <span>СБА</span>
              <span className="font-semibold tabular-nums">{money(totals.sba)}</span>
            </div>
          </div>
        </Card>
      </section>

      {plan.status === "draft" && overBudget && (
        <div className="flex gap-3 rounded-lg border border-rose-200 bg-rose-50 p-4 text-rose-900">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <p className="font-semibold">Превышен бюджет по одной или нескольким статьям</p>
            <p className="mt-1 text-sm">
              Отправка на согласование потребует пояснение. Суммы по ПП и АП показаны отдельно ниже.
            </p>
          </div>
        </div>
      )}
      {plan.status === "draft" && routeGaps.length > 0 && (
        <div role="alert" className="flex gap-3 rounded-lg border border-rose-200 bg-rose-50 p-4 text-rose-900">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
          <div>
            <p className="font-semibold">Не хватает маршрута для {routeCountLabel(routeGaps.length)}</p>
            <p className="mt-1 text-sm">
              Сверьте город работника и город курса со справочником маршрутов. Отправка на согласование заблокирована,
              пока не указан тариф проезда.
            </p>
          </div>
        </div>
      )}

      {canEdit && (
        <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-4 shadow-sm lg:flex-row lg:items-center lg:justify-between">
          <p className="max-w-2xl text-sm text-slate-600">
            Проверьте состав плана и распределение по статьям перед согласованием.
          </p>
          <div className="grid w-full gap-2 sm:grid-cols-2 lg:w-auto lg:grid-flow-col lg:grid-cols-none">
            <Button
              className="w-full justify-center whitespace-nowrap lg:w-auto"
              disabled={routeGaps.length > 0}
              onClick={() => {
                setApprovalNote("");
                setApprovalNoteError("");
                setApprovalOpen(true);
              }}
            >
              <Send className="h-4 w-4" />
              Отправить на согласование
            </Button>
            <Button
              className="w-full justify-center whitespace-nowrap lg:w-auto"
              variant="secondary"
              onClick={() => setShowAdd((value) => !value)}
            >
              <FilePlus2 className="h-4 w-4" />
              Добавить внешнее обучение
            </Button>
          </div>
        </div>
      )}

      {showAdd && canEdit && (
        <Card title="Новая позиция внешнего обучения" icon={<FilePlus2 className="h-5 w-5 text-sky-600" />}>
          <form className="space-y-5" onSubmit={addPosition}>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Field label="Название курса">
                <input required name="title" className={INPUT} placeholder="Например, Управление проектами" />
              </Field>
              <Field label="Город проведения">
                <select
                  required={manualFormat === "offline"}
                  disabled={manualFormat === "online"}
                  name="city"
                  className={`${INPUT} disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500`}
                  value={manualFormat === "online" ? "all-cities" : manualCity}
                  onChange={(event) => setManualCity(event.target.value)}
                >
                  {manualFormat === "online" ? (
                    <option value="all-cities">Все города</option>
                  ) : (
                    <>
                      <option value="">Выберите город</option>
                      {MANUAL_CITIES.map((city) => (
                        <option key={city} value={city}>
                          {city}
                        </option>
                      ))}
                    </>
                  )}
                </select>
              </Field>
              <Field label="Формат">
                <select
                  name="format"
                  className={INPUT}
                  value={manualFormat}
                  onChange={(event) => setManualFormat(event.target.value as "offline" | "online")}
                >
                  <option value="offline">Очно</option>
                  <option value="online">Онлайн</option>
                </select>
              </Field>
              <Field label="Месяц">
                <select name="month" className={INPUT}>
                  {MONTHS.map((month, index) => (
                    <option key={month} value={index + 1}>
                      {month}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Длительность, часов">
                <input
                  required
                  min="1"
                  max={MAX_MANUAL_HOURS}
                  type="number"
                  name="hours"
                  className={INPUT}
                  defaultValue="8"
                />
              </Field>
              <Field label="Стоимость на участника, ₸">
                <input
                  required
                  min="0"
                  max={MAX_MANUAL_PRICE}
                  type="number"
                  name="price"
                  className={INPUT}
                  defaultValue="0"
                />
              </Field>
              <Field label="Вид закупа">
                <select name="purchaseType" className={INPUT}>
                  {["КУ", "Закупка", "СБА", "С одного источника"].map((type) => (
                    <option key={type}>{type}</option>
                  ))}
                </select>
              </Field>
              <Field label="Обоснование добавления">
                <input required name="reason" className={INPUT} placeholder="Почему курс нужен филиалу" />
              </Field>
            </div>
            <fieldset>
              <legend className="mb-2 text-sm font-semibold text-slate-700">Участники</legend>
              <div className="grid max-h-56 gap-2 overflow-y-auto rounded-md border border-slate-200 p-3 sm:grid-cols-2 lg:grid-cols-3">
                {data.employees
                  .filter((employee) => employee.status === "active")
                  .map((employee) => (
                    <label key={employee.id} className="flex items-start gap-2 rounded p-2 text-sm hover:bg-slate-50">
                      <input type="checkbox" name="participants" value={employee.id} className="mt-1 accent-sky-600" />
                      <span>
                        {employee.fullName}
                        <span className="block text-xs text-slate-500">
                          {employee.id} · {employee.department} · {employee.city} ·{" "}
                          {categoryName(employee.staffCategory)}
                        </span>
                      </span>
                    </label>
                  ))}
              </div>
            </fieldset>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" type="button" onClick={() => setShowAdd(false)}>
                Отмена
              </Button>
              <Button type="submit">Добавить позицию</Button>
            </div>
          </form>
        </Card>
      )}

      <PlanPositionList
        positions={plan.positions}
        plan={plan}
        employees={data.employees}
        canEdit={canEdit}
        onExcludePosition={excludePosition}
        onExcludeParticipant={excludeParticipant}
      />

      <div className="grid items-start gap-6">
        <Card className="min-w-0" title="Сводка по статьям бюджета" icon={<Users className="h-5 w-5 text-sky-600" />}>
          <Table
            head={[
              { label: "Статья" },
              { label: "Обучение", align: "right" },
              { label: "Командировка", align: "right" },
              { label: "СБА", align: "right" },
              { label: "План", align: "right" },
              { label: "Бюджет", align: "right" },
              { label: "Отклонение", align: "right" },
            ]}
          >
            {(["pp", "ap"] as const).map((category) => {
              const row = totals.articles[category];
              const delta = row.total - totals.budgets[category];
              return (
                <tr key={category}>
                  <th className="px-4 py-3 text-left font-semibold">{categoryDescription(category)}</th>
                  <td className="px-4 py-3 text-right tabular-nums">{money(row.training)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{money(row.travel)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{money(row.sba)}</td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums">{money(row.total)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{money(totals.budgets[category])}</td>
                  <td className="px-4 py-3 text-right">
                    {delta > 0 ? (
                      <Badge tone="danger">+{money(delta)}</Badge>
                    ) : (
                      <Badge tone="success">−{money(Math.abs(delta))}</Badge>
                    )}
                  </td>
                </tr>
              );
            })}
          </Table>
          <p className="mt-3 flex items-center gap-2 text-xs text-slate-500">
            <CircleHelp className="h-4 w-4 shrink-0" />
            Суммы рассчитаны по каждому участнику; бюджет определяется его категорией персонала.
          </p>
        </Card>
        <Card className="min-w-0" title="Согласование и история" icon={<History className="h-5 w-5 text-sky-600" />}>
          <div className="mb-4 flex items-center gap-3">
            <span className="rounded-md bg-slate-100 p-2 text-slate-600">
              <Clock3 className="h-5 w-5" />
            </span>
            <div>
              <p className="text-sm font-semibold">{statusText[plan.status]}</p>
              <p className="text-xs text-slate-500">Текущий этап процесса</p>
            </div>
          </div>
          {plan.history.length ? (
            <div className="approval-history-scroll min-w-0">
              <ol className="approval-history-list max-h-72 space-y-0 overflow-y-auto">
                {plan.history.map((item) => (
                  <HistoryEntry key={item.id} item={item} />
                ))}
              </ol>
            </div>
          ) : (
            <p className="rounded-md bg-slate-50 p-4 text-sm text-slate-600">
              История появится после первого действия с планом.
            </p>
          )}
        </Card>
      </div>

      {plan.status === "approved" && (
        <div className="flex items-start gap-3 rounded-lg border border-slate-200 bg-white p-4 text-xs text-slate-600">
          <LockKeyhole className="h-4 w-4 shrink-0 text-slate-500" />
          <p>
            Утверждённая редакция доступна только для просмотра. EX-менеджер может создать следующую редакцию;
            предыдущие версии сохраняются в архиве. Изменения и история сохраняются автоматически.
          </p>
        </div>
      )}

      {seeded.missing.length > 0 && (
        <Card title="Позиции, не попавшие в план" icon={<AlertTriangle className="h-5 w-5 text-amber-600" />}>
          <p className="mb-2 text-xs text-slate-500">
            {seeded.missing.length} пропущено · {approvedActiveIdpCount} согласованных ИПР у действующих работников из{" "}
            {data.idps.length}
          </p>
          <p className="mb-3 text-sm text-slate-600">
            Курс отсутствует в каталоге. Добавьте его в справочник, чтобы включить в ЕППК.
          </p>
          <ul className="space-y-2 text-sm">
            {seeded.missing.map((item, index) => (
              <li
                key={`${item.idpId}-${index}`}
                className="flex flex-wrap justify-between gap-2 rounded bg-slate-50 px-3 py-2"
              >
                <span>
                  {employeeById.get(item.employeeId)?.fullName ?? item.employeeId} · курс {item.courseId}
                </span>
                <span className="text-slate-500">
                  ИПР {item.idpId} · {formatMonth(item.month)}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {approvalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 p-4"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setApprovalOpen(false);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="approval-title"
            className="w-full max-w-lg rounded-lg border border-slate-200 bg-white p-6 shadow-xl"
          >
            <h2 id="approval-title" className="text-xl font-semibold">
              Отправить план на согласование
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              Сумма ЕППК: <strong>{money(totals.total)}</strong>.{" "}
              {overBudget
                ? "Есть превышение бюджета — укажите пояснение для согласующего."
                : "Подтвердите передачу плана согласующему."}
            </p>
            {overBudget && (
              <div className="mt-4">
                <label htmlFor="approval-note" className="block text-sm font-semibold">
                  Пояснение
                  <textarea
                    id="approval-note"
                    aria-invalid={Boolean(approvalNoteError)}
                    aria-describedby={approvalNoteError ? "approval-note-error" : undefined}
                    className={`mt-1 min-h-24 w-full rounded-md border p-3 text-sm outline-none focus:ring-2 ${approvalNoteError ? "border-rose-400 focus:border-rose-400 focus:ring-rose-100" : "border-slate-200 focus:border-sky-400 focus:ring-sky-100"}`}
                    value={approvalNote}
                    onChange={(event) => {
                      setApprovalNote(event.target.value);
                      if (event.target.value.trim()) setApprovalNoteError("");
                    }}
                    placeholder="Причина превышения и ожидаемая польза для филиала"
                  />
                </label>
                {approvalNoteError && (
                  <p id="approval-note-error" role="alert" className="mt-1 text-sm text-rose-700">
                    {approvalNoteError}
                  </p>
                )}
              </div>
            )}
            <div className="mt-6 flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setApprovalOpen(false)}>
                Отмена
              </Button>
              <Button onClick={sendForApproval}>
                <Send className="h-4 w-4" />
                Передать план
              </Button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function BudgetCard({ category, totals }: { category: StaffCategory; totals: ReturnType<typeof calculatePlan> }) {
  const article = totals.articles[category];
  const exceeded = article.total > totals.budgets[category];
  const ratio = totals.budgets[category] ? Math.min((article.total / totals.budgets[category]) * 100, 100) : 0;
  return (
    <Card>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          Бюджет · {categoryName(category)}
        </p>
        <span className="whitespace-nowrap">
          <Badge tone={exceeded ? "danger" : "success"}>
            {exceeded ? `+${money(article.total - totals.budgets[category])}` : `из ${money(totals.budgets[category])}`}
          </Badge>
        </span>
      </div>
      <p className="mt-3 whitespace-nowrap text-2xl font-bold tabular-nums">{money(article.total)}</p>
      <div className="mt-4 h-2 overflow-hidden rounded-full bg-slate-100">
        <div
          className={`h-full rounded-full ${exceeded ? "bg-rose-500" : "bg-sky-600"}`}
          style={{ width: `${ratio}%` }}
        />
      </div>
      <p className="mt-2 text-xs text-slate-500">
        {categoryDescription(category)} ·{" "}
        {Math.round(totals.budgets[category] ? (article.total / totals.budgets[category]) * 100 : 0)}% лимита
      </p>
    </Card>
  );
}
