import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, backup as sqliteOnlineBackup, type SQLInputValue } from 'node:sqlite';
import { AppError, mapSqliteError } from './errors';

export type SqlParam = SQLInputValue;

function normalizeRow<T>(row: unknown): T {
  if (!row || typeof row !== 'object') return row as T;
  return { ...(row as Record<string, unknown>) } as T;
}

export class DbClient {
  public readonly dbPath: string;
  private db: DatabaseSync;
  private txDepth = 0;
  private closed = false;

  constructor(dbPath: string, options?: { timeoutMs?: number; readonly?: boolean }) {
    this.dbPath = dbPath;
    const timeoutMs = options?.timeoutMs ?? 10000;
    if (dbPath !== ':memory:') {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath, {
      timeout: timeoutMs,
      readOnly: options?.readonly ?? false,
      enableForeignKeyConstraints: true,
    });
    if (!options?.readonly) {
      this.db.exec(`PRAGMA busy_timeout = ${Math.max(0, Math.round(timeoutMs))};`);
      this.db.exec('PRAGMA foreign_keys = ON;');
      if (dbPath !== ':memory:' && timeoutMs >= 1000) {
        this.db.exec('PRAGMA journal_mode = WAL;');
        this.db.exec('PRAGMA synchronous = NORMAL;');
      }
      this.db.exec('PRAGMA temp_store = MEMORY;');
    }
  }

  public get raw(): DatabaseSync {
    return this.db;
  }

  public get isClosed(): boolean {
    return this.closed;
  }

  public exec(sql: string): void {
    try {
      this.db.exec(sql);
    } catch (err) {
      throw mapSqliteError(err);
    }
  }

  public get<T = Record<string, unknown>>(sql: string, ...params: SqlParam[]): T | undefined {
    try {
      const stmt = this.db.prepare(sql);
      const row = stmt.get(...params);
      return row === undefined ? undefined : normalizeRow<T>(row);
    } catch (err) {
      throw mapSqliteError(err);
    }
  }

  public all<T = Record<string, unknown>>(sql: string, ...params: SqlParam[]): T[] {
    try {
      const stmt = this.db.prepare(sql);
      const rows = stmt.all(...params);
      return rows.map((r) => normalizeRow<T>(r));
    } catch (err) {
      throw mapSqliteError(err);
    }
  }

  public run(sql: string, ...params: SqlParam[]): { changes: number; lastInsertRowid: number } {
    try {
      const stmt = this.db.prepare(sql);
      const result = stmt.run(...params);
      return {
        changes: Number(result.changes),
        lastInsertRowid: Number(result.lastInsertRowid),
      };
    } catch (err) {
      throw mapSqliteError(err);
    }
  }

  /**
   * Execute work atomically in a SQLite transaction (BEGIN IMMEDIATE at top level,
   * SAVEPOINT for nested calls). Guarantees complete rollback on failure.
   */
  public transaction<T>(fn: () => T): T {
    const isOuter = this.txDepth === 0;
    const spName = `sp_${this.txDepth + 1}`;
    try {
      if (isOuter) {
        this.db.exec('BEGIN IMMEDIATE');
      } else {
        this.db.exec(`SAVEPOINT ${spName}`);
      }
      this.txDepth += 1;
      const result = fn();
      this.txDepth -= 1;
      if (isOuter) {
        this.db.exec('COMMIT');
      } else {
        this.db.exec(`RELEASE SAVEPOINT ${spName}`);
      }
      return result;
    } catch (err) {
      this.txDepth = Math.max(0, this.txDepth - 1);
      try {
        if (isOuter) {
          this.db.exec('ROLLBACK');
        } else {
          this.db.exec(`ROLLBACK TO SAVEPOINT ${spName}`);
          this.db.exec(`RELEASE SAVEPOINT ${spName}`);
        }
      } catch {
        // Ignore rollback failure if connection is already broken
      }
      throw mapSqliteError(err);
    }
  }

  /**
   * Perform a SQLite online backup safely while database is open (WAL-safe).
   */
  public async onlineBackup(destinationPath: string): Promise<number> {
    if (this.closed) {
      throw new AppError('BACKUP_ERROR', 'Database connection is closed.');
    }
    fs.mkdirSync(path.dirname(destinationPath), { recursive: true });
    try {
      const pages = await sqliteOnlineBackup(this.db, destinationPath);
      return Number(pages);
    } catch (err) {
      throw new AppError(
        'BACKUP_ERROR',
        'Failed to create SQLite online backup.',
        err instanceof Error ? err.message : String(err),
        500
      );
    }
  }

  public verifyIntegrity(): { ok: boolean; integrityResult: string; foreignKeyErrors: number } {
    const integrityRow = this.get<{ integrity_check: string }>('PRAGMA integrity_check');
    const integrityResult = integrityRow?.integrity_check ?? 'unknown';
    const fkRows = this.all('PRAGMA foreign_key_check');
    return {
      ok: integrityResult.toLowerCase() === 'ok' && fkRows.length === 0,
      integrityResult,
      foreignKeyErrors: fkRows.length,
    };
  }

  public checkpoint(): void {
    try {
      if (this.dbPath !== ':memory:' && !this.closed) {
        this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
      }
    } catch {
      // Safe best-effort checkpoint
    }
  }

  public close(): void {
    if (!this.closed) {
      this.checkpoint();
      this.db.close();
      this.closed = true;
    }
  }
}
