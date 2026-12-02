import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DbClient } from '../../database/connection';
import { runMigrations } from '../../database/migrations';
import * as authRepo from '../../database/repositories/authRepo';
import * as partiesFinanceRepo from '../../database/repositories/partiesFinanceRepo';
import type { UserSession } from '../../electron/shared/types';

describe('Supplier creation', () => {
  let tmpDir: string;
  let db: DbClient;
  let owner: UserSession;
  let businessId: number;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cfp-supplier-'));
    db = new DbClient(path.join(tmpDir, 'suppliers.sqlite'));
    await runMigrations(db);
    const setup = authRepo.completeInitialSetup(db, {
      businessName: 'Supplier Test Mart',
      ownerName: 'Test Owner',
      phone: '9999999999',
      email: 'test@local',
      address: '1 Market Road',
      city: 'Pune',
      state: 'Maharashtra',
      pincode: '411001',
      username: 'owner',
      password: 'password123',
      recoveryQuestion: 'Shop city?',
      recoveryAnswer: 'Pune',
    });
    owner = setup.session;
    businessId = setup.businessId;
  });

  afterEach(() => {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('creates coded suppliers, records opening payable separately, and persists after restart', async () => {
    const supplier = partiesFinanceRepo.saveSupplier(db, owner, {
      businessId,
      name: '  Metro Apparels  ',
      contactPerson: '  Asha Rao ',
      phone: ' 9876543210 ',
      email: ' accounts@example.test ',
      address: '  12 Market Road  ',
      openingBalancePaise: 12345,
      notes: '  Seasonal supplier ',
    });

    expect(supplier).toMatchObject({
      supplierCode: 'SUP-00001',
      name: 'Metro Apparels',
      contactPerson: 'Asha Rao',
      phone: '9876543210',
      email: 'accounts@example.test',
      address: '12 Market Road',
      openingBalancePaise: 12345,
      currentBalancePaise: 12345,
      notes: 'Seasonal supplier',
    });
    expect(db.all(`SELECT id FROM purchases WHERE supplier_id = ?`, supplier.id)).toHaveLength(0);
    expect(db.all<{ entry_type: string; credit_paise: number }>(
      `SELECT entry_type, credit_paise FROM supplier_ledger WHERE supplier_id = ?`,
      supplier.id
    )).toEqual([{ entry_type: 'opening', credit_paise: 12345 }]);

    partiesFinanceRepo.saveSupplier(db, owner, {
      id: supplier.id,
      businessId,
      name: supplier.name,
      phone: supplier.phone,
      openingBalancePaise: 999999,
    });
    expect(partiesFinanceRepo.getSupplierDetails(db, businessId, supplier.id).supplier).toMatchObject({
      openingBalancePaise: 12345,
      currentBalancePaise: 12345,
    });
    expect(db.all(`SELECT id FROM supplier_ledger WHERE supplier_id = ?`, supplier.id)).toHaveLength(1);

    partiesFinanceRepo.saveSupplier(db, owner, { businessId, name: 'Second Supplier' });
    expect(partiesFinanceRepo.listSuppliers(db, { businessId }).items.map((item) => item.supplierCode)).toContain('SUP-00002');

    db.close();
    db = new DbClient(path.join(tmpDir, 'suppliers.sqlite'));
    await runMigrations(db);
    expect(partiesFinanceRepo.listSuppliers(db, { businessId }).items[0]).toMatchObject({
      id: supplier.id,
      supplierCode: 'SUP-00001',
      currentBalancePaise: 12345,
    });
  });

  it('rejects invalid and duplicate supplier data without writing records', () => {
    const save = (input: {
      name: string;
      phone?: string;
      email?: string;
      openingBalancePaise?: number;
    }) => partiesFinanceRepo.saveSupplier(db, owner, { businessId, ...input });

    expect(() => save({ name: ' ' })).toThrow(/Supplier name is required/);
    expect(() => save({ name: 'Invalid Phone', phone: '12345' })).toThrow(/10-digit/);
    expect(() => save({ name: 'Invalid Email', email: 'not-an-email' })).toThrow(/valid email/);
    expect(() => save({ name: 'Negative Balance', openingBalancePaise: -1 })).toThrow(/non-negative/);

    save({ name: 'Existing Supplier', phone: '9876543210' });
    expect(() => save({ name: 'Different Supplier', phone: '9876543210' })).toThrow(/phone number already exists/);
    expect(() => save({ name: ' existing supplier ' })).toThrow(/name already exists/);
    expect(partiesFinanceRepo.listSuppliers(db, { businessId }).total).toBe(1);
  });

  it('rolls back a failed database write', () => {
    expect(() => partiesFinanceRepo.saveSupplier(db, owner, {
      businessId: -1,
      name: 'Cannot Persist',
    })).toThrow();
    expect(db.get<{ count: number }>(
      `SELECT COUNT(*) AS count FROM suppliers WHERE name = 'Cannot Persist'`
    )?.count).toBe(0);
  });
});
