import { AlertTriangle, CheckCircle2, Download, Send } from "lucide-react";
import { Badge, Button, Card, Field, INPUT, MONTHS, PageHeader, Table, money } from "@/components/ui";

/** Витрина стиля KTCU LMS: так выглядят типичные элементы. Данные — для примера. */
export default function Styleguide() {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Стиль KTCU LMS"
        title="Витрина компонентов"
        description="Цвета, кнопки, метки статусов, таблица, поля и предупреждения. Описание — в design/STYLE.md."
        actions={<><Button variant="secondary"><Download className="h-4 w-4" />Выгрузить в Excel</Button><Button><Send className="h-4 w-4" />Отправить на согласование</Button></>}
      />

      <Card title="Цвета">
        <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[["--background", "#f4f7fa"], ["--surface", "#ffffff"], ["--foreground", "#0b2035"], ["--brand", "#0d2742"], ["--accent", "#0284c7"], ["--border", "#e2e8f0"]].map(([name, hex]) => (
            <div key={name} className="overflow-hidden rounded-md border border-slate-200">
              <div className="h-14" style={{ background: hex }} />
              <div className="p-2 text-xs"><div className="font-semibold">{name}</div><div className="text-slate-500">{hex}</div></div>
            </div>
          ))}
        </div>
      </Card>

      <Card title="Кнопки и метки">
        <div className="flex flex-wrap items-center gap-3">
          <Button>Основное действие</Button>
          <Button variant="secondary">Второстепенное</Button>
          <Button variant="danger">Исключить</Button>
          <Button disabled>Недоступно</Button>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Badge>Черновик</Badge>
          <Badge tone="warning">На согласовании</Badge>
          <Badge tone="success">Утверждено</Badge>
          <Badge tone="danger">Возвращено</Badge>
        </div>
      </Card>

      <Card title="Таблица">
        <Table head={[{ label: "Курс" }, { label: "Месяц" }, { label: "Участники", align: "right" }, { label: "Итого", align: "right" }]}>
          {[["Пример курса", 2, 3, 412500], ["Другой курс", 4, 1, 0]].map(([title, month, people, total]) => (
            <tr key={String(title)}>
              <td className="px-4 py-3 font-medium">{title}</td>
              <td className="px-4 py-3">{MONTHS[Number(month) - 1]}</td>
              <td className="px-4 py-3 text-right tabular-nums">{people}</td>
              <td className="px-4 py-3 text-right tabular-nums">{money(Number(total))}</td>
            </tr>
          ))}
        </Table>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Поля">
          <div className="space-y-3">
            <Field label="Причина исключения" hint="Её увидит согласующий."><input className={INPUT} placeholder="Например: работник переведён" /></Field>
            <Field label="Месяц"><select className={INPUT}>{MONTHS.map((month) => <option key={month}>{month}</option>)}</select></Field>
          </div>
        </Card>
        <Card title="Предупреждения">
          <div className="space-y-3 text-sm">
            <p className="flex items-start gap-2 rounded-md bg-rose-50 p-3 text-rose-800"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />Превышение бюджета по статье ПП: 120 000 ₸. Укажите пояснение при отправке.</p>
            <p className="flex items-start gap-2 rounded-md bg-emerald-50 p-3 text-emerald-800"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />План утверждён 12.12.2026.</p>
          </div>
        </Card>
      </div>
    </div>
  );
}
