import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { DbClient } from '../../database/connection';
import { runMigrations } from '../../database/migrations';
import { RotatingLogger } from './logger';
import {
  createVerifiedBackup,
  getBusinessProfile,
  verifyBackupFile,
} from '../../database/repositories/settingsBackupRepo';
import { hasSetupCompleted } from '../../database/repositories/authRepo';
import { writeAuditLog } from '../../database/repositories/helpers';
import { AppError } from '../../database/errors';
import type { UserSession } from '../shared/types';
import { toISTDateString } from '../shared/calculations';

export class AppContext {
  public readonly userDataDir: string;
  public readonly appRootDir: string;
  public readonly dbPath: string;
  public readonly defaultBackupDir: string;
  public readonly businessAssetsDir: string;
  public readonly logger: RotatingLogger;
  public db!: DbClient;
  public currentSession: UserSession | null = null;
  public activeBusinessId = 1;
  private scheduledBackupTimer: NodeJS.Timeout | null = null;

  constructor(options: { userDataDir: string; appRootDir: string; dbFilename?: string }) {
    this.userDataDir = options.userDataDir;
    this.appRootDir = options.appRootDir;
    this.dbPath = path.join(this.userDataDir, 'data', options.dbFilename ?? 'code-fusion-projects.sqlite');
    this.defaultBackupDir = path.join(this.userDataDir, 'backups');
    this.businessAssetsDir = path.join(this.userDataDir, 'business-assets');
    this.logger = new RotatingLogger(path.join(this.userDataDir, 'logs'));

    fs.mkdirSync(path.dirname(this.dbPath), { recursive: true });
    fs.mkdirSync(this.defaultBackupDir, { recursive: true });
    fs.mkdirSync(this.businessAssetsDir, { recursive: true });
  }

  public async initialize(): Promise<void> {
    this.db = new DbClient(this.dbPath);
    const migResult = await runMigrations(this.db, { backupDir: this.defaultBackupDir });
    this.logger.log('INFO', 'DB', `Database initialized at ${this.dbPath} (schema v${migResult.currentVersion})`);

    const integrity = this.db.verifyIntegrity();
    if (!integrity.ok) {
      this.logger.log('ERROR', 'DB', 'Startup integrity check failed', integrity);
      throw new AppError(
        'DB_CORRUPT',
        `Database integrity verification failed (${integrity.integrityResult}). Use Backup & Restore to recover.`
      );
    }

    if (hasSetupCompleted(this.db)) {
      const firstBiz = this.db.get<{ id: number }>(`SELECT id FROM businesses WHERE is_active = 1 ORDER BY id ASC LIMIT 1`);
      if (firstBiz) {
        this.activeBusinessId = firstBiz.id;
        const backupSchedule = getBusinessProfile(this.db, this.activeBusinessId).backupSchedule;
        if (backupSchedule !== 'manual') {
          await this.runStartupBackupSafe();
        }
        this.startBackupSchedule();
      }
    }
  }

  public getBackupDirectory(businessId = this.activeBusinessId): string {
    try {
      const profile = getBusinessProfile(this.db, businessId);
      if (profile.backupDirectory && profile.backupDirectory.trim()) {
        return profile.backupDirectory.trim();
      }
    } catch {
      // fallback
    }
    return this.defaultBackupDir;
  }

  public async runStartupBackupSafe(): Promise<void> {
    try {
      const profile = getBusinessProfile(this.db, this.activeBusinessId);
      const dir = this.getBackupDirectory(this.activeBusinessId);
      await createVerifiedBackup(this.db, {
        businessId: this.activeBusinessId,
        backupType: 'startup',
        backupDir: dir,
        assetsDir: this.businessAssetsDir,
        retentionDays: profile.backupRetentionDays,
      });
      this.logger.log('INFO', 'Backup', `Startup backup verified in ${dir}`);
    } catch (err) {
      this.logger.log('WARN', 'Backup', 'Startup backup encountered an error', err);
    }
  }

  private startBackupSchedule(): void {
    if (this.scheduledBackupTimer) clearInterval(this.scheduledBackupTimer);
    this.scheduledBackupTimer = setInterval(() => {
      this.checkAndRunScheduledBackup().catch((err) => {
        this.logger.log('WARN', 'Backup', 'Scheduled backup error', err);
      });
    }, 30 * 60 * 1000);
  }

