/// <reference types="@cloudflare/workers-types" />

import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

function toSqlValue(value: unknown): SQLInputValue {
  if (value === undefined || value === null) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'number' || typeof value === 'string' || typeof value === 'bigint') {
    return value;
  }
  if (value instanceof Uint8Array) return value;
  return String(value);
}

class LocalD1PreparedStatement {
  private readonly db: DatabaseSync;
  private readonly sql: string;
  private readonly params: SQLInputValue[];

  constructor(db: DatabaseSync, sql: string, params: SQLInputValue[] = []) {
    this.db = db;
    this.sql = sql;
    this.params = params;
  }

  bind(...values: unknown[]): D1PreparedStatement {
    return new LocalD1PreparedStatement(
      this.db,
      this.sql,
      values.map(toSqlValue)
    ) as unknown as D1PreparedStatement;
  }

  async first<T = unknown>(colName?: string): Promise<T | null> {
    const stmt = this.db.prepare(this.sql);
    const row = stmt.get(...this.params) as Record<string, unknown> | undefined;
    if (!row) return null;
    if (colName) {
      return ((row[colName] ?? null) as unknown) as T | null;
    }
    return row as unknown as T;
  }

  async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    const trimmed = this.sql.trim().toUpperCase();
    const isQuery = trimmed.startsWith('SELECT') || trimmed.includes('RETURNING');
    if (isQuery) {
      const results = (this.db.prepare(this.sql).all(...this.params) || []) as T[];
      return {
        results,
        success: true,
        meta: {
          duration: 0,
          size_after: 0,
          rows_read: results.length,
          rows_written: 0,
          last_row_id: 0,
          changed_db: false,
          changes: 0,
        },
      };
    }

    const res = this.db.prepare(this.sql).run(...this.params);
    const changes = Number(res.changes || 0);
    return {
      results: [],
      success: true,
      meta: {
        duration: 0,
        size_after: 0,
        rows_read: 0,
        rows_written: changes,
        last_row_id: Number(res.lastInsertRowid || 0),
        changed_db: changes > 0,
        changes,
      },
    };
  }

  async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
    const stmt = this.db.prepare(this.sql);
    const results = (stmt.all(...this.params) || []) as T[];
    return {
      results,
      success: true,
      meta: {
        duration: 0,
        size_after: 0,
        rows_read: results.length,
        rows_written: 0,
        last_row_id: 0,
        changed_db: false,
        changes: 0,
      },
    };
  }

  async raw<T = unknown[]>(): Promise<T[]> {
    const stmt = this.db.prepare(this.sql);
    const rows = stmt.all(...this.params) as Array<Record<string, unknown>>;
    return rows.map((r) => Object.values(r)) as T[];
  }
}

export function createLocalSqliteD1(dbFilePath?: string): D1Database {
  const targetPath =
    dbFilePath || path.resolve(process.cwd(), '.data', 'tukiosco.sqlite');
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const sqlite = new DatabaseSync(targetPath);
  sqlite.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

  let batchQueue: Promise<unknown> = Promise.resolve();

  const d1 = {
    prepare(query: string): D1PreparedStatement {
      return new LocalD1PreparedStatement(sqlite, query) as unknown as D1PreparedStatement;
    },
    batch<T = unknown>(
      statements: D1PreparedStatement[]
    ): Promise<D1Result<T>[]> {
      const runBatch = async (): Promise<D1Result<T>[]> => {
        const results: D1Result<T>[] = [];
        sqlite.exec('BEGIN');
        try {
          for (const stmt of statements) {
            results.push(await stmt.run<T>());
          }
          sqlite.exec('COMMIT');
          return results;
        } catch (err) {
          try {
            sqlite.exec('ROLLBACK');
          } catch {
            // Ignore rollback error if transaction wasn't active
          }
          throw err;
        }
      };

      const next = batchQueue.then(runBatch, runBatch);
      batchQueue = next.then(
        () => undefined,
        () => undefined
      );
      return next;
    },
    async exec(query: string): Promise<D1ExecResult> {
      sqlite.exec(query);
      return { count: 1, duration: 0 };
    },
    async dump(): Promise<ArrayBuffer> {
      return new ArrayBuffer(0);
    },
    withSession(): D1DatabaseSession {
      return d1 as unknown as D1DatabaseSession;
    },
    // Test helper: close the underlying SQLite handle so Windows can delete
    // the temporary database file. Not part of the D1 API.
    close(): void {
      sqlite.close();
    },
  };

  return d1 as unknown as D1Database;
}
