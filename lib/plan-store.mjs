import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import initSqlJs from "sql.js/dist/sql-wasm-inline.js";

let sqlPromise;

async function openDatabase() {
  const file =
    process.env.EPPK_DATABASE_PATH || path.join(/*turbopackIgnore: true*/ process.cwd(), ".data", "eppk.sqlite");
  mkdirSync(path.dirname(file), { recursive: true });
  const SQL = await (sqlPromise ??= initSqlJs());
  const db = existsSync(file) ? new SQL.Database(readFileSync(file)) : new SQL.Database();
  db.exec(`
    CREATE TABLE IF NOT EXISTS plan_state (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      state_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )
  `);
  return { db, file };
}

export async function loadPlanState() {
  const { db, file } = await openDatabase();
  try {
    const rows = db.exec("SELECT state_json FROM plan_state WHERE id = 1");
    const value = rows[0]?.values[0]?.[0];
    if (typeof value !== "string") return null;

    const storedState = JSON.parse(value);
    if (!storedState || typeof storedState !== "object" || Array.isArray(storedState)) return storedState;
    const { revision: _revision, approvedRevisions: _approvedRevisions, ...state } = storedState;
    const history = Array.isArray(state.history)
      ? state.history.filter((item) => item?.type !== "new-revision")
      : state.history;
    const migratedState = { ...state, history };
    if (JSON.stringify(migratedState) !== value) {
      db.run("UPDATE plan_state SET state_json = ?, updated_at = ? WHERE id = 1", [
        JSON.stringify(migratedState),
        new Date().toISOString(),
      ]);
      writeFileSync(file, Buffer.from(db.export()));
    }
    return migratedState;
  } finally {
    db.close();
  }
}

export async function savePlanState(state) {
  const { db, file } = await openDatabase();
  try {
    db.run(
      `
      INSERT INTO plan_state (id, state_json, updated_at)
      VALUES (1, ?, ?)
      ON CONFLICT(id) DO UPDATE SET state_json = excluded.state_json, updated_at = excluded.updated_at
    `,
      [JSON.stringify(state), new Date().toISOString()],
    );
    writeFileSync(file, Buffer.from(db.export()));
  } finally {
    db.close();
  }
}
