import ExcelJS from "exceljs";
import type { Employee, Rates, Route } from "@/lib/types";
import { activeParticipants, calculateParticipant, formatMonth, type PlanState, type PlanTotals } from "@/lib/plan";
import { formatPlanMoneyCells } from "@/lib/excel";

const categoryName = (category: "pp" | "ap") => (category === "pp" ? "ПП" : "АП");

export function createPlanWorkbook(
  plan: PlanState,
  employees: Employee[],
  rates: Rates,
  routes: Route[],
  totals: PlanTotals,
) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "KTCU LMS";
  workbook.created = new Date();
  const employeeById = new Map(employees.map((employee) => [employee.id, employee]));

  const positionsSheet = workbook.addWorksheet("Позиции", { views: [{ state: "frozen", ySplit: 1 }] });
  positionsSheet.columns = [
    { header: "Курс", key: "title", width: 48 },
    { header: "Академия", key: "academy", width: 32 },
    { header: "Формат", key: "format", width: 14 },
    { header: "Город", key: "city", width: 18 },
    { header: "Месяц", key: "month", width: 14 },
    { header: "Участники", key: "participants", width: 14 },
    { header: "Обучение, ₸", key: "training", width: 18 },
    { header: "Командировка, ₸", key: "travel", width: 20 },
    { header: "СБА, ₸", key: "sba", width: 14 },
    { header: "Итого, ₸", key: "total", width: 18 },
  ];

  const participantsSheet = workbook.addWorksheet("Участники", { views: [{ state: "frozen", ySplit: 1 }] });
  participantsSheet.columns = [
    { header: "Позиция", key: "position", width: 48 },
    { header: "Академия", key: "academy", width: 32 },
    { header: "Формат", key: "format", width: 14 },
    { header: "Город курса", key: "courseCity", width: 18 },
    { header: "Месяц", key: "month", width: 14 },
    { header: "ID участника", key: "employeeId", width: 16 },
    { header: "ФИО", key: "employee", width: 28 },
    { header: "Статья", key: "category", width: 12 },
    { header: "Подразделение", key: "department", width: 34 },
    { header: "Город участника", key: "employeeCity", width: 20 },
    { header: "Обучение, ₸", key: "training", width: 18 },
    { header: "Командировка, ₸", key: "travel", width: 20 },
    { header: "СБА, ₸", key: "sba", width: 14 },
    { header: "Итого, ₸", key: "total", width: 18 },
  ];

  for (const position of plan.positions) {
    if (plan.exclusions.some((item) => item.positionId === position.id && !item.employeeId)) continue;
    const participants = activeParticipants(position, plan.exclusions);
    if (!participants.length) continue;
    const costs = participants.map((person) => calculateParticipant(position, person, rates, routes));
    const positionTotals = costs.reduce(
      (sum, cost) => ({
        training: sum.training + cost.training,
        travel: sum.travel + cost.travel,
        sba: sum.sba + cost.sba,
        total: sum.total + cost.total,
      }),
      { training: 0, travel: 0, sba: 0, total: 0 },
    );
    const positionRow = positionsSheet.addRow({
      title: position.title,
      academy: position.academy,
      format: position.format === "online" ? "Онлайн" : "Очно",
      city: position.city ?? "—",
      month: formatMonth(position.month),
      participants: participants.length,
      ...positionTotals,
    });
    stylePositionRow(positionRow);
    participants.forEach((person, index) => {
      const employee = employeeById.get(person.employeeId);
      const cost = costs[index];
      participantsSheet.addRow({
        position: position.title,
        academy: position.academy,
        format: position.format === "online" ? "Онлайн" : "Очно",
        courseCity: position.city ?? "—",
        month: formatMonth(position.month),
        employeeId: person.employeeId,
        employee: `${employee?.fullName ?? person.employeeId}${cost.routeMissing ? " · НЕТ МАРШРУТА" : ""}`,
        category: categoryName(person.category),
        department: employee?.department ?? "",
        employeeCity: employee?.city ?? person.city,
        training: cost.training,
        travel: cost.travel,
        sba: cost.sba,
        total: cost.total,
      });
    });
  }

  const positionTotalRow = positionsSheet.addRow({
    title: "Всего по позициям",
    participants: totals.participants,
    training: totals.training,
    travel: totals.travel,
    sba: totals.sba,
    total: totals.total,
  });
  positionTotalRow.font = { bold: true };
  positionTotalRow.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE0F2FE" } };
  styleHeader(positionsSheet);
  addTableBorders(positionsSheet);
  formatPlanMoneyCells(positionsSheet, [7, 8, 9, 10]);
  formatPlanMoneyCells(participantsSheet, [11, 12, 13, 14]);
  styleHeader(participantsSheet);

  const summarySheet = workbook.addWorksheet("Итоги", { views: [{ state: "frozen", ySplit: 1 }] });
  summarySheet.columns = [
    { header: "Статья бюджета", key: "category", width: 32 },
    { header: "Обучение, ₸", key: "training", width: 18 },
    { header: "Командировка, ₸", key: "travel", width: 20 },
    { header: "СБА, ₸", key: "sba", width: 14 },
    { header: "Итого, ₸", key: "total", width: 18 },
    { header: "Бюджет, ₸", key: "budget", width: 18 },
    { header: "Отклонение, ₸", key: "variance", width: 20 },
  ];
  for (const category of ["pp", "ap"] as const) {
    const article = totals.articles[category];
    summarySheet.addRow({
      category: categoryName(category),
      ...article,
      budget: totals.budgets[category],
      variance: article.total - totals.budgets[category],
    });
  }
  summarySheet.addRow({
    category: "Всего по плану",
    training: totals.training,
    travel: totals.travel,
    sba: totals.sba,
    total: totals.total,
    budget: totals.budgets.pp + totals.budgets.ap,
    variance: totals.total - totals.budgets.pp - totals.budgets.ap,
  });
  styleHeader(summarySheet);
  summarySheet.getRow(summarySheet.rowCount).font = { bold: true };
  formatPlanMoneyCells(summarySheet, [2, 3, 4, 5, 6, 7]);
  for (const sheet of workbook.worksheets) applyConsistentLayout(sheet);
  return workbook;
}

function stylePositionRow(row: ExcelJS.Row) {
  row.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F5F9" } };
  for (const column of [1, 2]) row.getCell(column).alignment = { vertical: "middle", wrapText: false };
}

function addTableBorders(sheet: ExcelJS.Worksheet) {
  const border = { style: "thin" as const, color: { argb: "FFD1D5DB" } };
  sheet.eachRow((row) =>
    row.eachCell({ includeEmpty: true }, (cell) => {
      cell.border = { top: border, right: border, bottom: border, left: border };
    }),
  );
}

function applyConsistentLayout(sheet: ExcelJS.Worksheet) {
  sheet.eachRow((row, rowNumber) => {
    row.height = rowNumber === 1 ? 22 : 20;
    row.eachCell({ includeEmpty: true }, (cell) => {
      cell.alignment = { ...cell.alignment, vertical: "middle", wrapText: false };
    });
  });
}

function styleHeader(sheet: ExcelJS.Worksheet) {
  sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  sheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0D2742" } };
}
