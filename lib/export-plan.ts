import ExcelJS from "exceljs";
import type { Employee, Rates, Route } from "@/lib/types";
import { activeParticipants, calculateParticipant, formatMonth, type PlanState, type PlanTotals } from "@/lib/plan";
import { formatPlanMoneyCells } from "@/lib/excel";

const categoryName = (category: "pp" | "ap") => category === "pp" ? "ПП" : "АП";

export function createPlanWorkbook(plan: PlanState, employees: Employee[], rates: Rates, routes: Route[], totals: PlanTotals) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "KTCU LMS";
  workbook.created = new Date();
  const employeeById = new Map(employees.map((employee) => [employee.id, employee]));

  const positionsSheet = workbook.addWorksheet("Позиции", { views: [{ state: "frozen", ySplit: 1 }] });
  positionsSheet.columns = [
    { header: "Курс / участник", key: "title", width: 40 }, { header: "Академия / подразделение", key: "academy", width: 28 },
    { header: "Формат", key: "format", width: 14 }, { header: "Город", key: "city", width: 16 },
    { header: "Месяц", key: "month", width: 16 }, { header: "Участники", key: "participants", width: 14 },
    { header: "Обучение, ₸", key: "training", width: 18 }, { header: "Командировка, ₸", key: "travel", width: 20 },
    { header: "СБА, ₸", key: "sba", width: 14 }, { header: "Итого, ₸", key: "total", width: 18 },
  ];

  for (const position of plan.positions) {
    if (plan.exclusions.some((item) => item.positionId === position.id && !item.employeeId)) continue;
    const participants = activeParticipants(position, plan.exclusions);
    if (!participants.length) continue;
    const costs = participants.map((person) => calculateParticipant(position, person, rates, routes));
    positionsSheet.addRow({
      title: position.title, academy: position.academy, format: position.format === "online" ? "Онлайн" : "Очно",
      city: position.city ?? "—", month: formatMonth(position.month), participants: participants.length,
      training: costs.reduce((sum, cost) => sum + cost.training, 0), travel: costs.reduce((sum, cost) => sum + cost.travel, 0),
      sba: costs.reduce((sum, cost) => sum + cost.sba, 0), total: costs.reduce((sum, cost) => sum + cost.total, 0),
    });
    participants.forEach((person, index) => {
      const employee = employeeById.get(person.employeeId);
      const cost = costs[index];
      positionsSheet.addRow({
        title: `  ${employee?.fullName ?? person.employeeId} · ID ${person.employeeId}${cost.routeMissing ? " · НЕТ МАРШРУТА" : ""}`,
        academy: employee?.department ?? "", format: "Участник", city: employee?.city ?? "", month: "", participants: 1,
        training: cost.training, travel: cost.travel, sba: cost.sba, total: cost.total,
      });
    });
  }
  styleHeader(positionsSheet);
  formatPlanMoneyCells(positionsSheet);

  const summarySheet = workbook.addWorksheet("Итоги", { views: [{ state: "frozen", ySplit: 1 }] });
  summarySheet.columns = [
    { header: "Статья бюджета", key: "category", width: 32 }, { header: "Обучение, ₸", key: "training", width: 18 },
    { header: "Командировка, ₸", key: "travel", width: 20 }, { header: "СБА, ₸", key: "sba", width: 14 },
    { header: "Итого, ₸", key: "total", width: 18 }, { header: "Бюджет, ₸", key: "budget", width: 18 },
    { header: "Отклонение, ₸", key: "variance", width: 20 },
  ];
  for (const category of ["pp", "ap"] as const) {
    const article = totals.articles[category];
    summarySheet.addRow({ category: categoryName(category), ...article, budget: totals.budgets[category], variance: article.total - totals.budgets[category] });
  }
  summarySheet.addRow({
    category: "Всего по плану", training: totals.training, travel: totals.travel, sba: totals.sba, total: totals.total,
    budget: totals.budgets.pp + totals.budgets.ap, variance: totals.total - totals.budgets.pp - totals.budgets.ap,
  });
  styleHeader(summarySheet);
  summarySheet.getRow(summarySheet.rowCount).font = { bold: true };
  formatPlanMoneyCells(summarySheet);
  return workbook;
}

function styleHeader(sheet: ExcelJS.Worksheet) {
  sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  sheet.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0D2742" } };
}
