import budget from "@/data/budget.json";
import courses from "@/data/courses.json";
import employees from "@/data/employees.json";
import idps from "@/data/idps.json";
import rates from "@/data/rates.json";
import travel from "@/data/travel.json";
import type { Budget, Course, Employee, Idp, Rates, Route } from "./types";

/** Входные данные задания. Только для чтения — правки EX-менеджера храните отдельно. */
export const data = {
  employees: employees as Employee[],
  courses: courses as Course[],
  idps: idps as Idp[],
  rates: rates as Rates,
  travel: travel as Route[],
  budget: budget as Budget,
};
