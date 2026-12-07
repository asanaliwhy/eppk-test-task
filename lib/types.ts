/** Типы входных данных (data/*.json). Модель самого ЕППК — за вами. */

export type StaffCategory = "pp" | "ap";

export type Employee = {
  id: string;
  fullName: string;
  position: string;
  department: string;
  city: string;
  staffCategory: StaffCategory;
  status: "active" | "dismissed";
};

export type CourseFormat = "offline" | "online";
export type PurchaseType = "КУ" | "Закупка" | "СБА" | "С одного источника";

export type Course = {
  id: string;
  title: string;
  academy: string;
  format: CourseFormat;
  hours: number;
  provider: "internal" | "external";
  /** Цена обучения одного участника, ₸ (у внутренних курсов — 0). */
  pricePerParticipant: number;
  /** Город проведения; у online — null. */
  city: string | null;
  purchaseType: PurchaseType;
};

/** Внешнее обучение, которого нет в каталоге: описано прямо в ИПР. */
export type ExternalCourse = Omit<Course, "id" | "academy">;

export type IdpItem = { month: number } & (
  { courseId: string; external?: never } | { external: ExternalCourse; courseId?: never }
);

export type Idp = {
  id: string;
  employeeId: string;
  status: "draft" | "pending" | "approved" | "rejected";
  approvedAt: string;
  items: IdpItem[];
};

export type Rates = {
  year: number;
  /** Суточные за день, ₸. */
  perDiem: number;
  /** Проживание за ночь, ₸. */
  lodging: number;
  /** Перелёт туда и обратно, ₸. */
  flight: number;
  /** ЖД / автобус туда и обратно, ₸. */
  rail: number;
  /** % СБА от стоимости обучения. */
  sbaPercent: number;
  hoursPerDay: number;
};

export type Route = { from: string; to: string; transport: "flight" | "rail" };

export type Budget = { year: number; branch: string; currency: "KZT"; articles: Record<StaffCategory, number> };
