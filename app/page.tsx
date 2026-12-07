"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import ExcelJS from "exceljs";
import { formatPlanMoneyCells } from "@/lib/excel";
import { AlertTriangle, ArrowDownToLine, BadgeCheck, BookOpen, ChevronDown, CircleHelp, ClipboardList, Clock3, FilePlus2, History, LockKeyhole, Send, UserRoundCog, Users, X } from "lucide-react";
import { Badge, Button, Card, Field, INPUT, MONTHS, money, Table } from "@/components/ui";
import { data } from "@/lib/data";
import { activeParticipants, buildInitialPlan, calculateParticipant, calculatePlan, emptyPlan, formatMonth, isOverBudget, normalizeExternalName, type PlanPosition, type PlanState } from "@/lib/plan";
import type { StaffCategory } from "@/lib/types";

const seeded = buildInitialPlan(data.employees, data.courses, data.idps);
const categoryName = (category: StaffCategory) => category === "pp" ? "ПП" : "АП";
const categoryDescription = (category: StaffCategory) => category === "pp" ? "Производственный персонал" : "Административный персонал";
const statusText: Record<PlanState["status"], string> = { draft: "Черновик", review: "На согласовании", approved: "Утверждён", returned: "Возвращён на доработку" };
type Role = "manager" | "approver";

function HistoryEntry({ item }: { item: PlanState["history"][number] }) {
  return <li className="relative border-l border-slate-200 pb-5 pl-5 last:pb-0"><span className="absolute -left-[5px] top-1 h-2 w-2 rounded-full bg-sky-500" /><p className="text-sm font-medium text-slate-800">{item.text}</p><p className="mt-1 text-xs text-slate-500">{item.by} · {new Date(item.at).toLocaleString("ru-RU")}</p></li>;
}

