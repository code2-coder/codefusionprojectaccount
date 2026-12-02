import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DatabaseSync } from 'node:sqlite';
import { DbClient } from '../../database/connection';
import { AppError, mapSqliteError } from '../../database/errors';
import { runMigrations } from '../../database/migrations';
import * as authRepo from '../../database/repositories/authRepo';
import * as catalogRepo from '../../database/repositories/catalogRepo';
import * as salesRepo from '../../database/repositories/salesRepo';
import * as settingsBackupRepo from '../../database/repositories/settingsBackupRepo';
import * as reportsRepo from '../../database/repositories/reportsRepo';
import { AppContext } from '../../electron/main/appContext';
import type { UserSession } from '../../electron/shared/types';
import { toISTDateString } from '../../electron/shared/calculations';

describe('Critical Failure Recovery, Backup/Restore, Security & 100k Performance', () => {
  let tmpDir: string;
  let ctx: AppContext;
  let owner: UserSession;
  let businessId: number;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cfp-crit-'));
    ctx = new AppContext({ userDataDir: tmpDir, appRootDir: process.cwd() });
    await ctx.initialize();
    const setup = authRepo.completeInitialSetup(ctx.db, {
      businessName: 'Safety Mart',
      ownerName: 'Safety Owner',
      phone: '9000000000',
      email: 'safety@local',
      address: 'Main Street',
      city: 'Mumbai',
      state: 'MH',
      pincode: '400001',
      username: 'owner',
      password: 'password123',
      pin: '4321',
      recoveryQuestion: 'First school?',
      recoveryAnswer: 'St Xavier',
      backupDirectory: path.join(tmpDir, 'backups'),
    });
    owner = setup.session;
    businessId = setup.businessId;
    ctx.currentSession = owner;
    ctx.activeBusinessId = businessId;
  });

  afterEach(() => {
    ctx.shutdown();
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true, maxRetries: 6, retryDelay: 120 });
    } catch {
      // Ignore delayed OS handle cleanup on Windows temp dir
    }
  });

  it('rolls back completely if crash/error occurs mid-transaction (zero partial invoice or stock change)', () => {
    const prod = catalogRepo.createProduct(ctx.db, owner, {
      businessId,
      branchId: owner.branchId,
      name: 'Crash Test Item',
      purchasePricePaise: 5000,
      sellingPricePaise: 8000,
      openingStockMilli: 10000,
    });
    const walkIn = ctx.db.get<{ id: number }>(`SELECT id FROM customers WHERE business_id = ? AND is_walk_in = 1`, businessId)!;

    expect(() => {
      ctx.db.transaction(() => {
        salesRepo.createSale(ctx.db, owner, {
          businessId,
          branchId: owner.branchId,
          customerId: walkIn.id,
          customerName: 'Walk-in Customer',
          customerPhone: '',
          invoiceTitle: 'CASH BILL',
          saleDate: new Date().toISOString(),
          items: [
            {
              productId: prod.id,
              productName: prod.name,
              sku: '',
              barcode: '',
              unitName: 'pcs',
              quantityMilli: 3000,
              ratePaise: 8000,
              discountType: 'none',
              discountValue: 0,
            },
          ],
          overallDiscountType: 'none',
          overallDiscountValue: 0,
          autoRoundOff: false,
          paidPaise: 24000,
          paymentMethod: 'cash',
          notes: '',
          status: 'completed',
          idempotencyKey: 'crash-sale-1',
        });
        throw new Error('SIMULATED_POWER_LOSS');
      });
    }).toThrow();

    expect(ctx.db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM sales`)?.cnt).toBe(0);
    expect(catalogRepo.getProductById(ctx.db, businessId, prod.id).currentStockMilli).toBe(10000);
  });

  it('prevents duplicate sale & duplicate payment submissions via idempotency keys and unique invoice constraints', () => {
    const prod = catalogRepo.createProduct(ctx.db, owner, {
      businessId,
      branchId: owner.branchId,
      name: 'Idempotent Item',
      purchasePricePaise: 5000,
      sellingPricePaise: 10000,
      openingStockMilli: 20000,
    });
    const walkIn = ctx.db.get<{ id: number }>(`SELECT id FROM customers WHERE business_id = ? AND is_walk_in = 1`, businessId)!;

    const payload = {
      businessId,
      branchId: owner.branchId,
      customerId: walkIn.id,
      customerName: 'Walk-in Customer',
      customerPhone: '',
      invoiceTitle: 'CASH BILL' as const,
      saleDate: new Date().toISOString(),
      items: [
        {
          productId: prod.id,
          productName: prod.name,
          sku: '',
          barcode: '',
          unitName: 'pcs',
          quantityMilli: 2000,
          ratePaise: 10000,
          discountType: 'none' as const,
          discountValue: 0,
        },
      ],
      overallDiscountType: 'none' as const,
      overallDiscountValue: 0,
      autoRoundOff: false,
      paidPaise: 20000,
      paymentMethod: 'cash' as const,
      notes: '',
      status: 'completed' as const,
      idempotencyKey: 'double-click-key',
    };

    const s1 = salesRepo.createSale(ctx.db, owner, payload);
    const s2 = salesRepo.createSale(ctx.db, owner, payload);
    expect(s1.id).toBe(s2.id);
    expect(s1.invoice_number).toBe(s2.invoice_number);
    expect(catalogRepo.getProductById(ctx.db, businessId, prod.id).currentStockMilli).toBe(18000);

    // Direct duplicate invoice_number insertion is blocked by UNIQUE constraint
    expect(() =>
      ctx.db.run(
        `INSERT INTO sales (business_id, branch_id, invoice_number, sale_date, customer_id, customer_name, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'Dup', ?, ?)`,
        businessId,
        owner.branchId,
        String(s1.invoice_number),
        new Date().toISOString(),
        walkIn.id,
        new Date().toISOString(),
        new Date().toISOString()
      )
    ).toThrow(AppError);
  });

  it('handles database locked (SQLITE_BUSY) and disk-full (SQLITE_FULL) errors cleanly', () => {
    const locker = new DatabaseSync(ctx.dbPath, { timeout: 100 });
    locker.exec('BEGIN EXCLUSIVE;');
    const shortTimeoutDb = new DbClient(ctx.dbPath, { timeoutMs: 50 });
    try {
      let caught: AppError | null = null;
      try {
        shortTimeoutDb.run(`UPDATE businesses SET name = 'Blocked' WHERE id = ?`, businessId);
      } catch (e) {
        caught = e as AppError;
      }
      expect(caught).toBeInstanceOf(AppError);
      expect(caught?.code).toBe('DB_LOCKED');
    } finally {
      shortTimeoutDb.close();
      locker.exec('ROLLBACK;');
      locker.close();
    }

    const diskFullErr = mapSqliteError(Object.assign(new Error('database or disk is full'), { code: 'SQLITE_FULL' }));
    expect(diskFullErr.code).toBe('DISK_FULL');
    expect(diskFullErr.userMessage).toContain('disk space');
  });

  it('creates verified encrypted & plain backups, rejects corrupted restores, and performs rollback-safe restore', async () => {
    const prod = catalogRepo.createProduct(ctx.db, owner, {
      businessId,
      branchId: owner.branchId,
      name: 'Before Backup Item',
      purchasePricePaise: 1000,
      sellingPricePaise: 2000,
      openingStockMilli: 5000,
    });

    const backupInProgress = settingsBackupRepo.createVerifiedBackup(ctx.db, {
      businessId,
      backupType: 'manual',
      backupDir: path.join(tmpDir, 'backups'),
      passphrase: 'StrongBackupPassword!',
      createdBy: owner.id,
    });
    await expect(settingsBackupRepo.createVerifiedBackup(ctx.db, {
      businessId,
      backupType: 'manual',
      backupDir: path.join(tmpDir, 'backups'),
      passphrase: 'StrongBackupPassword!',
      createdBy: owner.id,
    })).rejects.toThrow(/already running/i);
    const encBackup = await backupInProgress;
    expect(fs.readFileSync(encBackup.filePath).subarray(0, 8).toString('utf8')).toBe('CFPBAK02');
    expect(encBackup.isEncrypted).toBe(true);
    expect(encBackup.integrityVerified).toBe(true);

    const legacySqlitePath = path.join(tmpDir, 'legacy-source.sqlite');
    await ctx.db.onlineBackup(legacySqlitePath);
    const legacySqlite = fs.readFileSync(legacySqlitePath);
    const legacySalt = crypto.randomBytes(16);
    const legacyIv = crypto.randomBytes(12);
    const legacyPayload = zlib.gzipSync(Buffer.from(JSON.stringify({
      version: 1,
      createdAt: new Date().toISOString(),
      sqliteBase64: legacySqlite.toString('base64'),
      sqliteSha256: crypto.createHash('sha256').update(legacySqlite).digest('hex'),
      assets: {},
    })));
    const legacyCipher = crypto.createCipheriv(
      'aes-256-gcm',
      crypto.scryptSync('LegacyBackupPassword!', legacySalt, 32),
      legacyIv
    );
    const legacyEncrypted = Buffer.concat([legacyCipher.update(legacyPayload), legacyCipher.final()]);
    const legacyArchivePath = path.join(tmpDir, 'legacy.cfpbak');
    fs.writeFileSync(legacyArchivePath, Buffer.concat([
      Buffer.from('CFPBAK01'),
      legacySalt,
      legacyIv,
      legacyCipher.getAuthTag(),
      legacyEncrypted,
    ]));
    const legacyVerified = await settingsBackupRepo.verifyBackupFile(legacyArchivePath, 'LegacyBackupPassword!');
    expect(legacyVerified.valid).toBe(true);
    fs.rmSync(legacyVerified.tempSqlitePath, { force: true });

    const futureSchemaPath = path.join(tmpDir, 'future-schema.sqlite');
    await ctx.db.onlineBackup(futureSchemaPath);
    const futureSchemaDb = new DbClient(futureSchemaPath);
    const currentSchemaVersion = futureSchemaDb.get<{ version: number }>(
      `SELECT MAX(version) AS version FROM schema_migrations`
    )!.version;
    futureSchemaDb.run(
      `INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (?, ?, ?, ?)`,
      currentSchemaVersion + 1,
      'future-schema',
      'future-checksum',
      new Date().toISOString()
    );
    futureSchemaDb.close();
    await expect(settingsBackupRepo.verifyBackupFile(futureSchemaPath)).rejects.toThrow(/schema version/i);

    // Wrong passphrase must fail cleanly without touching live DB
    await expect(ctx.restoreFromBackup(encBackup.filePath, 'WrongPass')).rejects.toThrow(/passphrase|corrupted/i);

    // Corrupted / invalid file must fail cleanly without touching live DB
    const badFile = path.join(tmpDir, 'corrupt.sqlite');
    fs.writeFileSync(badFile, 'NOT A VALID SQLITE DATABASE');
    await expect(ctx.restoreFromBackup(badFile)).rejects.toThrow();

    // Mutate DB AFTER backup, then restore from encrypted backup -> item created after backup must disappear!
    catalogRepo.createProduct(ctx.db, owner, {
      businessId,
      branchId: owner.branchId,
      name: 'Post Backup Item',
      purchasePricePaise: 1000,
      sellingPricePaise: 2000,
      openingStockMilli: 5000,
    });
    expect(catalogRepo.listProducts(ctx.db, { businessId }).total).toBe(1 + 1);

    const restoreRes = await ctx.restoreFromBackup(encBackup.filePath, 'StrongBackupPassword!');
    expect(fs.existsSync(restoreRes.preRestoreBackupPath)).toBe(true);

    const afterRestore = catalogRepo.listProducts(ctx.db, { businessId });
    expect(afterRestore.total).toBe(1);
    expect(afterRestore.items[0].id).toBe(prod.id);
  });

  it('runs weekly and monthly automatic backups only once per local calendar period', async () => {
    const backupDir = path.join(tmpDir, 'periodic-backups');
    ctx.db.run(
      `UPDATE business_settings SET backup_schedule = 'monthly', backup_directory = ? WHERE business_id = ?`,
      backupDir,
      businessId
    );

    await ctx.checkAndRunScheduledBackup();
    await ctx.checkAndRunScheduledBackup();

    expect(ctx.db.get<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM backup_history
       WHERE business_id = ? AND backup_type = 'scheduled' AND status = 'success' AND integrity_verified = 1`,
      businessId
    )?.cnt).toBe(1);

    ctx.db.run(`DELETE FROM backup_history WHERE business_id = ? AND backup_type = 'scheduled'`, businessId);
    ctx.db.run(`UPDATE business_settings SET backup_schedule = 'weekly' WHERE business_id = ?`, businessId);
    expect(ctx.db.get<{ backup_schedule: string }>(
      `SELECT backup_schedule FROM business_settings WHERE business_id = ?`,
      businessId
    )?.backup_schedule).toBe('weekly');
    expect(ctx.db.get<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM backup_history WHERE business_id = ? AND backup_type = 'scheduled'`,
      businessId
    )?.cnt).toBe(0);
    await ctx.checkAndRunScheduledBackup();
    await ctx.checkAndRunScheduledBackup();
    expect(ctx.db.get<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM backup_history
       WHERE business_id = ? AND backup_type = 'scheduled' AND status = 'success' AND integrity_verified = 1`,
      businessId
    )?.cnt).toBe(1);
  });

  it('handles 100,000 transaction records with fast indexed pagination and aggregation', () => {
    const prod = catalogRepo.createProduct(ctx.db, owner, {
      businessId,
      branchId: owner.branchId,
      name: 'High Volume Item',
      purchasePricePaise: 5000,
      sellingPricePaise: 10000,
      openingStockMilli: 500000000,
    });
    const walkIn = ctx.db.get<{ id: number }>(`SELECT id FROM customers WHERE business_id = ? AND is_walk_in = 1`, businessId)!;
    const today = toISTDateString();
    const now = new Date().toISOString();

    ctx.db.transaction(() => {
      const insertSale = ctx.db.raw.prepare(
        `INSERT INTO sales (business_id, branch_id, invoice_number, invoice_title, sale_date, customer_id, customer_name, subtotal_paise, total_paise, paid_paise, balance_paise, total_cost_paise, payment_method, payment_status, status, created_by, created_at, updated_at)
         VALUES (?, ?, ?, 'CASH BILL', ?, ?, 'Walk-in Customer', 10000, 10000, 10000, 0, 5000, 'cash', 'paid', 'completed', ?, ?, ?)`
      );
      const insertItem = ctx.db.raw.prepare(
        `INSERT INTO sale_items (sale_id, product_id, product_name, quantity_milli, rate_paise, cost_price_snapshot_paise, line_total_paise, line_cost_paise, sort_order)
         VALUES (?, ?, ?, 1000, 10000, 5000, 10000, 5000, 0)`
      );
      for (let i = 1; i <= 100000; i += 1) {
        const res = insertSale.run(businessId, owner.branchId, `PERF-${String(i).padStart(6, '0')}`, `${today}T10:00:00.000Z`, walkIn.id, owner.id, now, now);
        if (i <= 5000) {
          insertItem.run(res.lastInsertRowid, prod.id, prod.name);
        }
      }
    });

    const t0 = performance.now();
    const page = salesRepo.listSales(ctx.db, { businessId, limit: 50, offset: 50000 });
    const dash = reportsRepo.getDashboardMetrics(ctx.db, { businessId, dateFrom: today, dateTo: today });
    const elapsedMs = performance.now() - t0;

    expect(page.total).toBe(100000);
    expect(page.items.length).toBe(50);
    expect(dash.cards.todaySalesPaise).toBe(100000 * 10000);
    expect(elapsedMs).toBeLessThan(1500);
  });
});
