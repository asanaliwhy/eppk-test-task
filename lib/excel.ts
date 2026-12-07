import type { Worksheet } from "exceljs";

const KZT_FORMAT = '#,##0 "₸"';

export function formatPlanMoneyCells(sheet: Worksheet) {
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const summaryRow = row.getCell(2).value === "ПП" || row.getCell(2).value === "АП";
    for (const column of summaryRow ? [3, 4, 5, 6, 7, 8] : [7, 8, 9, 10]) {
      const cell = row.getCell(column);
      if (typeof cell.value === "number") cell.numFmt = KZT_FORMAT;
    }
  });
}
