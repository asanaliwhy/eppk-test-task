"use client";

import { useMemo, useState } from "react";
import { BookOpen, ChevronDown, X } from "lucide-react";
import { Button, Card, INPUT, MONTHS, money, Table } from "@/components/ui";
import { data } from "@/lib/data";
import { activeParticipants, calculateParticipant, formatMonth, type PlanPosition, type PlanState } from "@/lib/plan";
import type { Employee } from "@/lib/types";

const categoryName = (category: "pp" | "ap") => (category === "pp" ? "ПП" : "АП");

type Props = {
  positions: PlanPosition[];
  plan: PlanState;
  employees: Employee[];
  canEdit: boolean;
  onExcludePosition: (position: PlanPosition, reason: string) => void;
  onExcludeParticipant: (position: PlanPosition, employeeId: string, reason: string) => void;
};

export function PlanPositionList({
  positions,
  plan,
  employees,
  canEdit,
  onExcludePosition,
  onExcludeParticipant,
}: Props) {
  const [monthFilter, setMonthFilter] = useState("all");
  const [academyFilter, setAcademyFilter] = useState("all");
  const [departmentFilter, setDepartmentFilter] = useState("all");
  const employeeById = useMemo(() => new Map(employees.map((employee) => [employee.id, employee])), [employees]);
  const academies = useMemo(() => [...new Set(positions.map((position) => position.academy))].sort(), [positions]);
  const departments = useMemo(() => [...new Set(employees.map((employee) => employee.department))].sort(), [employees]);
  const filtered = positions.filter((position) => {
    const participants = activeParticipants(position, plan.exclusions);
    const departmentMatch =
      departmentFilter === "all" ||
      participants.some((person) => employeeById.get(person.employeeId)?.department === departmentFilter);
    return (
      (monthFilter === "all" || position.month === Number(monthFilter)) &&
      (academyFilter === "all" || position.academy === academyFilter) &&
      departmentMatch
    );
  });

  return (
    <Card title="Позиции единого плана" icon={<BookOpen className="h-5 w-5 text-sky-600" />}>
      <div className="mb-4 flex flex-wrap gap-2">
        <select
          aria-label="Фильтр по месяцу"
          className={INPUT.replace("w-full", "w-auto")}
          value={monthFilter}
          onChange={(event) => setMonthFilter(event.target.value)}
        >
          <option value="all">Все месяцы</option>
          {MONTHS.map((month, index) => (
            <option key={month} value={index + 1}>
              {month}
            </option>
          ))}
        </select>
        <select
          aria-label="Фильтр по академии"
          className={INPUT.replace("w-full", "w-auto max-w-64")}
          value={academyFilter}
          onChange={(event) => setAcademyFilter(event.target.value)}
        >
          <option value="all">Все академии</option>
          {academies.map((academy) => (
            <option key={academy}>{academy}</option>
          ))}
        </select>
        <select
          aria-label="Фильтр по подразделению"
          className={INPUT.replace("w-full", "w-auto max-w-64")}
          value={departmentFilter}
          onChange={(event) => setDepartmentFilter(event.target.value)}
        >
          <option value="all">Все подразделения</option>
          {departments.map((department) => (
            <option key={department}>{department}</option>
          ))}
        </select>
        <span className="ml-auto self-center text-xs text-slate-500">
          Показано: {filtered.length} из {positions.length}
        </span>
      </div>

      <Table
        head={[
          { label: "Курс и академия" },
          { label: "Формат / город" },
          { label: "Месяц" },
          { label: "Участники", align: "right" },
          { label: "Обучение", align: "right" },
          { label: "Командировка", align: "right" },
          { label: "СБА", align: "right" },
          { label: "Итого", align: "right" },
        ]}
      >
        {filtered.length === 0 ? (
          <tr>
            <td colSpan={8} className="px-4 py-12 text-center text-sm text-slate-500">
              По выбранным фильтрам позиций нет.
            </td>
          </tr>
        ) : (
          filtered.map((position) => (
            <PositionRows
              key={position.id}
              position={position}
              plan={plan}
              employeeById={employeeById}
              canEdit={canEdit}
              onExcludePosition={onExcludePosition}
              onExcludeParticipant={onExcludeParticipant}
            />
          ))
        )}
      </Table>
    </Card>
  );
}

