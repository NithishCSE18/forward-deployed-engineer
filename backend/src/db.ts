import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import initSqlJs, { type BindParams, type Database as SqlJsDatabase } from "sql.js";

const databasePath = process.env.DATABASE_PATH ?? path.resolve("data/opsbridge.sqlite");
fs.mkdirSync(path.dirname(databasePath), { recursive: true });

const require = createRequire(import.meta.url);
const wasmPath = require.resolve("sql.js/dist/sql-wasm.wasm");
const SQL = await initSqlJs({ locateFile: (file) => path.join(path.dirname(wasmPath), file) });
const initialBytes = fs.existsSync(databasePath) ? new Uint8Array(fs.readFileSync(databasePath)) : undefined;
const rawDb: SqlJsDatabase = new SQL.Database(initialBytes);
let transactionOpen = false;

function persist() {
  if (!transactionOpen) fs.writeFileSync(databasePath, Buffer.from(rawDb.export()));
}

type SqlArgument = BindParams | string | number | null | Uint8Array;

function bind(statement: ReturnType<SqlJsDatabase["prepare"]>, args: SqlArgument[]) {
  if (!args.length) return;
  const first = args[0];
  const params = args.length === 1 && (Array.isArray(first) || (typeof first === "object" && first !== null))
    ? Array.isArray(first)
      ? first as BindParams
      : Object.fromEntries(Object.entries(first).map(([key, value]) => [
          /^[$:@]/.test(key) ? key : `@${key}`,
          value
        ])) as BindParams
    : args as BindParams;
  statement.bind(params);
}

export const db = {
  exec(sql: string) {
    rawDb.run(sql);
    persist();
  },
  prepare(sql: string) {
    return {
      run(...args: SqlArgument[]) {
        const statement = rawDb.prepare(sql);
        try {
          bind(statement, args);
          statement.step();
          const result = { changes: rawDb.getRowsModified(), lastInsertRowid: rawDb.exec("SELECT last_insert_rowid() AS id")[0]?.values[0]?.[0] ?? 0 };
          persist();
          return result;
        } finally {
          statement.free();
        }
      },
      get(...args: SqlArgument[]) {
        const statement = rawDb.prepare(sql);
        try {
          bind(statement, args);
          return statement.step() ? statement.getAsObject() as Record<string, unknown> : undefined;
        } finally {
          statement.free();
        }
      },
      all(...args: SqlArgument[]) {
        const statement = rawDb.prepare(sql);
        try {
          bind(statement, args);
          const rows: Array<Record<string, unknown>> = [];
          while (statement.step()) rows.push(statement.getAsObject() as Record<string, unknown>);
          return rows;
        } finally {
          statement.free();
        }
      }
    };
  },
  transaction<T>(callback: () => T) {
    return () => {
      rawDb.run("BEGIN TRANSACTION");
      transactionOpen = true;
      try {
        const result = callback();
        rawDb.run("COMMIT");
        transactionOpen = false;
        persist();
        return result;
      } catch (error) {
        rawDb.run("ROLLBACK");
        transactionOpen = false;
        throw error;
      }
    };
  },
  close() {
    persist();
    rawDb.close();
  }
};

db.exec(`
  CREATE TABLE IF NOT EXISTS tickets (
    ticket_id TEXT PRIMARY KEY,
    raw_payload TEXT NOT NULL,
    normalized_payload TEXT NOT NULL,
    warnings TEXT NOT NULL,
    ingestion_status TEXT NOT NULL,
    ingested_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_type TEXT NOT NULL,
    ticket_id TEXT NOT NULL,
    actor_role TEXT NOT NULL,
    timestamp TEXT NOT NULL,
    status TEXT NOT NULL,
    payload TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS pending_actions (
    action_id TEXT PRIMARY KEY,
    ticket_id TEXT NOT NULL,
    action TEXT NOT NULL,
    role TEXT NOT NULL,
    status TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
`);
persist();
