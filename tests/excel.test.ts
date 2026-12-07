import ExcelJS from "exceljs";
import { describe, expect, it } from "vitest";
import { formatPlanMoneyCells } from "@/lib/excel";
import { createPlanWorkbook } from "@/lib/export-plan";
import { data } from "@/lib/data";
import { buildInitialPlan, calculatePlan, type PlanPosition } from "@/lib/plan";

describe("форматы Excel", () => {
  it("назначает тенге денежным колонкам и оставляет количество участников числом", () => {
    const sheet = new ExcelJS.Workbook().addWorksheet("ЕППК");
    sheet.addRow([
      "Курс",
      "Академия",
      "Формат",
      "Город",
      "Месяц",
      "Участники",
      "Обучение",
      "Командировка",
      "СБА",
      "Итого",
    ]);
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

  it("разделяет позиции и участников, чтобы суммы не дублировались", async () => {
    const employee = data.employees[0];
    const secondEmployee = data.employees[1];
    const position: PlanPosition = {
      id: "excel-test",
      title: "Тестовый курс",
      academy: "Тест",
      provider: "external",
      format: "online",
      hours: 8,
      pricePerParticipant: 1000,
      city: null,
      purchaseType: "КУ",
      month: 1,
      participants: [employee, secondEmployee].map((person) => ({
        employeeId: person.id,
        category: person.staffCategory,
        city: person.city,
      })),
    };
    const plan = {
      status: "draft" as const,
      positions: [position],
      exclusions: [],
      history: [],
      approvalNote: "",
      returnComment: "",
    };
    const totals = calculatePlan(plan.positions, [], data.rates, data.travel, data.budget);
    const workbook = createPlanWorkbook(plan, data.employees, data.rates, data.travel, totals);
    const positions = workbook.getWorksheet("Позиции")!;
    const participants = workbook.getWorksheet("Участники")!;
    const summary = workbook.getWorksheet("Итоги")!;
    expect(workbook.worksheets.map((worksheet) => worksheet.name)).toEqual(["Позиции", "Участники", "Итоги"]);
    expect(positions.rowCount).toBe(3);
    expect(positions.getCell("A2").value).toBe("Тестовый курс");
    expect(positions.getCell("F2").value).toBe(2);
    expect(positions.getCell("J2").value).toBe(2000);
    expect(positions.getCell("A3").value).toBe("Всего по позициям");
    expect(positions.getCell("J3").value).toBe(2000);
    expect(participants.rowCount).toBe(3);
    expect(participants.getCell("F2").value).toBe(employee.id);
    expect(participants.getCell("F3").value).toBe(secondEmployee.id);
    expect(Number(participants.getCell("N2").value) + Number(participants.getCell("N3").value)).toBe(
      positions.getCell("J3").value,
    );
    expect(positions.getCell("A1").font.bold).toBe(true);
    expect(positions.getCell("A2").font?.bold).not.toBe(true);
    expect(positions.getCell("A3").font.bold).toBe(true);
    expect(positions.getCell("A2").alignment.vertical).toBe("middle");
    expect(positions.getCell("A2").alignment.wrapText).toBe(false);
    expect(positions.getCell("A2").border.right?.style).toBe("thin");
    expect(positions.getCell("A2").border.bottom?.style).toBe("thin");
    expect(positions.getCell("B2").alignment.vertical).toBe("middle");
    expect(participants.getCell("A2").alignment.vertical).toBe("middle");
    expect(positions.getCell("F2").numFmt).toBeUndefined();
    expect(positions.getCell("J3").numFmt).toContain("₸");
    expect(participants.getCell("N2").numFmt).toContain("₸");
    expect(summary.getCell("B2").numFmt).toContain("₸");
    expect(summary.getCell("E4").numFmt).toContain("₸");

    const bytes = await workbook.xlsx.writeBuffer();
    const reopened = new ExcelJS.Workbook();
    await reopened.xlsx.load(bytes as unknown as ArrayBuffer);
    expect(reopened.worksheets.map((worksheet) => worksheet.name)).toEqual(["Позиции", "Участники", "Итоги"]);
    expect(reopened.getWorksheet("Позиции")?.getCell("J3").value).toBe(2000);
    expect(reopened.getWorksheet("Позиции")?.getCell("J3").numFmt).toBe('#,##0 "₸"');
    expect(reopened.getWorksheet("Позиции")?.getCell("A2").alignment.vertical).toBe("middle");
    expect(reopened.getWorksheet("Позиции")?.getCell("A2").alignment.wrapText).not.toBe(true);
    expect(reopened.getWorksheet("Позиции")?.getCell("A2").border.right?.style).toBe("thin");
    expect(reopened.getWorksheet("Участники")?.getCell("N2").value).toBe(1000);
  });

  it("сверяет экспорт исходного плана между всеми листами", () => {
    const initial = buildInitialPlan(data.employees, data.courses, data.idps);
    const plan = {
      status: "draft" as const,
      positions: initial.positions,
      exclusions: [],
      history: [],
      approvalNote: "",
      returnComment: "",
    };
    const totals = calculatePlan(plan.positions, [], data.rates, data.travel, data.budget);
    const workbook = createPlanWorkbook(plan, data.employees, data.rates, data.travel, totals);
    const positions = workbook.getWorksheet("Позиции")!;
    const participants = workbook.getWorksheet("Участники")!;
    const summary = workbook.getWorksheet("Итоги")!;

    expect(positions.rowCount).toBe(61);
    expect(participants.rowCount).toBe(70);
    expect(positions.getCell("J61").value).toBe(10_462_600);
    expect(summary.getCell("E4").value).toBe(10_462_600);
    expect(positions.getCell("J61").value).toBe(summary.getCell("E4").value);
    expect(
      Array.from({ length: 59 }, (_, index) => Number(positions.getCell(`J${index + 2}`).value)).reduce(
        (sum, value) => sum + value,
        0,
      ),
    ).toBe(10_462_600);
    expect(
      Array.from({ length: 69 }, (_, index) => Number(participants.getCell(`N${index + 2}`).value)).reduce(
        (sum, value) => sum + value,
        0,
      ),
    ).toBe(10_462_600);
    const positionKey = (row: ExcelJS.Row) =>
      [1, 2, 3, 4, 5].map((column) => String(row.getCell(column).value ?? "")).join("\u001f");
    for (let rowNumber = 2; rowNumber <= 60; rowNumber += 1) {
      const positionRow = positions.getRow(rowNumber);
      const matchingParticipants = Array.from({ length: 69 }, (_, index) => participants.getRow(index + 2)).filter(
        (participantRow) => positionKey(participantRow) === positionKey(positionRow),
      );
      expect(matchingParticipants).toHaveLength(Number(positionRow.getCell(6).value));
      for (let costIndex = 0; costIndex < 4; costIndex += 1) {
        const participantSum = matchingParticipants.reduce(
          (sum, row) => sum + Number(row.getCell(11 + costIndex).value),
          0,
        );
        expect(participantSum).toBe(Number(positionRow.getCell(7 + costIndex).value));
      }
    }
    for (const [summaryRow, category] of [
      [2, "ПП"],
      [3, "АП"],
    ] as const) {
      const categoryParticipants = Array.from({ length: 69 }, (_, index) => participants.getRow(index + 2)).filter(
        (row) => row.getCell(8).value === category,
      );
      for (let costIndex = 0; costIndex < 4; costIndex += 1) {
        const participantSum = categoryParticipants.reduce(
          (sum, row) => sum + Number(row.getCell(11 + costIndex).value),
          0,
        );
        expect(participantSum).toBe(Number(summary.getRow(summaryRow).getCell(2 + costIndex).value));
      }
      const budget = data.budget.articles[category === "ПП" ? "pp" : "ap"];
      expect(summary.getCell(`F${summaryRow}`).value).toBe(budget);
      expect(summary.getCell(`G${summaryRow}`).value).toBe(Number(summary.getCell(`E${summaryRow}`).value) - budget);
    }
    expect(participants.getCell("A2").value).toBeTruthy();
    expect(participants.getCell("E2").value).toBeTruthy();
    expect(Array.from({ length: 59 }, (_, index) => positions.getCell(`A${index + 2}`).value).every(Boolean)).toBe(
      true,
    );
    expect(positions.getColumn(1).width).toBe(48);
    expect(Array.from({ length: 61 }, (_, index) => positions.getCell(`A${index + 1}`).alignment.vertical)).toEqual(
      Array(61).fill("middle"),
    );
    expect(Array.from({ length: 61 }, (_, index) => positions.getCell(`B${index + 1}`).alignment.vertical)).toEqual(
      Array(61).fill("middle"),
    );
    const cyberHygiene = Array.from({ length: 59 }, (_, index) => positions.getRow(index + 2)).filter(
      (row) => row.getCell(1).value === "Кибергигиена",
    );
    expect(cyberHygiene).toHaveLength(3);
    expect(cyberHygiene.map((row) => row.getCell(5).value)).toEqual(["февраль", "март", "май"]);
    for (const sheet of workbook.worksheets) {
      sheet.eachRow((row, rowNumber) => {
        expect(row.height).toBe(rowNumber === 1 ? 22 : 20);
        row.eachCell({ includeEmpty: true }, (cell) => {
          expect(cell.alignment.vertical).toBe("middle");
          expect(cell.alignment.wrapText).toBe(false);
        });
      });
    }
  });
});