  public async checkAndRunScheduledBackup(): Promise<void> {
    if (!hasSetupCompleted(this.db) || this.db.isClosed) return;
    const profile = getBusinessProfile(this.db, this.activeBusinessId);
    if (!['daily', 'weekly', 'monthly'].includes(profile.backupSchedule)) return;

    const [year, month, day] = toISTDateString().split('-').map(Number);
    const periodStart = new Date(Date.UTC(year, month - 1, day));
    if (profile.backupSchedule === 'weekly') {
      const daysSinceMonday = (periodStart.getUTCDay() + 6) % 7;
      periodStart.setUTCDate(periodStart.getUTCDate() - daysSinceMonday);
    } else if (profile.backupSchedule === 'monthly') {
      periodStart.setUTCDate(1);
    }
    const periodStartUtc = new Date(periodStart.getTime() - (5 * 60 + 30) * 60 * 1000).toISOString();
    const alreadyToday = this.db.get<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM backup_history
       WHERE business_id = ? AND backup_type = 'scheduled' AND status = 'success'
         AND integrity_verified = 1 AND created_at >= ?`,
      this.activeBusinessId,
      periodStartUtc
    )?.cnt ?? 0;

    if (alreadyToday === 0) {
      await createVerifiedBackup(this.db, {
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
  public async restoreFromBackup(filePath: string, passphrase?: string): Promise<{ preRestoreBackupPath: string }> {
    if (!this.currentSession) {
      throw new AppError('UNAUTHORIZED', 'You must be signed in to restore a backup.', undefined, 401);
    }

    const verified = await verifyBackupFile(filePath, passphrase);
    const dir = this.getBackupDirectory(this.activeBusinessId);
    let preRestoreBackupPath = '';
    const restoreId = crypto.randomUUID();
    const stagedDbPath = `${this.dbPath}.restore-${restoreId}`;
    const rollbackDbPath = `${this.dbPath}.rollback-${restoreId}`;
    const stagedAssetsPath = `${this.businessAssetsDir}.restore-${restoreId}`;
    const rollbackAssetsPath = `${this.businessAssetsDir}.rollback-${restoreId}`;
    const restoreAssets = Object.keys(verified.assets).length > 0;
    let databaseMovedToRollback = false;
    let restoredDatabaseInstalled = false;
    let assetsMovedToRollback = false;
    let restoredAssetsInstalled = false;
    const cleanupPath = (target: string, recursive = false) => {
      try {
        fs.rmSync(target, { force: true, recursive });
      } catch (cleanupErr) {
        this.logger.log('WARN', 'Backup', 'Restore temporary-file cleanup failed', {
          target,
          error: cleanupErr instanceof Error ? cleanupErr.message : String(cleanupErr),
        });
      }
    };

    try {
      const preRes = await createVerifiedBackup(this.db, {
        businessId: this.activeBusinessId,
        backupType: 'pre_restore',
        backupDir: dir,
        assetsDir: this.businessAssetsDir,
        createdBy: this.currentSession!.id,
      });
      preRestoreBackupPath = preRes.filePath;

      fs.copyFileSync(verified.tempSqlitePath, stagedDbPath, fs.constants.COPYFILE_EXCL);
      if (restoreAssets) {
        fs.mkdirSync(stagedAssetsPath);
        for (const [name, b64] of Object.entries(verified.assets)) {
          const safeName = path.basename(name);
          fs.writeFileSync(path.join(stagedAssetsPath, safeName), Buffer.from(b64, 'base64'), { flag: 'wx' });
        }
      }

      const actor = this.currentSession!;
      this.db.close();
      for (const suffix of ['-wal', '-shm']) {
        const walFile = `${this.dbPath}${suffix}`;
        if (fs.existsSync(walFile)) fs.rmSync(walFile);
      }

      fs.renameSync(this.dbPath, rollbackDbPath);
      databaseMovedToRollback = true;
      if (restoreAssets && fs.existsSync(this.businessAssetsDir)) {
        fs.renameSync(this.businessAssetsDir, rollbackAssetsPath);
        assetsMovedToRollback = true;
      }
      fs.renameSync(stagedDbPath, this.dbPath);
      restoredDatabaseInstalled = true;
      if (restoreAssets) {
        fs.renameSync(stagedAssetsPath, this.businessAssetsDir);
        restoredAssetsInstalled = true;
      }

      this.db = new DbClient(this.dbPath);
      await runMigrations(this.db, { backupDir: dir });
      const check = this.db.verifyIntegrity();
      if (!check.ok) {
        throw new AppError('BACKUP_ERROR', 'Post-restore integrity verification failed; rolling back.');
      }

      writeAuditLog(this.db, {
        businessId: this.activeBusinessId,
        userId: actor.id,
        username: actor.username,
        action: 'BACKUP_RESTORED',
        entityType: 'system',
        summary: `Restored database from ${path.basename(filePath)}`,
      });

      if (assetsMovedToRollback) cleanupPath(rollbackAssetsPath, true);
      cleanupPath(rollbackDbPath);
      return { preRestoreBackupPath };
    } catch (err) {
      let rollbackError: unknown;
      try {
        if (!this.db.isClosed) this.db.close();
        for (const suffix of ['-wal', '-shm']) {
          const walFile = `${this.dbPath}${suffix}`;
          if (fs.existsSync(walFile)) fs.rmSync(walFile);
        }
        if (restoredDatabaseInstalled && fs.existsSync(this.dbPath)) fs.rmSync(this.dbPath);
        if (databaseMovedToRollback && fs.existsSync(rollbackDbPath)) fs.renameSync(rollbackDbPath, this.dbPath);
        if (restoredAssetsInstalled && fs.existsSync(this.businessAssetsDir)) {
          fs.rmSync(this.businessAssetsDir, { recursive: true, force: true });
        }
        if (assetsMovedToRollback && fs.existsSync(rollbackAssetsPath)) {
          fs.renameSync(rollbackAssetsPath, this.businessAssetsDir);
        }
        this.db = new DbClient(this.dbPath);
      } catch (restoreErr) {
        rollbackError = restoreErr;
      }
      cleanupPath(stagedDbPath);
      cleanupPath(stagedAssetsPath, true);
      if (rollbackError) {
        throw new AppError(
          'BACKUP_ERROR',
          `Backup restoration failed and automatic rollback could not complete. Preserve the pre-restore backup at ${preRestoreBackupPath} and contact support.`,
          rollbackError instanceof Error ? rollbackError.message : String(rollbackError),
          500
        );
      }
      if (err instanceof AppError) throw err;
      throw new AppError('BACKUP_ERROR', 'Backup restoration failed. Your previous database was preserved.', err instanceof Error ? err.message : String(err));
    } finally {
      cleanupPath(verified.tempSqlitePath);
      cleanupPath(stagedDbPath);
      cleanupPath(stagedAssetsPath, true);
    }
  }

  public shutdown(): void {
    if (this.scheduledBackupTimer) {
      clearInterval(this.scheduledBackupTimer);
      this.scheduledBackupTimer = null;
    }
    if (this.db && !this.db.isClosed) {
      this.db.close();
    }
  }
}