export default function Home() {
  const [saved, setSaved] = useState<PlanState | null>(null);
  const [storageLoaded, setStorageLoaded] = useState(false);
  const saveQueue = useRef(Promise.resolve());
  const [role, setRole] = useState<Role>("manager");
  const [monthFilter, setMonthFilter] = useState("all");
  const [academyFilter, setAcademyFilter] = useState("all");
  const [departmentFilter, setDepartmentFilter] = useState("all");
  const [showAdd, setShowAdd] = useState(false);
  const [manualFormat, setManualFormat] = useState<"offline" | "online">("offline");
  const [approvalOpen, setApprovalOpen] = useState(false);
  const [approvalNote, setApprovalNote] = useState("");
  const [returnComment, setReturnComment] = useState("");
  const [message, setMessage] = useState("");
  const initial = useMemo(() => ({ ...emptyPlan(), positions: seeded.positions }), []);
  const plan = saved ?? initial;
  const canEdit = storageLoaded && plan.status === "draft" && role === "manager";
  const employeeById = useMemo(() => new Map(data.employees.map((employee) => [employee.id, employee])), []);
  const totals = useMemo(() => calculatePlan(plan.positions, plan.exclusions, data.rates, data.travel, data.budget), [plan]);
  const overBudget = isOverBudget(totals);
  const routeGaps = plan.positions.flatMap((position) => {
    if (plan.exclusions.some((item) => item.positionId === position.id && !item.employeeId)) return [];
    return activeParticipants(position, plan.exclusions).flatMap((person) => {
      const cost = calculateParticipant(position, person, data.rates, data.travel);
      return cost.routeMissing ? [{ position, person }] : [];
    });
  });
  const filteredPositions = plan.positions.filter((position) => {
    const employees = activeParticipants(position, plan.exclusions).map((person) => employeeById.get(person.employeeId)).filter(Boolean);
    return (monthFilter === "all" || position.month === Number(monthFilter)) &&
      (academyFilter === "all" || position.academy === academyFilter) &&
      (departmentFilter === "all" || employees.some((employee) => employee?.department === departmentFilter));
  });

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
        setMessage("SQLite недоступна: показан исходный план. Проверьте сервер и путь к базе.");
      });
    return () => { active = false; };
  }, [initial]);

  useEffect(() => {
    if (!storageLoaded || !saved) return;
    const snapshot = JSON.stringify(saved);
    saveQueue.current = saveQueue.current.then(async () => {
      const response = await fetch("/api/plan", { method: "PUT", headers: { "Content-Type": "application/json" }, body: snapshot });
      if (!response.ok) throw new Error("SQLite write failed");
    }).catch(() => setMessage("Не удалось сохранить изменения в SQLite. Проверьте сервер и путь к базе."));
  }, [saved, storageLoaded]);

  function record(text: string, type: string, next: Partial<PlanState> = {}) {
    const event = { id: crypto.randomUUID(), type, text, by: role === "manager" ? "EX-менеджер" : "Согласующий", at: new Date().toISOString() };
    setSaved({ ...plan, ...next, history: [event, ...plan.history] });
    setMessage(text);
  }

  function excludePosition(position: PlanPosition, reason: string) {
    if (!reason.trim()) { setMessage("Укажите причину исключения позиции."); return; }
    record(`Исключена позиция «${position.title}» · ${reason.trim()}`, "exclude-position", { exclusions: [...plan.exclusions, { positionId: position.id, reason: reason.trim(), at: new Date().toISOString(), by: "EX-менеджер" }] });
  }

  function excludeParticipant(position: PlanPosition, employeeId: string, reason: string) {
    if (!reason.trim()) { setMessage("Укажите причину исключения участника."); return; }
    const employee = employeeById.get(employeeId);
    record(`${employee?.fullName ?? employeeId} исключён из «${position.title}» · ${reason.trim()}`, "exclude-participant", { exclusions: [...plan.exclusions, { positionId: position.id, employeeId, reason: reason.trim(), at: new Date().toISOString(), by: "EX-менеджер" }] });
  }

  function addPosition(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canEdit) return;
    const form = new FormData(event.currentTarget);
    const title = String(form.get("title") ?? "").trim();
    const reason = String(form.get("reason") ?? "").trim();
    const city = String(form.get("city") ?? "").trim();
    const participantIds = form.getAll("participants").map(String);
    const format = String(form.get("format")) as "offline" | "online";
    if (!title || !reason || (format === "offline" && !city) || participantIds.length === 0) { setMessage("Заполните обязательные поля, укажите город для очного курса, причину и выберите хотя бы одного участника."); return; }
    const position: PlanPosition = {
      id: `manual-${crypto.randomUUID()}`, title, academy: "Внешнее обучение", provider: "external",
      format, hours: Number(form.get("hours")),
      pricePerParticipant: Number(form.get("price")), city: format === "online" ? null : city,
      purchaseType: String(form.get("purchaseType")), month: Number(form.get("month")), manual: true,
      participants: participantIds.flatMap((id) => { const employee = employeeById.get(id); return employee ? [{ employeeId: employee.id, category: employee.staffCategory, city: employee.city }] : []; }),
    };
    const matching = plan.positions.find((item) => !item.courseId && item.month === position.month && normalizeExternalName(item.title) === normalizeExternalName(position.title) && normalizeExternalName(item.city ?? "") === normalizeExternalName(position.city ?? ""));
    if (matching && (matching.format !== position.format || matching.hours !== position.hours || matching.pricePerParticipant !== position.pricePerParticipant || matching.purchaseType !== position.purchaseType)) {
      setMessage(`Позиция «${matching.title}» уже есть в этом месяце, но у неё другие формат, часы, цена или вид закупа. Измените параметры или месяц, чтобы не потерять введённые условия.`);
      return;
    }
    const positions = matching
      ? plan.positions.map((item) => item.id !== matching.id ? item : { ...item, participants: [...item.participants, ...position.participants.filter((person) => !item.participants.some((existing) => existing.employeeId === person.employeeId))] })
      : [...plan.positions, position];
    record(matching ? `Участники добавлены в «${matching.title}» · ${reason}` : `Добавлена позиция «${title}» с ${position.participants.length} участниками · ${reason}`, "add-position", { positions: positions.sort((a, b) => a.month - b.month || a.title.localeCompare(b.title, "ru")) });
    setShowAdd(false);
  }

  function sendForApproval() {
    if (routeGaps.length) { setMessage("Не найден маршрут для командировки. Проверьте города и travel.json перед отправкой."); return; }
    if (!overBudget) { record("План отправлен на согласование", "submit", { status: "review", approvalNote: "" }); setApprovalOpen(false); return; }
    if (!approvalNote.trim()) { setMessage("План превышает бюджет. Добавьте пояснение для согласующего."); return; }
    record(`План отправлен с пояснением: ${approvalNote.trim()}`, "submit", { status: "review", approvalNote: approvalNote.trim() });
    setApprovalOpen(false);
  }

  async function exportExcel() {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = "KTCU LMS";
    workbook.created = new Date();
    const sheet = workbook.addWorksheet("ЕППК 2027", { views: [{ state: "frozen", ySplit: 1 }] });
    sheet.columns = [
      { header: "Курс", key: "title", width: 40 }, { header: "Академия", key: "academy", width: 28 },
      { header: "Формат", key: "format", width: 14 }, { header: "Город", key: "city", width: 16 },
      { header: "Месяц", key: "month", width: 16 }, { header: "Участники", key: "participants", width: 14 },
      { header: "Обучение, ₸", key: "training", width: 18 }, { header: "Командировка, ₸", key: "travel", width: 20 },
      { header: "СБА, ₸", key: "sba", width: 14 }, { header: "Итого, ₸", key: "total", width: 18 },
    ];
    const visible = plan.positions.filter((position) => !plan.exclusions.some((item) => item.positionId === position.id && !item.employeeId));
    for (const position of visible) {
      const members = activeParticipants(position, plan.exclusions);
      if (!members.length) continue;
      const values = members.map((person) => calculateParticipant(position, person, data.rates, data.travel));
      sheet.addRow({ title: position.title, academy: position.academy, format: position.format === "online" ? "Онлайн" : "Очно", city: position.city ?? "—", month: formatMonth(position.month), participants: members.length, training: values.reduce((sum, cost) => sum + cost.training, 0), travel: values.reduce((sum, cost) => sum + cost.travel, 0), sba: values.reduce((sum, cost) => sum + cost.sba, 0), total: values.reduce((sum, cost) => sum + cost.total, 0) });
      for (const person of members) {
        const employee = employeeById.get(person.employeeId);
        const cost = calculateParticipant(position, person, data.rates, data.travel);
        sheet.addRow({ title: `  ${employee?.fullName ?? person.employeeId} · ${categoryName(person.category)}${cost.routeMissing ? " · НЕТ МАРШРУТА" : ""}`, academy: employee?.department ?? "", format: "Участник", city: employee?.city ?? "", month: "", participants: 1, training: cost.training, travel: cost.travel, sba: cost.sba, total: cost.total });
      }
    }
    sheet.addRow({});
    sheet.addRow(["Итоги по статьям", "Категория", "Лимит, ₸", "Обучение, ₸", "Командировка, ₸", "СБА, ₸", "Итого, ₸", "Остаток / превышение, ₸"]);
    for (const category of ["pp", "ap"] as const) { const article = totals.articles[category]; sheet.addRow(["", categoryName(category), totals.budgets[category], article.training, article.travel, article.sba, article.total, totals.budgets[category] - article.total]); }
    sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
    sheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0D2742" } };
    formatPlanMoneyCells(sheet);
    const buffer = await workbook.xlsx.writeBuffer();
    const url = URL.createObjectURL(new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    const link = document.createElement("a"); link.href = url; link.download = `ЕППК_${data.rates.year}_${plan.status === "approved" ? "утвержденный" : "текущий"}.xlsx`; link.click(); URL.revokeObjectURL(url);
  }

  const statusTone = plan.status === "approved" ? "success" : plan.status === "review" ? "warning" : plan.status === "returned" ? "danger" : "neutral";

  return (
    <div className="space-y-6 pb-12">
      <header className="flex flex-col justify-between gap-5 md:flex-row md:items-start">
        <div><div className="mb-2 flex items-center gap-2 text-sm font-semibold text-sky-700"><span className="h-2 w-2 rounded-full bg-sky-600" />{data.budget.branch}</div>
          <h1 className="text-3xl font-bold tracking-tight">ЕППК филиала · {data.rates.year}</h1>
          <p className="mt-2 max-w-3xl text-sm text-slate-600">Единый план обучения из согласованных ИПР. Стоимость включает обучение, поездки и СБА для каждого участника.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={statusTone}>{statusText[plan.status]}</Badge>
          <Button variant="secondary" onClick={() => void exportExcel()}><ArrowDownToLine className="h-4 w-4" />Скачать Excel</Button>
        </div>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white p-3 shadow-sm">
        <div className="flex items-center gap-2 text-sm font-semibold"><UserRoundCog className="h-4 w-4 text-sky-700" />Рабочая роль</div>
        <div className="flex items-center gap-3"><select aria-label="Рабочая роль" className={INPUT + " w-auto min-w-48"} value={role} onChange={(event) => setRole(event.target.value as Role)}><option value="manager">EX-менеджер</option><option value="approver">Согласующий</option></select><span className="hidden text-xs text-slate-500 sm:inline">Переключение без авторизации</span></div>
      </div>
      {!storageLoaded && <p role="status" className="text-sm text-slate-500">Загружаю сохранённый план из SQLite…</p>}

      {message && <div role="status" className="flex items-center justify-between gap-3 rounded-md border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900"><span>{message}</span><button className="rounded p-1 hover:bg-sky-100" aria-label="Закрыть уведомление" onClick={() => setMessage("")}><X className="h-4 w-4" /></button></div>}

      {plan.status === "returned" && <div className="rounded-lg border border-rose-200 bg-rose-50 p-4"><div className="flex gap-3"><AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-700" /><div><p className="font-semibold text-rose-900">План возвращён на доработку</p><p className="mt-1 text-sm text-rose-800">Комментарий: {plan.returnComment}</p>{role === "manager" && <Button className="mt-3" onClick={() => record("План возвращён в черновик для доработки", "reopen", { status: "draft", returnComment: "" })}>Вернуть в черновик</Button>}</div></div></div>}
      {plan.status === "review" && <div className="rounded-lg border border-amber-200 bg-amber-50 p-4"><p className="font-semibold text-amber-900">План ожидает решения согласующего</p>{plan.approvalNote && <p className="mt-1 text-sm text-amber-800">Пояснение по бюджету: {plan.approvalNote}</p>}{role === "approver" && <div className="mt-4 flex flex-wrap gap-2"><Button onClick={() => record("План утверждён", "approve", { status: "approved" })}><BadgeCheck className="h-4 w-4" />Утвердить план</Button><Button variant="danger" onClick={() => { if (!returnComment.trim()) { setMessage("Добавьте комментарий с причиной возврата."); return; } record(`План возвращён: ${returnComment.trim()}`, "return", { status: "returned", returnComment: returnComment.trim() }); setReturnComment(""); }}><AlertTriangle className="h-4 w-4" />Вернуть на доработку</Button><input aria-label="Комментарий к возврату" className={INPUT + " min-w-56 flex-1"} placeholder="Комментарий обязателен для возврата" value={returnComment} onChange={(event) => setReturnComment(event.target.value)} /></div>}</div>}

      <section aria-label="Сводка плана" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card><div className="flex items-start justify-between"><div><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Итого по плану</p><p className="mt-2 text-2xl font-bold tabular-nums">{money(totals.total)}</p></div><span className="rounded-md bg-sky-50 p-2 text-sky-700"><ClipboardList className="h-5 w-5" /></span></div><p className="mt-2 text-xs text-slate-500">{totals.participants} участий · {plan.positions.filter((position) => !plan.exclusions.some((item) => item.positionId === position.id && !item.employeeId)).length} позиций</p></Card>
        <BudgetCard category="pp" totals={totals} />
        <BudgetCard category="ap" totals={totals} />
        <Card><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Структура расходов</p><div className="mt-3 space-y-2 text-sm"><div className="flex justify-between"><span>Обучение</span><span className="font-semibold tabular-nums">{money(totals.training)}</span></div><div className="flex justify-between"><span>Командировки</span><span className="font-semibold tabular-nums">{money(totals.travel)}</span></div><div className="flex justify-between"><span>СБА</span><span className="font-semibold tabular-nums">{money(totals.sba)}</span></div></div></Card>
      </section>

      {overBudget && <div className="flex gap-3 rounded-lg border border-rose-200 bg-rose-50 p-4 text-rose-900"><AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" /><div><p className="font-semibold">Превышен бюджет по одной или нескольким статьям</p><p className="mt-1 text-sm">Отправка на согласование потребует пояснение. Суммы по ПП и АП показаны отдельно ниже.</p></div></div>}
      {routeGaps.length > 0 && <div role="alert" className="flex gap-3 rounded-lg border border-rose-200 bg-rose-50 p-4 text-rose-900"><AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" /><div><p className="font-semibold">Не хватает маршрута для {routeGaps.length} поездок</p><p className="mt-1 text-sm">Сверьте город работника и город курса со справочником travel.json. Отправка на согласование заблокирована, пока не указан тариф проезда.</p></div></div>}

      {canEdit && <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between"><p className="max-w-2xl text-sm text-slate-600">Проверьте состав плана и распределение по статьям перед согласованием.</p><div className="grid w-full gap-2 sm:w-auto sm:grid-flow-col"><Button className="w-full justify-center sm:w-auto" disabled={routeGaps.length > 0} onClick={() => { setApprovalNote(""); setApprovalOpen(true); }}><Send className="h-4 w-4" />Отправить на согласование</Button><Button className="w-full justify-center sm:w-auto" variant="secondary" onClick={() => setShowAdd((value) => !value)}><FilePlus2 className="h-4 w-4" />Добавить внешнее обучение</Button></div></div>}

      {showAdd && canEdit && <Card title="Новая позиция внешнего обучения" icon={<FilePlus2 className="h-5 w-5 text-sky-600" />}>
        <form className="space-y-5" onSubmit={addPosition}>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"><Field label="Название курса"><input required name="title" className={INPUT} placeholder="Например, Управление проектами" /></Field><Field label="Город проведения"><input required={manualFormat === "offline"} name="city" className={INPUT} placeholder="Нужно для очного курса" /></Field><Field label="Формат"><select name="format" className={INPUT} value={manualFormat} onChange={(event) => setManualFormat(event.target.value as "offline" | "online")}><option value="offline">Очно</option><option value="online">Онлайн</option></select></Field><Field label="Месяц"><select name="month" className={INPUT}>{MONTHS.map((month, index) => <option key={month} value={index + 1}>{month}</option>)}</select></Field><Field label="Длительность, часов"><input required min="1" type="number" name="hours" className={INPUT} defaultValue="8" /></Field><Field label="Стоимость на участника, ₸"><input required min="0" type="number" name="price" className={INPUT} defaultValue="0" /></Field><Field label="Вид закупа"><select name="purchaseType" className={INPUT}>{["КУ", "Закупка", "СБА", "С одного источника"].map((type) => <option key={type}>{type}</option>)}</select></Field><Field label="Обоснование добавления"><input required name="reason" className={INPUT} placeholder="Почему курс нужен филиалу" /></Field></div>
          <fieldset><legend className="mb-2 text-sm font-semibold text-slate-700">Участники</legend><div className="grid max-h-56 gap-2 overflow-y-auto rounded-md border border-slate-200 p-3 sm:grid-cols-2 lg:grid-cols-3">{data.employees.filter((employee) => employee.status === "active").map((employee) => <label key={employee.id} className="flex items-start gap-2 rounded p-2 text-sm hover:bg-slate-50"><input type="checkbox" name="participants" value={employee.id} className="mt-1 accent-sky-600" /><span>{employee.fullName}<span className="block text-xs text-slate-500">{employee.id} · {employee.department} · {employee.city} · {categoryName(employee.staffCategory)}</span></span></label>)}</div></fieldset>
          <div className="flex justify-end gap-2"><Button variant="secondary" type="button" onClick={() => setShowAdd(false)}>Отмена</Button><Button type="submit">Добавить позицию</Button></div>
        </form>
      </Card>}

      <Card title="Позиции единого плана" icon={<BookOpen className="h-5 w-5 text-sky-600" />}>
        <div className="mb-4 flex flex-wrap gap-2"><select aria-label="Фильтр по месяцу" className={INPUT.replace("w-full", "w-auto")} value={monthFilter} onChange={(event) => setMonthFilter(event.target.value)}><option value="all">Все месяцы</option>{MONTHS.map((month, index) => <option key={month} value={index + 1}>{month}</option>)}</select><select aria-label="Фильтр по академии" className={INPUT.replace("w-full", "w-auto max-w-64")} value={academyFilter} onChange={(event) => setAcademyFilter(event.target.value)}><option value="all">Все академии</option>{[...new Set(plan.positions.map((position) => position.academy))].sort().map((academy) => <option key={academy}>{academy}</option>)}</select><select aria-label="Фильтр по подразделению" className={INPUT.replace("w-full", "w-auto max-w-64")} value={departmentFilter} onChange={(event) => setDepartmentFilter(event.target.value)}><option value="all">Все подразделения</option>{[...new Set(data.employees.map((employee) => employee.department))].sort().map((department) => <option key={department}>{department}</option>)}</select><span className="ml-auto self-center text-xs text-slate-500">Показано: {filteredPositions.length} из {plan.positions.length}</span></div>
        <Table head={[{ label: "Курс и академия" }, { label: "Формат / город" }, { label: "Месяц" }, { label: "Участники", align: "right" }, { label: "Обучение", align: "right" }, { label: "Командировка", align: "right" }, { label: "СБА", align: "right" }, { label: "Итого", align: "right" }]}>
          {filteredPositions.length === 0 ? <tr><td colSpan={8} className="px-4 py-12 text-center text-sm text-slate-500">По выбранным фильтрам позиций нет.</td></tr> : filteredPositions.map((position) => <PositionRow key={position.id} position={position} plan={plan} canEdit={canEdit} employeeById={employeeById} onExcludePosition={excludePosition} onExcludeParticipant={excludeParticipant} />)}
        </Table>
      </Card>

      <div className="grid gap-6 lg:grid-cols-[1.2fr_.8fr]">
        <Card title="Сводка по статьям бюджета" icon={<Users className="h-5 w-5 text-sky-600" />}>
          <Table head={[{ label: "Статья" }, { label: "Обучение", align: "right" }, { label: "Командировка", align: "right" }, { label: "СБА", align: "right" }, { label: "План", align: "right" }, { label: "Бюджет", align: "right" }, { label: "Отклонение", align: "right" }]}>
            {(["pp", "ap"] as const).map((category) => { const row = totals.articles[category]; const delta = row.total - totals.budgets[category]; return <tr key={category}><th className="px-4 py-3 text-left font-semibold">{categoryDescription(category)}</th><td className="px-4 py-3 text-right tabular-nums">{money(row.training)}</td><td className="px-4 py-3 text-right tabular-nums">{money(row.travel)}</td><td className="px-4 py-3 text-right tabular-nums">{money(row.sba)}</td><td className="px-4 py-3 text-right font-semibold tabular-nums">{money(row.total)}</td><td className="px-4 py-3 text-right tabular-nums">{money(totals.budgets[category])}</td><td className="px-4 py-3 text-right">{delta > 0 ? <Badge tone="danger">+{money(delta)}</Badge> : <Badge tone="success">−{money(Math.abs(delta))}</Badge>}</td></tr>; })}
          </Table>
          <p className="mt-3 flex items-center gap-2 text-xs text-slate-500"><CircleHelp className="h-4 w-4 shrink-0" />Суммы рассчитаны по каждому участнику; бюджет определяется его категорией персонала.</p>
        </Card>
        <Card title="Согласование и история" icon={<History className="h-5 w-5 text-sky-600" />}>
          <div className="mb-4 flex items-center gap-3"><span className="rounded-md bg-slate-100 p-2 text-slate-600"><Clock3 className="h-5 w-5" /></span><div><p className="text-sm font-semibold">{statusText[plan.status]}</p><p className="text-xs text-slate-500">Текущий этап процесса</p></div></div>
          {plan.history.length ? <ol className="max-h-72 space-y-0 overflow-y-auto">{plan.history.map((item) => <HistoryEntry key={item.id} item={item} />)}</ol> : <p className="rounded-md bg-slate-50 p-4 text-sm text-slate-600">История появится после первого действия с планом.</p>}
        </Card>
      </div>

      <div className="flex flex-wrap items-start gap-3 rounded-lg border border-slate-200 bg-white p-4 text-xs text-slate-600"><LockKeyhole className="h-4 w-4 shrink-0 text-slate-500" /><p>Утверждённый план доступен только для просмотра. Изменения и история хранятся в SQLite на сервере; исходные ИПР и справочники не меняются.</p><span className="ml-auto">{seeded.missing.length} пропущено · {data.idps.filter((idp) => idp.status === "approved").length} согласованных ИПР</span></div>

      {seeded.missing.length > 0 && <Card title="Позиции, не попавшие в план" icon={<AlertTriangle className="h-5 w-5 text-amber-600" />}><p className="mb-3 text-sm text-slate-600">Курс отсутствует в каталоге. Добавьте его в справочник, чтобы включить в ЕППК.</p><ul className="space-y-2 text-sm">{seeded.missing.map((item, index) => <li key={`${item.idpId}-${index}`} className="flex flex-wrap justify-between gap-2 rounded bg-slate-50 px-3 py-2"><span>{employeeById.get(item.employeeId)?.fullName ?? item.employeeId} · курс {item.courseId}</span><span className="text-slate-500">ИПР {item.idpId} · {formatMonth(item.month)}</span></li>)}</ul></Card>}

      {approvalOpen && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setApprovalOpen(false); }}><section role="dialog" aria-modal="true" aria-labelledby="approval-title" className="w-full max-w-lg rounded-lg border border-slate-200 bg-white p-6 shadow-xl"><h2 id="approval-title" className="text-xl font-semibold">Отправить план на согласование</h2><p className="mt-2 text-sm text-slate-600">Сумма ЕППК: <strong>{money(totals.total)}</strong>. {overBudget ? "Есть превышение бюджета — укажите пояснение для согласующего." : "Подтвердите передачу плана согласующему."}</p>{overBudget && <label className="mt-4 block text-sm font-semibold">Пояснение<textarea className="mt-1 min-h-24 w-full rounded-md border border-slate-200 p-3 text-sm outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-100" value={approvalNote} onChange={(event) => setApprovalNote(event.target.value)} placeholder="Причина превышения и ожидаемая польза для филиала" /></label>}<div className="mt-6 flex justify-end gap-2"><Button variant="secondary" onClick={() => setApprovalOpen(false)}>Отмена</Button><Button onClick={sendForApproval}><Send className="h-4 w-4" />Передать план</Button></div></section></div>}
    </div>
  );
}

function BudgetCard({ category, totals }: { category: StaffCategory; totals: ReturnType<typeof calculatePlan> }) {
  const article = totals.articles[category];
  const exceeded = article.total > totals.budgets[category];
  const ratio = totals.budgets[category] ? Math.min(article.total / totals.budgets[category] * 100, 100) : 0;
  return <Card><div className="flex items-center justify-between gap-2"><p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Бюджет · {categoryName(category)}</p><span className="whitespace-nowrap"><Badge tone={exceeded ? "danger" : "success"}>{exceeded ? `+${money(article.total - totals.budgets[category])}` : `из ${money(totals.budgets[category])}`}</Badge></span></div><p className="mt-3 whitespace-nowrap text-2xl font-bold tabular-nums">{money(article.total)}</p><div className="mt-4 h-2 overflow-hidden rounded-full bg-slate-100"><div className={`h-full rounded-full ${exceeded ? "bg-rose-500" : "bg-sky-600"}`} style={{ width: `${ratio}%` }} /></div><p className="mt-2 text-xs text-slate-500">{categoryDescription(category)} · {Math.round(totals.budgets[category] ? article.total / totals.budgets[category] * 100 : 0)}% лимита</p></Card>;
}

function PositionRow({ position, plan, canEdit, employeeById, onExcludePosition, onExcludeParticipant }: { position: PlanPosition; plan: PlanState; canEdit: boolean; employeeById: Map<string, (typeof data.employees)[number]>; onExcludePosition: (position: PlanPosition, reason: string) => void; onExcludeParticipant: (position: PlanPosition, employeeId: string, reason: string) => void }) {
  const positionExcluded = plan.exclusions.some((item) => item.positionId === position.id && !item.employeeId);
  const participants = positionExcluded ? [] : activeParticipants(position, plan.exclusions);
  const costs = participants.map((participant) => calculateParticipant(position, participant, data.rates, data.travel));
  const sum = (key: "training" | "travel" | "sba" | "total") => costs.reduce((total, cost) => total + cost[key], 0);
  const [excludeReason, setExcludeReason] = useState("");
  const [participantReasons, setParticipantReasons] = useState<Record<string, string>>({});
  return <>
    <tr className={`align-top transition-colors hover:bg-slate-50/70 ${positionExcluded ? "opacity-55" : ""}`}><td className="min-w-64 px-4 py-3"><p className="font-semibold text-slate-900">{position.title}{position.manual && <span className="ml-2 rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-sky-700">Добавлено вручную</span>}{positionExcluded && <span className="ml-2 rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">Исключена</span>}</p><p className="mt-1 text-xs text-slate-500">{position.academy} · {position.hours} ч. · {position.purchaseType}</p></td><td className="px-4 py-3 text-sm"><span>{position.format === "online" ? "Онлайн" : "Очно"}</span><span className="mt-1 block text-xs text-slate-500">{position.city ?? "Все города"}</span></td><td className="whitespace-nowrap px-4 py-3 text-sm capitalize">{formatMonth(position.month)}</td><td className="px-4 py-3 text-right tabular-nums">{participants.length}</td><td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{money(sum("training"))}</td><td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{money(sum("travel"))}</td><td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{money(sum("sba"))}</td><td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums">{money(sum("total"))}</td></tr>
    <tr className="bg-slate-50/70"><td colSpan={8} className="px-4 py-2"><details className="group"><summary className="flex cursor-pointer list-none items-center gap-2 rounded px-1 py-1 text-xs font-semibold text-sky-800 transition-colors hover:bg-sky-50"><ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" />{positionExcluded ? "Позиция исключена" : `Участники и расчёт · ${participants.length}`}</summary>{positionExcluded ? <p className="mt-2 text-sm text-slate-600">Причина: {plan.exclusions.find((item) => item.positionId === position.id && !item.employeeId)?.reason}</p> : <div className="mt-3 grid gap-2">{participants.map((participant, index) => { const employee = employeeById.get(participant.employeeId); const cost = costs[index]; return <div key={participant.employeeId} className="flex flex-col gap-2 rounded-md border border-slate-200 bg-white p-3 sm:flex-row sm:items-center sm:justify-between"><div><p className="text-sm font-semibold">{employee?.fullName ?? participant.employeeId}<span className="ml-2 text-xs font-normal text-slate-500">{participant.employeeId} · {categoryName(participant.category)} · {employee?.city}</span></p><p className="mt-1 text-xs text-slate-600">Обучение {money(cost.training)} + поездка {money(cost.travel)} + СБА {money(cost.sba)} = <strong>{money(cost.total)}</strong></p></div>{canEdit && <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); onExcludeParticipant(position, participant.employeeId, participantReasons[participant.employeeId] ?? ""); }}><input aria-label={`Причина исключения: ${employee?.fullName}`} className={INPUT + " h-9 min-w-48"} placeholder="Причина исключения" value={participantReasons[participant.employeeId] ?? ""} onChange={(event) => setParticipantReasons({ ...participantReasons, [participant.employeeId]: event.target.value })} /><Button type="submit" variant="danger" className="h-10 px-3">Исключить</Button></form>}</div>; })}</div>}{canEdit && !positionExcluded && <form className="mt-3 flex flex-col gap-2 border-t border-slate-200 pt-3 sm:flex-row" onSubmit={(event) => { event.preventDefault(); onExcludePosition(position, excludeReason); }}><input aria-label="Причина исключения позиции" className={INPUT + " h-9 flex-1"} placeholder="Причина исключения всей позиции" value={excludeReason} onChange={(event) => setExcludeReason(event.target.value)} /><Button type="submit" variant="danger" className="h-10"><X className="h-4 w-4" />Исключить позицию</Button></form>}</details></td></tr>
  </>;
}
