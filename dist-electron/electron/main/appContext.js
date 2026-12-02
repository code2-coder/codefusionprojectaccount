"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AppContext = void 0;
const node_path_1 = __importDefault(require("node:path"));
const node_fs_1 = __importDefault(require("node:fs"));
const node_crypto_1 = __importDefault(require("node:crypto"));
const connection_1 = require("../../database/connection");
const migrations_1 = require("../../database/migrations");
const logger_1 = require("./logger");
const settingsBackupRepo_1 = require("../../database/repositories/settingsBackupRepo");
const authRepo_1 = require("../../database/repositories/authRepo");
const helpers_1 = require("../../database/repositories/helpers");
const errors_1 = require("../../database/errors");
const calculations_1 = require("../shared/calculations");
class AppContext {
    userDataDir;
    appRootDir;
    dbPath;
    defaultBackupDir;
    businessAssetsDir;
    logger;
    db;
    currentSession = null;
    activeBusinessId = 1;
    scheduledBackupTimer = null;
    constructor(options) {
        this.userDataDir = options.userDataDir;
        this.appRootDir = options.appRootDir;
        this.dbPath = node_path_1.default.join(this.userDataDir, 'data', options.dbFilename ?? 'code-fusion-projects.sqlite');
        this.defaultBackupDir = node_path_1.default.join(this.userDataDir, 'backups');
        this.businessAssetsDir = node_path_1.default.join(this.userDataDir, 'business-assets');
        this.logger = new logger_1.RotatingLogger(node_path_1.default.join(this.userDataDir, 'logs'));
        node_fs_1.default.mkdirSync(node_path_1.default.dirname(this.dbPath), { recursive: true });
        node_fs_1.default.mkdirSync(this.defaultBackupDir, { recursive: true });
        node_fs_1.default.mkdirSync(this.businessAssetsDir, { recursive: true });
    }
    async initialize() {
        this.db = new connection_1.DbClient(this.dbPath);
        const migResult = await (0, migrations_1.runMigrations)(this.db, { backupDir: this.defaultBackupDir });
        this.logger.log('INFO', 'DB', `Database initialized at ${this.dbPath} (schema v${migResult.currentVersion})`);
        const integrity = this.db.verifyIntegrity();
        if (!integrity.ok) {
            this.logger.log('ERROR', 'DB', 'Startup integrity check failed', integrity);
            throw new errors_1.AppError('DB_CORRUPT', `Database integrity verification failed (${integrity.integrityResult}). Use Backup & Restore to recover.`);
        }
        if ((0, authRepo_1.hasSetupCompleted)(this.db)) {
            const firstBiz = this.db.get(`SELECT id FROM businesses WHERE is_active = 1 ORDER BY id ASC LIMIT 1`);
            if (firstBiz) {
                this.activeBusinessId = firstBiz.id;
                const backupSchedule = (0, settingsBackupRepo_1.getBusinessProfile)(this.db, this.activeBusinessId).backupSchedule;
                if (backupSchedule !== 'manual') {
                    await this.runStartupBackupSafe();
                }
                this.startBackupSchedule();
            }
        }
    }
    getBackupDirectory(businessId = this.activeBusinessId) {
        try {
            const profile = (0, settingsBackupRepo_1.getBusinessProfile)(this.db, businessId);
            if (profile.backupDirectory && profile.backupDirectory.trim()) {
                return profile.backupDirectory.trim();
            }
        }
        catch {
            // fallback
        }
        return this.defaultBackupDir;
    }
    async runStartupBackupSafe() {
        try {
            const profile = (0, settingsBackupRepo_1.getBusinessProfile)(this.db, this.activeBusinessId);
            const dir = this.getBackupDirectory(this.activeBusinessId);
            await (0, settingsBackupRepo_1.createVerifiedBackup)(this.db, {
                businessId: this.activeBusinessId,
                backupType: 'startup',
                backupDir: dir,
                assetsDir: this.businessAssetsDir,
                retentionDays: profile.backupRetentionDays,
            });
            this.logger.log('INFO', 'Backup', `Startup backup verified in ${dir}`);
        }
        catch (err) {
            this.logger.log('WARN', 'Backup', 'Startup backup encountered an error', err);
        }
    }
    startBackupSchedule() {
        if (this.scheduledBackupTimer)
            clearInterval(this.scheduledBackupTimer);
        this.scheduledBackupTimer = setInterval(() => {
            this.checkAndRunScheduledBackup().catch((err) => {
                this.logger.log('WARN', 'Backup', 'Scheduled backup error', err);
            });
        }, 30 * 60 * 1000);
    }
    async checkAndRunScheduledBackup() {
        if (!(0, authRepo_1.hasSetupCompleted)(this.db) || this.db.isClosed)
            return;
        const profile = (0, settingsBackupRepo_1.getBusinessProfile)(this.db, this.activeBusinessId);
        if (!['daily', 'weekly', 'monthly'].includes(profile.backupSchedule))
            return;
        const [year, month, day] = (0, calculations_1.toISTDateString)().split('-').map(Number);
        const periodStart = new Date(Date.UTC(year, month - 1, day));
        if (profile.backupSchedule === 'weekly') {
            const daysSinceMonday = (periodStart.getUTCDay() + 6) % 7;
            periodStart.setUTCDate(periodStart.getUTCDate() - daysSinceMonday);
        }
        else if (profile.backupSchedule === 'monthly') {
            periodStart.setUTCDate(1);
        }
        const periodStartUtc = new Date(periodStart.getTime() - (5 * 60 + 30) * 60 * 1000).toISOString();
        const alreadyToday = this.db.get(`SELECT COUNT(*) AS cnt FROM backup_history
       WHERE business_id = ? AND backup_type = 'scheduled' AND status = 'success'
         AND integrity_verified = 1 AND created_at >= ?`, this.activeBusinessId, periodStartUtc)?.cnt ?? 0;
        if (alreadyToday === 0) {
            await (0, settingsBackupRepo_1.createVerifiedBackup)(this.db, {
                businessId: this.activeBusinessId,
                backupType: 'scheduled',
                backupDir: this.getBackupDirectory(this.activeBusinessId),
                assetsDir: this.businessAssetsDir,
                retentionDays: profile.backupRetentionDays,
            });
        }
    }
    /**
     * Atomically restore database from a verified backup file.
     * Always creates a pre-restore backup first and recovers automatically if post-restore verification fails.
     */
    async restoreFromBackup(filePath, passphrase) {
        if (!this.currentSession) {
            throw new errors_1.AppError('UNAUTHORIZED', 'You must be signed in to restore a backup.', undefined, 401);
        }
        const verified = await (0, settingsBackupRepo_1.verifyBackupFile)(filePath, passphrase);
        const dir = this.getBackupDirectory(this.activeBusinessId);
        let preRestoreBackupPath = '';
        const restoreId = node_crypto_1.default.randomUUID();
        const stagedDbPath = `${this.dbPath}.restore-${restoreId}`;
        const rollbackDbPath = `${this.dbPath}.rollback-${restoreId}`;
        const stagedAssetsPath = `${this.businessAssetsDir}.restore-${restoreId}`;
        const rollbackAssetsPath = `${this.businessAssetsDir}.rollback-${restoreId}`;
        const restoreAssets = Object.keys(verified.assets).length > 0;
        let databaseMovedToRollback = false;
        let restoredDatabaseInstalled = false;
        let assetsMovedToRollback = false;
        let restoredAssetsInstalled = false;
        const cleanupPath = (target, recursive = false) => {
            try {
                node_fs_1.default.rmSync(target, { force: true, recursive });
            }
            catch (cleanupErr) {
                this.logger.log('WARN', 'Backup', 'Restore temporary-file cleanup failed', {
                    target,
                    error: cleanupErr instanceof Error ? cleanupErr.message : String(cleanupErr),
                });
            }
        };
        try {
            const preRes = await (0, settingsBackupRepo_1.createVerifiedBackup)(this.db, {
                businessId: this.activeBusinessId,
                backupType: 'pre_restore',
                backupDir: dir,
                assetsDir: this.businessAssetsDir,
                createdBy: this.currentSession.id,
            });
            preRestoreBackupPath = preRes.filePath;
            node_fs_1.default.copyFileSync(verified.tempSqlitePath, stagedDbPath, node_fs_1.default.constants.COPYFILE_EXCL);
            if (restoreAssets) {
                node_fs_1.default.mkdirSync(stagedAssetsPath);
                for (const [name, b64] of Object.entries(verified.assets)) {
                    const safeName = node_path_1.default.basename(name);
                    node_fs_1.default.writeFileSync(node_path_1.default.join(stagedAssetsPath, safeName), Buffer.from(b64, 'base64'), { flag: 'wx' });
                }
            }
            const actor = this.currentSession;
            this.db.close();
            for (const suffix of ['-wal', '-shm']) {
                const walFile = `${this.dbPath}${suffix}`;
                if (node_fs_1.default.existsSync(walFile))
                    node_fs_1.default.rmSync(walFile);
            }
            node_fs_1.default.renameSync(this.dbPath, rollbackDbPath);
            databaseMovedToRollback = true;
            if (restoreAssets && node_fs_1.default.existsSync(this.businessAssetsDir)) {
                node_fs_1.default.renameSync(this.businessAssetsDir, rollbackAssetsPath);
                assetsMovedToRollback = true;
            }
            node_fs_1.default.renameSync(stagedDbPath, this.dbPath);
            restoredDatabaseInstalled = true;
            if (restoreAssets) {
                node_fs_1.default.renameSync(stagedAssetsPath, this.businessAssetsDir);
                restoredAssetsInstalled = true;
            }
            this.db = new connection_1.DbClient(this.dbPath);
            await (0, migrations_1.runMigrations)(this.db, { backupDir: dir });
            const check = this.db.verifyIntegrity();
            if (!check.ok) {
                throw new errors_1.AppError('BACKUP_ERROR', 'Post-restore integrity verification failed; rolling back.');
            }
            (0, helpers_1.writeAuditLog)(this.db, {
                businessId: this.activeBusinessId,
                userId: actor.id,
                username: actor.username,
                action: 'BACKUP_RESTORED',
                entityType: 'system',
                summary: `Restored database from ${node_path_1.default.basename(filePath)}`,
            });
            if (assetsMovedToRollback)
                cleanupPath(rollbackAssetsPath, true);
            cleanupPath(rollbackDbPath);
            return { preRestoreBackupPath };
        }
        catch (err) {
            let rollbackError;
            try {
                if (!this.db.isClosed)
                    this.db.close();
                for (const suffix of ['-wal', '-shm']) {
                    const walFile = `${this.dbPath}${suffix}`;
                    if (node_fs_1.default.existsSync(walFile))
                        node_fs_1.default.rmSync(walFile);
                }
                if (restoredDatabaseInstalled && node_fs_1.default.existsSync(this.dbPath))
                    node_fs_1.default.rmSync(this.dbPath);
                if (databaseMovedToRollback && node_fs_1.default.existsSync(rollbackDbPath))
                    node_fs_1.default.renameSync(rollbackDbPath, this.dbPath);
                if (restoredAssetsInstalled && node_fs_1.default.existsSync(this.businessAssetsDir)) {
                    node_fs_1.default.rmSync(this.businessAssetsDir, { recursive: true, force: true });
                }
                if (assetsMovedToRollback && node_fs_1.default.existsSync(rollbackAssetsPath)) {
                    node_fs_1.default.renameSync(rollbackAssetsPath, this.businessAssetsDir);
                }
                this.db = new connection_1.DbClient(this.dbPath);
            }
            catch (restoreErr) {
                rollbackError = restoreErr;
            }
            cleanupPath(stagedDbPath);
            cleanupPath(stagedAssetsPath, true);
            if (rollbackError) {
                throw new errors_1.AppError('BACKUP_ERROR', `Backup restoration failed and automatic rollback could not complete. Preserve the pre-restore backup at ${preRestoreBackupPath} and contact support.`, rollbackError instanceof Error ? rollbackError.message : String(rollbackError), 500);
            }
            if (err instanceof errors_1.AppError)
                throw err;
            throw new errors_1.AppError('BACKUP_ERROR', 'Backup restoration failed. Your previous database was preserved.', err instanceof Error ? err.message : String(err));
        }
        finally {
            cleanupPath(verified.tempSqlitePath);
            cleanupPath(stagedDbPath);
            cleanupPath(stagedAssetsPath, true);
        }
    }
    shutdown() {
        if (this.scheduledBackupTimer) {
            clearInterval(this.scheduledBackupTimer);
            this.scheduledBackupTimer = null;
        }
        if (this.db && !this.db.isClosed) {
            this.db.close();
        }
    }
}
exports.AppContext = AppContext;
//# sourceMappingURL=appContext.js.map