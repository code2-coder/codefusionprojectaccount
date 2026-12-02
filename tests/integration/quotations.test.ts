import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DbClient } from '../../database/connection';
import { runMigrations } from '../../database/migrations';
import * as authRepo from '../../database/repositories/authRepo';
import * as catalogRepo from '../../database/repositories/catalogRepo';
import * as salesRepo from '../../database/repositories/salesRepo';
import type { UserSession } from '../../electron/shared/types';

describe('Quotation editing', () => {
  let tmpDir: string;
  let db: DbClient;
  let owner: UserSession;
  let businessId: number;
  let product: ReturnType<typeof catalogRepo.createProduct>;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cfp-quotation-'));
    db = new DbClient(path.join(tmpDir, 'quotations.sqlite'));
    await runMigrations(db);
    const setup = authRepo.completeInitialSetup(db, {
      businessName: 'Quotation Test Mart',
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
    product = catalogRepo.createProduct(db, owner, {
      businessId,
      branchId: owner.branchId,
      name: 'Quotation Item',
      purchasePricePaise: 5000,
      sellingPricePaise: 10000,
    });
  });

  afterEach(() => {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const quotationInput = () => ({
    customerId: null,
    customerName: 'Asha Stores',
    customerPhone: '9876543210',
    quoteDate: '2026-12-01T00:00:00.000Z',
    validUntil: '2026-12-31',
    items: [{
      productId: product.id,
      productName: product.name,
      description: 'Initial quotation detail',
      unitName: 'pcs',
      quantityMilli: 1000,
      ratePaise: 10000,
      discountType: 'none' as const,
      discountValue: 0,
    }],
    overallDiscountType: 'none' as const,
    overallDiscountValue: 0,
    autoRoundOff: true,
    notes: 'Original note',
  });

  it('updates quote details and replaces item rows without changing the quote number', () => {
    const created = salesRepo.createQuotation(db, owner, {
      ...quotationInput(),
      businessId,
      branchId: owner.branchId,
      status: 'sent',
    });
    const updated = salesRepo.updateQuotation(db, owner, businessId, Number(created.id), {
      ...quotationInput(),
      customerName: '  Asha Retail  ',
      quoteDate: '2026-12-02T00:00:00.000Z',
      validUntil: '2027-01-15',
      notes: '  Updated note  ',
      items: [{
        ...quotationInput().items[0],
        description: 'Updated quotation detail',
        quantityMilli: 2000,
        ratePaise: 12500,
      }],
    });

    expect(updated.quote_number).toBe(created.quote_number);
    expect(updated.customer_name).toBe('Asha Retail');
    expect(updated.quote_date).toBe('2026-12-02T00:00:00.000Z');
    expect(updated.valid_until).toBe('2027-01-15');
    expect(updated.notes).toBe('Updated note');
    expect(updated.total_paise).toBe(25000);
    expect(updated.items).toHaveLength(1);
    expect(updated.items[0].description).toBe('Updated quotation detail');
    expect(updated.items[0].line_total_paise).toBe(25000);
    expect(updated.status).toBe('sent');
  });

  it('does not allow converted quotations to be edited', () => {
    const created = salesRepo.createQuotation(db, owner, {
      ...quotationInput(),
      businessId,
      branchId: owner.branchId,
      status: 'sent',
    });
    db.run(`UPDATE quotations SET status = 'converted' WHERE id = ?`, created.id);

    expect(() => salesRepo.updateQuotation(db, owner, businessId, Number(created.id), {
      ...quotationInput(),
      customerName: 'Changed Customer',
    })).toThrow('Only draft or sent quotations can be edited.');

    const unchanged = salesRepo.getQuotationById(db, businessId, Number(created.id));
    expect(unchanged.customer_name).toBe('Asha Stores');
    expect(unchanged.total_paise).toBe(10000);
    expect(unchanged.items).toHaveLength(1);
    expect(unchanged.items[0].line_total_paise).toBe(10000);
  });
});
