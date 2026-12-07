import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { formatPlanMoneyCells } from "@/lib/excel";

describe("форматы Excel", () => {
  it("назначает тенге денежным колонкам и оставляет количество участников числом", () => {
    const sheet = new ExcelJS.Workbook().addWorksheet("ЕППК");
    sheet.addRow(["Курс", "Академия", "Формат", "Город", "Месяц", "Участники", "Обучение", "Командировка", "СБА", "Итого"]);
    sheet.addRow(["Курс", "Академия", "Очно", "Актау", "Май", 2, 1000, 200, 80, 1280]);
    sheet.addRow(["  Сотрудник · ПП", "Отдел", "Участник", "Атырау", "", 1, 500, 0, 0, 500]);
    sheet.addRow(["Итоги по статьям", "Категория", "Лимит", "Обучение", "Командировка", "СБА", "Итого", "Остаток"]);
    sheet.addRow(["", "ПП", 10000, 1000, 200, 80, 1280, 8720]);
    formatPlanMoneyCells(sheet);
    expect(sheet.getCell("F2").numFmt).toBeUndefined();
    expect(sheet.getCell("F3").numFmt).toBeUndefined();
    expect(sheet.getCell("G2").numFmt).toContain("₸");
    expect(sheet.getCell("C5").numFmt).toContain("₸");
    expect(sheet.getCell("H5").numFmt).toContain("₸");
  });
});