function PositionRows({
  position,
  plan,
  employeeById,
  canEdit,
  onExcludePosition,
  onExcludeParticipant,
}: {
  position: PlanPosition;
  plan: PlanState;
  employeeById: Map<string, Employee>;
  canEdit: boolean;
  onExcludePosition: Props["onExcludePosition"];
  onExcludeParticipant: Props["onExcludeParticipant"];
}) {
  const excluded = plan.exclusions.some((item) => item.positionId === position.id && !item.employeeId);
  const participants = excluded ? [] : activeParticipants(position, plan.exclusions);
  const costs = participants.map((person) => calculateParticipant(position, person, data.rates, data.travel));
  const [positionReason, setPositionReason] = useState("");
  const [positionError, setPositionError] = useState("");
  const [participantReasons, setParticipantReasons] = useState<Record<string, string>>({});
  const total = (key: "training" | "travel" | "sba" | "total") => costs.reduce((sum, cost) => sum + cost[key], 0);
  const reasonForPosition = plan.exclusions.find((item) => item.positionId === position.id && !item.employeeId)?.reason;

  return (
    <>
      <tr className={`align-top transition-colors hover:bg-slate-50/70 ${excluded ? "opacity-55" : ""}`}>
        <td className="min-w-64 px-4 py-3">
          <p className="font-semibold text-slate-900">
            {position.title}
            {position.manual && (
              <span className="ml-2 rounded bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-sky-700">
                Добавлено вручную
              </span>
            )}
            {excluded && (
              <span className="ml-2 rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
                Исключена
              </span>
            )}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {position.academy} · {position.hours} ч. · {position.purchaseType}
          </p>
        </td>
        <td className="px-4 py-3 text-sm">
          <span>{position.format === "online" ? "Онлайн" : "Очно"}</span>
          <span className="mt-1 block text-xs text-slate-500">{position.city ?? "Все города"}</span>
        </td>
        <td className="whitespace-nowrap px-4 py-3 text-sm capitalize">{formatMonth(position.month)}</td>
        <td className="px-4 py-3 text-right tabular-nums">{participants.length}</td>
        <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{money(total("training"))}</td>
        <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{money(total("travel"))}</td>
        <td className="whitespace-nowrap px-4 py-3 text-right tabular-nums">{money(total("sba"))}</td>
        <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums">{money(total("total"))}</td>
      </tr>
      <tr className="bg-slate-50/70">
        <td colSpan={8} className="px-4 py-2">
          <details className="group">
            <summary className="flex cursor-pointer list-none items-center gap-2 rounded px-1 py-1 text-xs font-semibold text-sky-800 transition-colors hover:bg-sky-50">
              <ChevronDown className="h-3.5 w-3.5 transition-transform group-open:rotate-180" />
              {excluded ? "Позиция исключена" : `Участники и расчёт · ${participants.length}`}
            </summary>
            {excluded ? (
              <p className="mt-2 text-sm text-slate-600">Причина: {reasonForPosition}</p>
            ) : (
              <div className="mt-3 grid gap-2">
                {participants.map((person, index) => {
                  const employee = employeeById.get(person.employeeId);
                  const cost = costs[index];
                  return (
                    <ParticipantRow
                      key={person.employeeId}
                      person={person}
                      employee={employee}
                      cost={cost}
                      position={position}
                      canEdit={canEdit}
                      reason={participantReasons[person.employeeId] ?? ""}
                      onReasonChange={(reason) =>
                        setParticipantReasons({ ...participantReasons, [person.employeeId]: reason })
                      }
                      onExclude={onExcludeParticipant}
                    />
                  );
                })}
              </div>
            )}
            {canEdit && !excluded && (
              <form
                className="mt-3 flex flex-col gap-2 border-t border-slate-200 pt-3 sm:flex-row"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!positionReason.trim()) {
                    setPositionError("Укажите причину исключения позиции.");
                    onExcludePosition(position, positionReason);
                    return;
                  }
                  setPositionError("");
                  onExcludePosition(position, positionReason);
                }}
              >
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <input
                    aria-label="Причина исключения позиции"
                    aria-invalid={Boolean(positionError)}
                    className={`${INPUT} h-9 ${positionError ? "border-rose-400" : ""}`}
                    placeholder="Причина исключения всей позиции"
                    value={positionReason}
                    onChange={(event) => {
                      setPositionReason(event.target.value);
                      if (event.target.value.trim()) setPositionError("");
                    }}
                  />
                  {positionError && (
                    <p role="alert" className="text-sm text-rose-700">
                      {positionError}
                    </p>
                  )}
                </div>
                <Button type="submit" variant="danger">
                  <X className="h-4 w-4" />
                  Исключить позицию
                </Button>
              </form>
            )}
          </details>
        </td>
      </tr>
    </>
  );
}

function ParticipantRow({
  person,
  employee,
  cost,
  position,
  canEdit,
  reason,
  onReasonChange,
  onExclude,
}: {
  person: PlanPosition["participants"][number];
  employee: Employee | undefined;
  cost: ReturnType<typeof calculateParticipant>;
  position: PlanPosition;
  canEdit: boolean;
  reason: string;
  onReasonChange: (reason: string) => void;
  onExclude: Props["onExcludeParticipant"];
}) {
  const [reasonError, setReasonError] = useState("");
  return (
    <div className="flex flex-col gap-2 rounded-md border border-slate-200 bg-white p-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p className="text-sm font-semibold">
          {employee?.fullName ?? person.employeeId}
          <span className="ml-2 text-xs font-normal text-slate-500">
            {person.employeeId} · {categoryName(person.category)} · {employee?.city}
          </span>
        </p>
        <p className="mt-1 text-xs text-slate-600">
          Обучение {money(cost.training)} + поездка {money(cost.travel)} + СБА {money(cost.sba)} ={" "}
          <strong>{money(cost.total)}</strong>
        </p>
      </div>
      {canEdit && (
        <form
          className="flex min-w-0 flex-col gap-1 sm:w-auto"
          onSubmit={(event) => {
            event.preventDefault();
            if (!reason.trim()) {
              setReasonError("Укажите причину исключения участника.");
              onExclude(position, person.employeeId, reason);
              return;
            }
            setReasonError("");
            onExclude(position, person.employeeId, reason);
          }}
        >
          <div className="flex min-w-0 gap-2">
            <input
              aria-label={`Причина исключения: ${employee?.fullName}`}
              aria-invalid={Boolean(reasonError)}
              className={`${INPUT} h-9 min-w-0 flex-1 sm:min-w-48`}
              placeholder="Причина исключения"
              value={reason}
              onChange={(event) => {
                onReasonChange(event.target.value);
                if (event.target.value.trim()) setReasonError("");
              }}
            />
            <Button type="submit" variant="danger" className="shrink-0 px-3">
              Исключить
            </Button>
          </div>
          {reasonError && (
            <p role="alert" className="text-sm text-rose-700">
              {reasonError}
            </p>
          )}
        </form>
      )}
    </div>
  );
}
