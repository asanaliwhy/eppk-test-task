import { ClipboardList } from "lucide-react";
import { Badge, Card, PageHeader, money } from "@/components/ui";
import { data } from "@/lib/data";

/** Стартовая страница. Замените её своим решением. */
export default function Home() {
  const approved = data.idps.filter((idp) => idp.status === "approved").length;
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={data.budget.branch}
        title={`ЕППК на ${data.rates.year} год`}
        description="Здесь будет план обучения филиала, собранный из согласованных ИПР работников. Задание — в README.md, стиль — в design/STYLE.md и на странице «Стиль»."
        actions={<Badge>Черновик</Badge>}
      />
      <Card title="Исходные данные" icon={<ClipboardList className="h-5 w-5 text-sky-600" />}>
        <dl className="grid gap-4 text-sm sm:grid-cols-3">
          {[
            ["Работников", data.employees.length],
            ["ИПР всего / согласованных", `${data.idps.length} / ${approved}`],
            ["Курсов в каталоге", data.courses.length],
            ["Бюджет ПП", money(data.budget.articles.pp)],
            ["Бюджет АП", money(data.budget.articles.ap)],
            ["Маршрутов", data.travel.length],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-xs uppercase text-slate-500">{label}</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      </Card>
    </div>
  );
}
