import type { Worksheet } from "exceljs";

const KZT_FORMAT = '#,##0 "₸"';

export function formatPlanMoneyCells(sheet: Worksheet, moneyColumns?: number[]) {
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const category = row.getCell(1).value;
    const summaryRow = category === "ПП" || category === "АП" || category === "Всего по плану";
    for (const column of moneyColumns ?? (summaryRow ? [2, 3, 4, 5, 6, 7] : [7, 8, 9, 10])) {
      const cell = row.getCell(column);
      if (typeof cell.value === "number") cell.numFmt = KZT_FORMAT;
    }
  });
}
