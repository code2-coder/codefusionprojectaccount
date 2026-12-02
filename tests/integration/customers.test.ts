import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DbClient } from '../../database/connection';
import { runMigrations } from '../../database/migrations';
import * as authRepo from '../../database/repositories/authRepo';
import * as partiesFinanceRepo from '../../database/repositories/partiesFinanceRepo';
import { validateCustomerPhotoPath } from '../../electron/ipc/customerPhoto';
import type { UserSession } from '../../electron/shared/types';

describe('Customer profiles and payment allocations', () => {
  let tmpDir: string;
  let db: DbClient;
  let owner: UserSession;
  let businessId: number;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cfp-customer-'));
    db = new DbClient(path.join(tmpDir, 'customers.sqlite'));
    await runMigrations(db);
    const setup = authRepo.completeInitialSetup(db, {
      businessName: 'Customer Test Mart',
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

  it('automatically assigns unique sequential customer codes and preserves them on edit', () => {
    const first = partiesFinanceRepo.saveCustomer(db, owner, {
      businessId,
      name: 'First Auto Customer',
    });
    const manuallyCoded = partiesFinanceRepo.saveCustomer(db, owner, {
      businessId,
      name: 'Imported Customer',
      customerCode: 'CUS-00008',
    });
    const next = partiesFinanceRepo.saveCustomer(db, owner, {
      businessId,
      name: 'Next Auto Customer',
    });

    expect(first.customerCode).toBe('CUS-00001');
    expect(manuallyCoded.customerCode).toBe('CUS-00008');
    expect(next.customerCode).toBe('CUS-00009');

    const updated = partiesFinanceRepo.saveCustomer(db, owner, {
      id: first.id,
      businessId,
      name: 'First Auto Customer Updated',
    });
    expect(updated.customerCode).toBe('CUS-00001');
  });

  it('saves customer profile fields and does not duplicate opening ledger entries on edit', () => {
    const customer = partiesFinanceRepo.saveCustomer(db, owner, {
      businessId,
      name: 'Asha Stores',
      phone: '+91 98765 43210',
      customerCode: 'AS-01',
      customerType: 'business',
      openingBalancePaise: 25000,
      openingBalanceType: 'payable',
      billingAddress: {
        line1: '12 Market Road',
        line2: '',
        landmark: 'Near bus stop',
        area: 'Camp',
        city: 'Pune',
        district: 'Pune',
        state: 'Maharashtra',
        country: 'India',
        pincode: '411001',
      },
      shippingSameAsBilling: true,
      customerTags: ['wholesale', 'priority'],
    });

    expect(customer.currentBalancePaise).toBe(-25000);
    expect(customer.openingBalanceType).toBe('payable');
    expect(customer.customerCode).toBe('AS-01');
    expect(customer.billingAddress.city).toBe('Pune');
    expect(customer.customerTags).toEqual(['wholesale', 'priority']);

    partiesFinanceRepo.saveCustomer(db, owner, {
      id: customer.id,
      businessId,
      name: 'Asha Stores',
      phone: customer.phone,
      customerCode: customer.customerCode,
      customerType: customer.customerType,
      openingBalanceType: 'receivable',
      billingAddress: customer.billingAddress,
      shippingSameAsBilling: true,
      customerTags: customer.customerTags,
      notes: 'Updated notes',
    });

    expect(db.get<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM customer_ledger WHERE customer_id = ? AND entry_type = 'opening'`,
      customer.id
    )?.cnt).toBe(1);
    expect(partiesFinanceRepo.getCustomerDetails(db, businessId, customer.id).customer.currentBalancePaise).toBe(-25000);
    expect(partiesFinanceRepo.getCustomerDetails(db, businessId, customer.id).customer.openingBalanceType).toBe('payable');

    expect(() => partiesFinanceRepo.saveCustomer(db, owner, {
      businessId,
      name: 'Asha Retail',
      phone: customer.phone,
    })).toThrow(/Possible duplicate customer found/);
  });

  it('allocates receipts to opening balances and advances atomically and is idempotent', () => {
    const customer = partiesFinanceRepo.saveCustomer(db, owner, {
      businessId,
      name: 'Mira Traders',
      phone: '9876543210',
      openingBalancePaise: 10000,
    });
    const paymentInput = {
      businessId,
      customerId: customer.id,
      paymentDate: '2026-11-29',
      amountPaise: 15000,
      paymentMethod: 'cash' as const,
      idempotencyKey: 'customer-payment-once',
    };

    const payment = partiesFinanceRepo.receiveCustomerPayment(db, owner, paymentInput);
    expect(payment.paymentId).toBeGreaterThan(0);
    expect(db.all<{ allocation_type: string; amount_paise: number }>(
      `SELECT allocation_type, amount_paise FROM customer_payment_allocations
       WHERE payment_id = ? ORDER BY allocation_type`,
      payment.paymentId
    )).toEqual([
      { allocation_type: 'advance', amount_paise: 5000 },
      { allocation_type: 'opening_balance', amount_paise: 10000 },
    ]);

    const retry = partiesFinanceRepo.receiveCustomerPayment(db, owner, paymentInput);
    expect(retry).toEqual({ paymentId: payment.paymentId, duplicate: true });
    expect(db.get<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM sale_payments WHERE idempotency_key = ?`,
      paymentInput.idempotencyKey
    )?.cnt).toBe(1);
    expect(partiesFinanceRepo.getCustomerDetails(db, businessId, customer.id).customer.currentBalancePaise).toBe(-5000);
  });

  it('returns the complete ledger history for customer statements', () => {
    const customer = partiesFinanceRepo.saveCustomer(db, owner, {
      businessId,
      name: 'Northside Supplies',
      phone: '9876543210',
    });
    const now = new Date().toISOString();
    for (let index = 0; index < 205; index += 1) {
      db.run(
        `INSERT INTO customer_ledger (
        business_id, customer_id, entry_date, entry_type, balance_after_paise, created_at
        ) VALUES (?, ?, ?, 'adjustment', 0, ?)`,
        businessId,
        customer.id,
        `2026-01-${String((index % 28) + 1).padStart(2, '0')}`,
        now
      );
    }

    expect(partiesFinanceRepo.getCustomerDetails(db, businessId, customer.id).ledger).toHaveLength(205);
  });

  it('accepts customer photos only from the business assets directory', () => {
    const assetsDir = path.join(tmpDir, 'business-assets');
    const outsidePath = path.join(tmpDir, 'outside.png');
    fs.mkdirSync(assetsDir);
    const savedPhoto = path.join(assetsDir, 'customer-1.png');
    fs.writeFileSync(savedPhoto, 'image');
    fs.writeFileSync(outsidePath, 'image');

    expect(validateCustomerPhotoPath(assetsDir, savedPhoto)).toBe(fs.realpathSync(savedPhoto));
    expect(() => validateCustomerPhotoPath(assetsDir, outsidePath)).toThrow(/business assets folder/);
    expect(() => validateCustomerPhotoPath(assetsDir, path.join(assetsDir, 'missing.png'))).toThrow(/image picker/);
  });
});
