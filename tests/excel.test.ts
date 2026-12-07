import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { formatPlanMoneyCells } from "@/lib/excel";
import { createPlanWorkbook } from "@/lib/export-plan";
import { data } from "@/lib/data";
import { calculatePlan, type PlanPosition } from "@/lib/plan";

describe("форматы Excel", () => {
  it("назначает тенге денежным колонкам и оставляет количество участников числом", () => {
    const sheet = new ExcelJS.Workbook().addWorksheet("ЕППК");
    sheet.addRow(["Курс", "Академия", "Формат", "Город", "Месяц", "Участники", "Обучение", "Командировка", "СБА", "Итого"]);
    sheet.addRow(["Курс", "Академия", "Очно", "Актау", "Май", 2, 1000, 200, 80, 1280]);
    sheet.addRow(["  Сотрудник · ПП", "Отдел", "Участник", "Атырау", "", 1, 500, 0, 0, 500]);
    sheet.addRow(["Итоги по статьям", "Категория", "Лимит", "Обучение", "Командировка", "СБА", "Итого", "Остаток"]);
    sheet.addRow(["ПП", 10000, 1000, 200, 80, 1280, 8720]);
    formatPlanMoneyCells(sheet);
    expect(sheet.getCell("F2").numFmt).toBeUndefined();
    expect(sheet.getCell("F3").numFmt).toBeUndefined();
    expect(sheet.getCell("G2").numFmt).toContain("₸");
    expect(sheet.getCell("B5").numFmt).toContain("₸");
    expect(sheet.getCell("G5").numFmt).toContain("₸");
  });

  it("экспортирует ID участника и отдельный лист с итогами по статьям", () => {
    const employee = data.employees[0];
    const position: PlanPosition = {
      id: "excel-test", title: "Тестовый курс", academy: "Тест", provider: "external", format: "online", hours: 8,
      pricePerParticipant: 1000, city: null, purchaseType: "КУ", month: 1,
      participants: [{ employeeId: employee.id, category: employee.staffCategory, city: employee.city }],
    };
    const plan = { status: "draft" as const, positions: [position], exclusions: [], history: [], approvalNote: "", returnComment: "" };
    const totals = calculatePlan(plan.positions, [], data.rates, data.travel, data.budget);
    const workbook = createPlanWorkbook(plan, data.employees, data.rates, data.travel, totals);
    const positions = workbook.getWorksheet("Позиции")!;
    const summary = workbook.getWorksheet("Итоги")!;
    expect(workbook.worksheets.map((worksheet) => worksheet.name)).toEqual(["Позиции", "Итоги"]);
    expect(String(positions.getCell("A3").value)).toContain(`ID ${employee.id}`);
    expect(positions.getCell("F2").numFmt).toBeUndefined();
    expect(summary.getCell("B2").numFmt).toContain("₸");
    expect(summary.getCell("E4").numFmt).toContain("₸");
  });
});
