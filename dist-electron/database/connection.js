"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.DbClient = void 0;
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const node_sqlite_1 = require("node:sqlite");
const errors_1 = require("./errors");
function normalizeRow(row) {
    if (!row || typeof row !== 'object')
        return row;
    return { ...row };
}
class DbClient {
    dbPath;
    db;
    txDepth = 0;
    closed = false;
    constructor(dbPath, options) {
        this.dbPath = dbPath;
        const timeoutMs = options?.timeoutMs ?? 10000;
        if (dbPath !== ':memory:') {
            node_fs_1.default.mkdirSync(node_path_1.default.dirname(dbPath), { recursive: true });
        }
        this.db = new node_sqlite_1.DatabaseSync(dbPath, {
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
    get raw() {
        return this.db;
    }
    get isClosed() {
        return this.closed;
    }
    exec(sql) {
        try {
            this.db.exec(sql);
        }
        catch (err) {
            throw (0, errors_1.mapSqliteError)(err);
        }
    }
    get(sql, ...params) {
        try {
            const stmt = this.db.prepare(sql);
            const row = stmt.get(...params);
            return row === undefined ? undefined : normalizeRow(row);
        }
        catch (err) {
            throw (0, errors_1.mapSqliteError)(err);
        }
    }
    all(sql, ...params) {
        try {
            const stmt = this.db.prepare(sql);
            const rows = stmt.all(...params);
            return rows.map((r) => normalizeRow(r));
        }
        catch (err) {
            throw (0, errors_1.mapSqliteError)(err);
        }
    }
    run(sql, ...params) {
        try {
            const stmt = this.db.prepare(sql);
            const result = stmt.run(...params);
            return {
                changes: Number(result.changes),
                lastInsertRowid: Number(result.lastInsertRowid),
            };
        }
        catch (err) {
            throw (0, errors_1.mapSqliteError)(err);
        }
    }
    /**
     * Execute work atomically in a SQLite transaction (BEGIN IMMEDIATE at top level,
     * SAVEPOINT for nested calls). Guarantees complete rollback on failure.
     */
    transaction(fn) {
        const isOuter = this.txDepth === 0;
        const spName = `sp_${this.txDepth + 1}`;
        try {
            if (isOuter) {
                this.db.exec('BEGIN IMMEDIATE');
            }
            else {
                this.db.exec(`SAVEPOINT ${spName}`);
            }
            this.txDepth += 1;
            const result = fn();
            this.txDepth -= 1;
            if (isOuter) {
                this.db.exec('COMMIT');
            }
            else {
                this.db.exec(`RELEASE SAVEPOINT ${spName}`);
            }
            return result;
        }
        catch (err) {
            this.txDepth = Math.max(0, this.txDepth - 1);
            try {
                if (isOuter) {
                    this.db.exec('ROLLBACK');
                }
                else {
                    this.db.exec(`ROLLBACK TO SAVEPOINT ${spName}`);
                    this.db.exec(`RELEASE SAVEPOINT ${spName}`);
                }
            }
            catch {
                // Ignore rollback failure if connection is already broken
            }
            throw (0, errors_1.mapSqliteError)(err);
        }
    }
    /**
     * Perform a SQLite online backup safely while database is open (WAL-safe).
     */
    async onlineBackup(destinationPath) {
        if (this.closed) {
            throw new errors_1.AppError('BACKUP_ERROR', 'Database connection is closed.');
        }
        node_fs_1.default.mkdirSync(node_path_1.default.dirname(destinationPath), { recursive: true });
        try {
            const pages = await (0, node_sqlite_1.backup)(this.db, destinationPath);
            return Number(pages);
        }
        catch (err) {
            throw new errors_1.AppError('BACKUP_ERROR', 'Failed to create SQLite online backup.', err instanceof Error ? err.message : String(err), 500);
        }
    }
    verifyIntegrity() {
        const integrityRow = this.get('PRAGMA integrity_check');
        const integrityResult = integrityRow?.integrity_check ?? 'unknown';
        const fkRows = this.all('PRAGMA foreign_key_check');
        return {
            ok: integrityResult.toLowerCase() === 'ok' && fkRows.length === 0,
            integrityResult,
            foreignKeyErrors: fkRows.length,
        };
    }
    checkpoint() {
        try {
            if (this.dbPath !== ':memory:' && !this.closed) {
                this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
            }
        }
        catch {
            // Safe best-effort checkpoint
        }
    }
    close() {
        if (!this.closed) {
            this.checkpoint();
            this.db.close();
            this.closed = true;
        }
    }
}
exports.DbClient = DbClient;
//# sourceMappingURL=connection.js.map