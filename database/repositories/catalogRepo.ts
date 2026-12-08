import { randomBytes } from 'node:crypto';
import type { DbClient } from '../connection';
import { AppError } from '../errors';
import { allocateNextNumber, recordStockMovement, writeAuditLog } from './helpers';
import type {
  BarcodeType,
  BrandRecord,
  CategoryRecord,
  ProductRecord,
  UnitRecord,
  UserSession,
} from '../../electron/shared/types';

function mapProductRow(r: Record<string, unknown>): ProductRecord {
  return {
    id: Number(r.id),
    businessId: Number(r.business_id),
    name: String(r.name),
    sku: String(r.sku ?? ''),
    barcode: String(r.barcode ?? ''),
    barcodeType: r.barcode_type === 'EAN13' ? 'EAN13' : 'CODE128',
    barcodeGeneratedAt: r.barcode_generated_at == null ? null : String(r.barcode_generated_at),
    categoryId: r.category_id != null ? Number(r.category_id) : null,
    categoryName: (r.category_name as string | null) ?? null,
    brandId: r.brand_id != null ? Number(r.brand_id) : null,
    brandName: (r.brand_name as string | null) ?? null,
    unitId: r.unit_id != null ? Number(r.unit_id) : null,
    unitName: (r.unit_name as string | null) ?? null,
    unitShortName: (r.unit_short_name as string | null) ?? null,
    purchasePricePaise: Number(r.purchase_price_paise ?? 0),
    sellingPricePaise: Number(r.selling_price_paise ?? 0),
    wholesalePricePaise: Number(r.wholesale_price_paise ?? 0),
    avgCostPaise: Number(r.avg_cost_paise ?? 0),
    openingStockMilli: Number(r.opening_stock_milli ?? 0),
    minStockMilli: Number(r.min_stock_milli ?? 0),
    currentStockMilli: Number(r.current_stock_milli ?? 0),
    description: String(r.description ?? ''),
    imagePath: String(r.image_path ?? ''),
    warrantyMonths: Number(r.warranty_months ?? 0),
    serviceDetails: String(r.service_details ?? ''),
    hsnSac: String(r.hsn_sac ?? ''),
    gstRateBasisPoints: Number(r.gst_rate_basis_points ?? 0),
    isActive: Number(r.is_active) === 1,
    isArchived: Number(r.is_archived) === 1,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

export function listProducts(
  db: DbClient,
  params: {
    businessId: number;
    search?: string;
    categoryId?: number | null;
    brandId?: number | null;
    stockFilter?: 'all' | 'low' | 'out' | 'in_stock';
    includeArchived?: boolean;
    activeOnly?: boolean;
    limit?: number;
    offset?: number;
  }
): { items: ProductRecord[]; total: number } {
  const where: string[] = ['p.business_id = ?'];
  const args: (string | number)[] = [params.businessId];

  if (!params.includeArchived) {
    where.push('p.is_archived = 0');
  }
  if (params.activeOnly) {
    where.push('p.is_active = 1');
  }
  if (params.categoryId) {
    where.push('p.category_id = ?');
    args.push(params.categoryId);
  }
  if (params.brandId) {
    where.push('p.brand_id = ?');
    args.push(params.brandId);
  }
  if (params.stockFilter === 'low') {
    where.push('p.current_stock_milli > 0 AND p.current_stock_milli <= p.min_stock_milli');
  } else if (params.stockFilter === 'out') {
    where.push('p.current_stock_milli <= 0');
  } else if (params.stockFilter === 'in_stock') {
    where.push('p.current_stock_milli > 0');
  }
  if (params.search && params.search.trim()) {
    const q = `%${params.search.trim()}%`;
    where.push('(p.name LIKE ? OR p.sku LIKE ? OR p.barcode LIKE ?)');
    args.push(q, q, q);
  }

  const whereSql = where.join(' AND ');
  const countRow = db.get<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt FROM products p WHERE ${whereSql}`,
    ...args
  );

  const limit = Math.min(500, Math.max(1, params.limit ?? 50));
  const offset = Math.max(0, params.offset ?? 0);

  const rows = db.all<Record<string, unknown>>(
    `SELECT p.*, c.name AS category_name, b.name AS brand_name,
            u.name AS unit_name, u.short_name AS unit_short_name
     FROM products p
     LEFT JOIN categories c ON c.id = p.category_id
     LEFT JOIN brands b ON b.id = p.brand_id
     LEFT JOIN units u ON u.id = p.unit_id
     WHERE ${whereSql}
     ORDER BY p.name ASC, p.id DESC
     LIMIT ? OFFSET ?`,
    ...args,
    limit,
    offset
  );

  return {
    items: rows.map(mapProductRow),
    total: countRow?.cnt ?? 0,
  };
}

export function getProductById(db: DbClient, businessId: number, productId: number): ProductRecord {
  const row = db.get<Record<string, unknown>>(
    `SELECT p.*, c.name AS category_name, b.name AS brand_name,
            u.name AS unit_name, u.short_name AS unit_short_name
     FROM products p
     LEFT JOIN categories c ON c.id = p.category_id
     LEFT JOIN brands b ON b.id = p.brand_id
     LEFT JOIN units u ON u.id = p.unit_id
     WHERE p.id = ? AND p.business_id = ?`,
    productId,
    businessId
  );
  if (!row) throw new AppError('NOT_FOUND', 'Product not found.');
  return mapProductRow(row);
}

export function findProductByBarcodeOrSku(
  db: DbClient,
  businessId: number,
  code: string
): ProductRecord | null {
  const clean = code.trim();
  if (!clean) return null;
  const row = db.get<Record<string, unknown>>(
    `SELECT p.*, c.name AS category_name, b.name AS brand_name,
            u.name AS unit_name, u.short_name AS unit_short_name
     FROM products p
     LEFT JOIN categories c ON c.id = p.category_id
     LEFT JOIN brands b ON b.id = p.brand_id
     LEFT JOIN units u ON u.id = p.unit_id
     WHERE p.business_id = ? AND (p.barcode = ? OR p.sku = ?)
     ORDER BY CASE
       WHEN p.is_archived = 0 AND p.is_active = 1 AND p.barcode = ? THEN 0
       WHEN p.is_archived = 0 AND p.is_active = 1 THEN 1
       WHEN p.barcode = ? THEN 2
       ELSE 3
     END
     LIMIT 1`,
    businessId,
    clean,
    clean,
    clean,
    clean
  );
  return row ? mapProductRow(row) : null;
}

export interface ProductUpsertInput {
  id?: number;
  businessId: number;
  branchId: number;
  name: string;
  sku?: string;
  barcode?: string;
  barcodeType?: BarcodeType;
  barcodeGeneratedAt?: string | null;
  categoryId?: number | null;
  brandId?: number | null;
  unitId?: number | null;
  purchasePricePaise: number;
  sellingPricePaise: number;
  wholesalePricePaise?: number;
  openingStockMilli?: number;
  minStockMilli?: number;
  description?: string;
  imagePath?: string;
  warrantyMonths?: number;
  serviceDetails?: string;
  hsnSac?: string;
  gstRateBasisPoints?: number;
  isActive?: boolean;
}

function isValidEan13(value: string): boolean {
  if (!/^\d{13}$/.test(value)) return false;
  const checksum = value
    .slice(0, 12)
    .split('')
    .reduce((sum, digit, index) => sum + Number(digit) * (index % 2 === 0 ? 1 : 3), 0);
  return (10 - (checksum % 10)) % 10 === Number(value[12]);
}

function assertValidBarcode(value: string, type: BarcodeType): void {
  if (!value) return;
  if (type === 'EAN13' && !isValidEan13(value)) {
    throw new AppError('VALIDATION_ERROR', 'EAN-13 barcodes must contain 13 digits with a valid check digit.');
  }
  if (type === 'CODE128' && !/^[\x20-\x7e]{1,80}$/.test(value)) {
    throw new AppError('VALIDATION_ERROR', 'Code 128 barcodes must contain 1 to 80 printable ASCII characters.');
  }
}

function generateUniqueBarcode(db: DbClient, businessId: number): string {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidate = (BigInt(`0x${randomBytes(8).toString('hex')}`) % 10000000000000n)
      .toString()
      .padStart(13, '0');
    const existing = db.get<{ id: number }>(
      `SELECT id FROM products WHERE business_id = ? AND barcode = ? AND is_archived = 0 LIMIT 1`,
      businessId,
      candidate
    );
    if (!existing) return candidate;
  }
  throw new AppError('INTERNAL_ERROR', 'Unable to generate a unique barcode. Please try again.');
}

export function createProduct(
  db: DbClient,
  actor: UserSession,
  input: ProductUpsertInput
): ProductRecord {
  if (!input.name.trim()) {
    throw new AppError('VALIDATION_ERROR', 'Product name is required.');
  }
  const purchasePrice = Math.max(0, Math.round(input.purchasePricePaise));
  const sellingPrice = Math.max(0, Math.round(input.sellingPricePaise));
  const wholesalePrice = Math.max(0, Math.round(input.wholesalePricePaise ?? sellingPrice));
  const openingStock = Math.max(0, Math.round(input.openingStockMilli ?? 0));
  const minStock = Math.max(0, Math.round(input.minStockMilli ?? 0));
  const warrantyMonths = Math.max(0, Math.round(input.warrantyMonths ?? 0));
  const gstRateBasisPoints = Math.round(input.gstRateBasisPoints ?? 0);
  const hsnSac = (input.hsnSac ?? '').trim();
  if (!Number.isFinite(gstRateBasisPoints) || gstRateBasisPoints < 0 || gstRateBasisPoints > 2800) {
    throw new AppError('VALIDATION_ERROR', 'GST rate must be between 0% and 28%.');
  }
  if (hsnSac && !/^\d{4,8}$/.test(hsnSac)) {
    throw new AppError('VALIDATION_ERROR', 'HSN/SAC must contain 4 to 8 digits.');
  }
  const now = new Date().toISOString();
  const barcodeType = input.barcodeType ?? 'CODE128';
  const barcode = (input.barcode ?? '').trim() || generateUniqueBarcode(db, input.businessId);
  const barcodeGeneratedAt = input.barcode?.trim()
    ? (input.barcodeGeneratedAt ? now : null)
    : now;
  assertValidBarcode(barcode, barcodeType);

  if (barcode) {
    const dup = db.get<{ id: number }>(
      `SELECT id FROM products WHERE business_id = ? AND barcode = ? AND is_archived = 0`,
      input.businessId,
      barcode
    );
    if (dup) {
      throw new AppError('VALIDATION_ERROR', `Barcode "${barcode}" is already assigned to another active product.`);
    }
  }

  return db.transaction(() => {
    const res = db.run(
      `INSERT INTO products (
        business_id, name, sku, barcode, barcode_type, barcode_generated_at, category_id, brand_id, unit_id,
        purchase_price_paise, selling_price_paise, wholesale_price_paise, avg_cost_paise,
        opening_stock_milli, min_stock_milli, current_stock_milli, description, image_path,
        warranty_months, service_details, hsn_sac, gst_rate_basis_points,
        is_active, is_archived, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
      input.businessId,
      input.name.trim(),
      (input.sku ?? '').trim(),
      barcode,
      barcodeType,
      barcodeGeneratedAt,
      input.categoryId ?? null,
      input.brandId ?? null,
      input.unitId ?? null,
      purchasePrice,
      sellingPrice,
      wholesalePrice,
      purchasePrice,
      openingStock,
      minStock,
      (input.description ?? '').trim(),
      (input.imagePath ?? '').trim(),
      warrantyMonths,
      (input.serviceDetails ?? '').trim(),
      hsnSac,
      gstRateBasisPoints,
      input.isActive === false ? 0 : 1,
      now,
      now
    );

    if (openingStock > 0) {
      recordStockMovement(db, {
        businessId: input.businessId,
        branchId: input.branchId,
        productId: res.lastInsertRowid,
        movementType: 'opening',
        referenceType: 'product',
        referenceId: res.lastInsertRowid,
        referenceNumber: (input.sku ?? '').trim() || `PROD-${res.lastInsertRowid}`,
        qtyDeltaMilli: openingStock,
        unitCostPaise: purchasePrice,
        reason: 'Opening stock on product creation',
        createdBy: actor.id,
        username: actor.username,
      });
    }

    writeAuditLog(db, {
      businessId: input.businessId,
      userId: actor.id,
      username: actor.username,
      action: 'PRODUCT_CREATED',
      entityType: 'product',
      entityId: res.lastInsertRowid,
      summary: `Created product "${input.name.trim()}"`,
    });

    return getProductById(db, input.businessId, res.lastInsertRowid);
  });
}

export function updateProduct(
  db: DbClient,
  actor: UserSession,
  input: ProductUpsertInput & { id: number }
): ProductRecord {
  if (!input.name.trim()) {
    throw new AppError('VALIDATION_ERROR', 'Product name is required.');
  }
  const existing = getProductById(db, input.businessId, input.id);
  const barcode = (input.barcode ?? '').trim();
  const barcodeType = input.barcodeType ?? existing.barcodeType;
  assertValidBarcode(barcode, barcodeType);
  const barcodeGeneratedAt = barcode !== existing.barcode
    ? (input.barcodeGeneratedAt ? new Date().toISOString() : null)
    : existing.barcodeGeneratedAt;
  if (barcode) {
    const dup = db.get<{ id: number }>(
      `SELECT id FROM products WHERE business_id = ? AND barcode = ? AND id != ? AND is_archived = 0`,
      input.businessId,
      barcode,
      input.id
    );
    if (dup) {
      throw new AppError('VALIDATION_ERROR', `Barcode "${barcode}" is already used by another active product.`);
    }
  }

  const now = new Date().toISOString();
  const purchasePrice = Math.max(0, Math.round(input.purchasePricePaise));
  const sellingPrice = Math.max(0, Math.round(input.sellingPricePaise));
  const wholesalePrice = Math.max(0, Math.round(input.wholesalePricePaise ?? sellingPrice));
  const minStock = Math.max(0, Math.round(input.minStockMilli ?? 0));
  const warrantyMonths = Math.max(0, Math.round(input.warrantyMonths ?? 0));
  const gstRateBasisPoints = Math.round(input.gstRateBasisPoints ?? 0);
  const hsnSac = (input.hsnSac ?? '').trim();
  if (!Number.isFinite(gstRateBasisPoints) || gstRateBasisPoints < 0 || gstRateBasisPoints > 2800) {
    throw new AppError('VALIDATION_ERROR', 'GST rate must be between 0% and 28%.');
  }
  if (hsnSac && !/^\d{4,8}$/.test(hsnSac)) {
    throw new AppError('VALIDATION_ERROR', 'HSN/SAC must contain 4 to 8 digits.');
  }
  const stockTarget =
    input.openingStockMilli == null ? null : Math.max(0, Math.round(input.openingStockMilli));

  db.transaction(() => {
    db.run(
      `UPDATE products SET
         name = ?, sku = ?, barcode = ?, barcode_type = ?, barcode_generated_at = ?, category_id = ?, brand_id = ?, unit_id = ?,
         purchase_price_paise = ?, selling_price_paise = ?, wholesale_price_paise = ?,
         avg_cost_paise = CASE WHEN avg_cost_paise = 0 THEN ? ELSE avg_cost_paise END,
         min_stock_milli = ?, description = ?, image_path = ?, warranty_months = ?,
         service_details = ?, hsn_sac = ?, gst_rate_basis_points = ?, is_active = ?, updated_at = ?
       WHERE id = ? AND business_id = ?`,
      input.name.trim(),
      (input.sku ?? '').trim(),
      barcode,
      barcodeType,
      barcodeGeneratedAt,
      input.categoryId ?? null,
      input.brandId ?? null,
      input.unitId ?? null,
      purchasePrice,
      sellingPrice,
      wholesalePrice,
      purchasePrice,
      minStock,
      (input.description ?? '').trim(),
      (input.imagePath ?? '').trim(),
      warrantyMonths,
      (input.serviceDetails ?? '').trim(),
      hsnSac,
      gstRateBasisPoints,
      input.isActive === false ? 0 : 1,
      now,
      existing.id,
      input.businessId
    );

    if (stockTarget != null && stockTarget !== existing.currentStockMilli) {
      const adjNumber = allocateNextNumber(db, input.businessId, 'stock_adjustment');
      const adjRes = db.run(
        `INSERT INTO stock_adjustments (
           business_id, branch_id, adjustment_number, adjustment_date, reason_type,
           notes, created_by, created_at
         ) VALUES (?, ?, ?, ?, 'reconciliation', ?, ?, ?)`,
        input.businessId,
        input.branchId,
        adjNumber,
        now,
        'Stock updated from product edit',
        actor.id,
        now
      );

      const movementRes = recordStockMovement(db, {
        businessId: input.businessId,
        branchId: input.branchId,
        productId: existing.id,
        movementType: 'reconciliation',
        referenceType: 'stock_adjustment',
        referenceId: adjRes.lastInsertRowid,
        referenceNumber: adjNumber,
        qtyDeltaMilli: stockTarget - existing.currentStockMilli,
        unitCostPaise: existing.avgCostPaise || existing.purchasePricePaise,
        reason: 'RECONCILIATION: Stock updated from product edit',
        createdBy: actor.id,
        username: actor.username,
      });

      db.run(
        `INSERT INTO stock_adjustment_items (
           adjustment_id, product_id, previous_qty_milli, adjusted_qty_milli,
           new_qty_milli, unit_cost_paise, notes
         ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        adjRes.lastInsertRowid,
        existing.id,
        existing.currentStockMilli,
        stockTarget - existing.currentStockMilli,
        movementRes.balanceAfterMilli,
        existing.avgCostPaise || existing.purchasePricePaise,
        'Stock updated from product edit'
      );
    }

    writeAuditLog(db, {
      businessId: input.businessId,
      userId: actor.id,
      username: actor.username,
      action: 'PRODUCT_UPDATED',
      entityType: 'product',
      entityId: existing.id,
      summary: `Updated product "${input.name.trim()}"`,
    });
  });

  return getProductById(db, input.businessId, existing.id);
}

export function archiveProduct(
  db: DbClient,
  actor: UserSession,
  businessId: number,
  productId: number,
  archive = true
): ProductRecord {
  const existing = getProductById(db, businessId, productId);
  const now = new Date().toISOString();
  db.transaction(() => {
    db.run(
      `UPDATE products SET is_archived = ?, is_active = ?, updated_at = ? WHERE id = ? AND business_id = ?`,
      archive ? 1 : 0,
      archive ? 0 : 1,
      now,
      productId,
      businessId
    );
    writeAuditLog(db, {
      businessId,
      userId: actor.id,
      username: actor.username,
      action: archive ? 'PRODUCT_ARCHIVED' : 'PRODUCT_RESTORED',
      entityType: 'product',
      entityId: productId,
      summary: `${archive ? 'Archived' : 'Restored'} product "${existing.name}"`,
    });
  });
  return getProductById(db, businessId, productId);
}

export function deleteProduct(
  db: DbClient,
  actor: UserSession,
  businessId: number,
  productId: number
): void {
  db.transaction(() => {
    const product = getProductById(db, businessId, productId);
    const references = db.get<{ total: number }>(
      `SELECT
         (SELECT COUNT(*) FROM quotation_items WHERE product_id = ?) +
         (SELECT COUNT(*) FROM sale_items WHERE product_id = ?) +
         (SELECT COUNT(*) FROM purchase_items WHERE product_id = ?) +
         (SELECT COUNT(*) FROM credit_note_items WHERE product_id = ?) +
         (SELECT COUNT(*) FROM debit_note_items WHERE product_id = ?) +
         (SELECT COUNT(*) FROM stock_adjustment_items WHERE product_id = ?) +
         (SELECT COUNT(*) FROM stock_movements WHERE product_id = ?) AS total`,
      productId,
      productId,
      productId,
      productId,
      productId,
      productId,
      productId
    );

    if (product.currentStockMilli !== 0 || (references?.total ?? 0) > 0) {
      throw new AppError(
        'CONSTRAINT_VIOLATION',
        'This product has stock or transaction history and cannot be permanently deleted. Archive it instead.'
      );
    }

    db.run(
      `DELETE FROM products WHERE id = ? AND business_id = ?`,
      productId,
      businessId
    );
    writeAuditLog(db, {
      businessId,
      userId: actor.id,
      username: actor.username,
      action: 'PRODUCT_DELETED',
      entityType: 'product',
      entityId: productId,
      summary: `Deleted unused product "${product.name}"`,
    });
  });
}

export function duplicateProduct(
  db: DbClient,
  actor: UserSession,
  businessId: number,
  branchId: number,
  productId: number
): ProductRecord {
  const src = getProductById(db, businessId, productId);
  return createProduct(db, actor, {
    businessId,
    branchId,
    name: `${src.name} (Copy)`,
    sku: src.sku ? `${src.sku}-COPY` : '',
    barcode: '',
    categoryId: src.categoryId,
    brandId: src.brandId,
    unitId: src.unitId,
    purchasePricePaise: src.purchasePricePaise,
    sellingPricePaise: src.sellingPricePaise,
    wholesalePricePaise: src.wholesalePricePaise,
    openingStockMilli: 0,
    minStockMilli: src.minStockMilli,
    description: src.description,
    imagePath: src.imagePath,
    warrantyMonths: src.warrantyMonths,
    serviceDetails: src.serviceDetails,
    hsnSac: src.hsnSac,
    gstRateBasisPoints: src.gstRateBasisPoints,
    isActive: true,
  });
}

// Categories CRUD
export function listCategories(db: DbClient, businessId: number): CategoryRecord[] {
  const rows = db.all<Record<string, unknown>>(
    `SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.is_archived = 0) AS product_count
     FROM categories c
     WHERE c.business_id = ?
     ORDER BY c.name ASC`,
    businessId
  );
  return rows.map((r) => ({
    id: Number(r.id),
    businessId: Number(r.business_id),
    name: String(r.name),
    parentId: r.parent_id != null ? Number(r.parent_id) : null,
    description: String(r.description ?? ''),
    isActive: Number(r.is_active) === 1,
    productCount: Number(r.product_count ?? 0),
  }));
}

export function saveCategory(
  db: DbClient,
  actor: UserSession,
  input: { id?: number; businessId: number; name: string; parentId?: number | null; description?: string; isActive?: boolean }
): CategoryRecord {
  const name = input.name.trim();
  if (!name) throw new AppError('VALIDATION_ERROR', 'Category name is required.');
  const now = new Date().toISOString();

  if (input.id) {
    db.run(
      `UPDATE categories SET name = ?, parent_id = ?, description = ?, is_active = ?, updated_at = ?
       WHERE id = ? AND business_id = ?`,
      name,
      input.parentId ?? null,
      (input.description ?? '').trim(),
      input.isActive === false ? 0 : 1,
      now,
      input.id,
      input.businessId
    );
    writeAuditLog(db, {
      businessId: input.businessId,
      userId: actor.id,
      username: actor.username,
      action: 'CATEGORY_UPDATED',
      entityType: 'category',
      entityId: input.id,
      summary: `Updated category "${name}"`,
    });
    return listCategories(db, input.businessId).find((c) => c.id === input.id)!;
  }

  const res = db.run(
    `INSERT INTO categories (business_id, name, parent_id, description, is_active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    input.businessId,
    name,
    input.parentId ?? null,
    (input.description ?? '').trim(),
    input.isActive === false ? 0 : 1,
    now,
    now
  );
  writeAuditLog(db, {
    businessId: input.businessId,
    userId: actor.id,
    username: actor.username,
    action: 'CATEGORY_CREATED',
    entityType: 'category',
    entityId: res.lastInsertRowid,
    summary: `Created category "${name}"`,
  });
  return listCategories(db, input.businessId).find((c) => c.id === res.lastInsertRowid)!;
}

export function deleteCategory(db: DbClient, actor: UserSession, businessId: number, categoryId: number): void {
  const used = db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM products WHERE category_id = ?`, categoryId);
  if ((used?.cnt ?? 0) > 0) {
    db.run(`UPDATE categories SET is_active = 0, updated_at = ? WHERE id = ? AND business_id = ?`, new Date().toISOString(), categoryId, businessId);
    throw new AppError('CONSTRAINT_VIOLATION', 'Category is linked to products and was deactivated instead of deleted.');
  }
  db.run(`DELETE FROM categories WHERE id = ? AND business_id = ?`, categoryId, businessId);
  writeAuditLog(db, {
    businessId,
    userId: actor.id,
    username: actor.username,
    action: 'CATEGORY_DELETED',
    entityType: 'category',
    entityId: categoryId,
    summary: `Deleted unused category #${categoryId}`,
  });
}

// Brands CRUD
export function listBrands(db: DbClient, businessId: number): BrandRecord[] {
  const rows = db.all<Record<string, unknown>>(
    `SELECT b.*, (SELECT COUNT(*) FROM products p WHERE p.brand_id = b.id AND p.is_archived = 0) AS product_count
     FROM brands b
     WHERE b.business_id = ?
     ORDER BY b.name ASC`,
    businessId
  );
  return rows.map((r) => ({
    id: Number(r.id),
    businessId: Number(r.business_id),
    name: String(r.name),
    description: String(r.description ?? ''),
    isActive: Number(r.is_active) === 1,
    productCount: Number(r.product_count ?? 0),
  }));
}

export function saveBrand(
  db: DbClient,
  actor: UserSession,
  input: { id?: number; businessId: number; name: string; description?: string; isActive?: boolean }
): BrandRecord {
  const name = input.name.trim();
  if (!name) throw new AppError('VALIDATION_ERROR', 'Brand name is required.');
  const now = new Date().toISOString();

  if (input.id) {
    db.run(
      `UPDATE brands SET name = ?, description = ?, is_active = ?, updated_at = ? WHERE id = ? AND business_id = ?`,
      name,
      (input.description ?? '').trim(),
      input.isActive === false ? 0 : 1,
      now,
      input.id,
      input.businessId
    );
    writeAuditLog(db, {
      businessId: input.businessId,
      userId: actor.id,
      username: actor.username,
      action: 'BRAND_UPDATED',
      entityType: 'brand',
      entityId: input.id,
      summary: `Updated brand "${name}"`,
    });
    return listBrands(db, input.businessId).find((b) => b.id === input.id)!;
  }

  const res = db.run(
    `INSERT INTO brands (business_id, name, description, is_active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    input.businessId,
    name,
    (input.description ?? '').trim(),
    input.isActive === false ? 0 : 1,
    now,
    now
  );
  writeAuditLog(db, {
    businessId: input.businessId,
    userId: actor.id,
    username: actor.username,
    action: 'BRAND_CREATED',
    entityType: 'brand',
    entityId: res.lastInsertRowid,
    summary: `Created brand "${name}"`,
  });
  return listBrands(db, input.businessId).find((b) => b.id === res.lastInsertRowid)!;
}

// Units CRUD
export function listUnits(db: DbClient, businessId: number): UnitRecord[] {
  const rows = db.all<Record<string, unknown>>(
    `SELECT u.*, (SELECT COUNT(*) FROM products p WHERE p.unit_id = u.id AND p.is_archived = 0) AS product_count
     FROM units u
     WHERE u.business_id = ?
     ORDER BY u.name ASC`,
    businessId
  );
  return rows.map((r) => ({
    id: Number(r.id),
    businessId: Number(r.business_id),
    name: String(r.name),
    shortName: String(r.short_name),
    decimalPlaces: Number(r.decimal_places ?? 0),
    isActive: Number(r.is_active) === 1,
    productCount: Number(r.product_count ?? 0),
  }));
}

export function saveUnit(
  db: DbClient,
  actor: UserSession,
  input: { id?: number; businessId: number; name: string; shortName: string; decimalPlaces?: number; isActive?: boolean }
): UnitRecord {
  const name = input.name.trim();
  const shortName = input.shortName.trim();
  if (!name || !shortName) throw new AppError('VALIDATION_ERROR', 'Unit name and short code are required.');
  const decimals = Math.min(3, Math.max(0, Math.round(input.decimalPlaces ?? 0)));
  const now = new Date().toISOString();

  if (input.id) {
    db.run(
      `UPDATE units SET name = ?, short_name = ?, decimal_places = ?, is_active = ?, updated_at = ?
       WHERE id = ? AND business_id = ?`,
      name,
      shortName,
      decimals,
      input.isActive === false ? 0 : 1,
      now,
      input.id,
      input.businessId
    );
    writeAuditLog(db, {
      businessId: input.businessId,
      userId: actor.id,
      username: actor.username,
      action: 'UNIT_UPDATED',
      entityType: 'unit',
      entityId: input.id,
      summary: `Updated unit "${name} (${shortName})"`,
    });
    return listUnits(db, input.businessId).find((u) => u.id === input.id)!;
  }

  const res = db.run(
    `INSERT INTO units (business_id, name, short_name, decimal_places, is_active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    input.businessId,
    name,
    shortName,
    decimals,
    input.isActive === false ? 0 : 1,
    now,
    now
  );
  writeAuditLog(db, {
    businessId: input.businessId,
    userId: actor.id,
    username: actor.username,
    action: 'UNIT_CREATED',
    entityType: 'unit',
    entityId: res.lastInsertRowid,
    summary: `Created unit "${name} (${shortName})"`,
  });
  return listUnits(db, input.businessId).find((u) => u.id === res.lastInsertRowid)!;
}

// Stock Adjustments & Ledger
export function createStockAdjustment(
  db: DbClient,
  actor: UserSession,
  input: {
    businessId: number;
    branchId: number;
    adjustmentDate: string;
    reasonType: 'manual' | 'damaged' | 'wastage' | 'reconciliation' | 'opening' | 'transfer';
    notes: string;
    items: Array<{
      productId: number;
      quantityMilli: number; // for reconciliation: physical counted stock; otherwise signed or positive adjustment qty
      isPhysicalCount?: boolean;
      notes?: string;
    }>;
  }
) {
  if (!input.items || input.items.length === 0) {
    throw new AppError('VALIDATION_ERROR', 'Add at least one product to adjust stock.');
  }
  const now = new Date().toISOString();

  return db.transaction(() => {
    const adjNumber = allocateNextNumber(db, input.businessId, 'stock_adjustment');
    const adjRes = db.run(
      `INSERT INTO stock_adjustments (business_id, branch_id, adjustment_number, adjustment_date, reason_type, notes, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      input.businessId,
      input.branchId,
      adjNumber,
      input.adjustmentDate,
      input.reasonType,
      input.notes.trim(),
      actor.id,
      now
    );

    const movementTypeMap: Record<string, 'adjustment' | 'damaged' | 'wastage' | 'reconciliation' | 'opening' | 'transfer_out'> = {
      manual: 'adjustment',
      damaged: 'damaged',
      wastage: 'wastage',
      reconciliation: 'reconciliation',
      opening: 'opening',
      transfer: 'transfer_out',
    };

    for (const item of input.items) {
      const prod = db.get<{ id: number; current_stock_milli: number; avg_cost_paise: number; purchase_price_paise: number }>(
        `SELECT id, current_stock_milli, avg_cost_paise, purchase_price_paise FROM products WHERE id = ? AND business_id = ?`,
        item.productId,
        input.businessId
      );
      if (!prod) throw new AppError('NOT_FOUND', `Product #${item.productId} not found.`);

      let deltaMilli = Math.round(item.quantityMilli);
      if (input.reasonType === 'reconciliation' || item.isPhysicalCount) {
        deltaMilli = Math.round(item.quantityMilli) - prod.current_stock_milli;
      } else if (input.reasonType === 'damaged' || input.reasonType === 'wastage') {
        deltaMilli = -Math.abs(Math.round(item.quantityMilli));
      }

      if (deltaMilli === 0 && input.reasonType !== 'reconciliation') continue;

      const movementRes = recordStockMovement(db, {
        businessId: input.businessId,
        branchId: input.branchId,
        productId: prod.id,
        movementType: movementTypeMap[input.reasonType] ?? 'adjustment',
        referenceType: 'stock_adjustment',
        referenceId: adjRes.lastInsertRowid,
        referenceNumber: adjNumber,
        qtyDeltaMilli: deltaMilli,
        unitCostPaise: prod.avg_cost_paise || prod.purchase_price_paise,
        reason: `${input.reasonType.toUpperCase()}: ${item.notes || input.notes || 'Stock adjustment'}`,
        createdBy: actor.id,
        username: actor.username,
      });

      db.run(
        `INSERT INTO stock_adjustment_items (adjustment_id, product_id, previous_qty_milli, adjusted_qty_milli, new_qty_milli, unit_cost_paise, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        adjRes.lastInsertRowid,
        prod.id,
        prod.current_stock_milli,
        deltaMilli,
        movementRes.balanceAfterMilli,
        prod.avg_cost_paise || prod.purchase_price_paise,
        (item.notes ?? '').trim()
      );
    }

    writeAuditLog(db, {
      businessId: input.businessId,
      userId: actor.id,
      username: actor.username,
      action: 'STOCK_ADJUSTED',
      entityType: 'stock_adjustment',
      entityId: adjRes.lastInsertRowid,
      summary: `Recorded ${input.reasonType} adjustment ${adjNumber}`,
    });

    return { id: adjRes.lastInsertRowid, adjustmentNumber: adjNumber };
  });
}

export function listStockAdjustments(
  db: DbClient,
  params: { businessId: number; reasonType?: string; limit?: number; offset?: number }
) {
  const where = ['sa.business_id = ?'];
  const args: (string | number)[] = [params.businessId];
  if (params.reasonType && params.reasonType !== 'all') {
    where.push('sa.reason_type = ?');
    args.push(params.reasonType);
  }
  const limit = Math.min(200, Math.max(1, params.limit ?? 50));
  const offset = Math.max(0, params.offset ?? 0);

  const items = db.all<Record<string, unknown>>(
    `SELECT sa.*, u.full_name AS created_by_name,
            (SELECT COUNT(*) FROM stock_adjustment_items sai WHERE sai.adjustment_id = sa.id) AS item_count
     FROM stock_adjustments sa
     LEFT JOIN users u ON u.id = sa.created_by
     WHERE ${where.join(' AND ')}
     ORDER BY sa.adjustment_date DESC, sa.id DESC
     LIMIT ? OFFSET ?`,
    ...args,
    limit,
    offset
  );
  const total = db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM stock_adjustments sa WHERE ${where.join(' AND ')}`, ...args)?.cnt ?? 0;
  return { items, total };
}

export function listStockMovements(
  db: DbClient,
  params: {
    businessId: number;
    productId?: number;
    movementType?: string;
    dateFrom?: string;
    dateTo?: string;
    limit?: number;
    offset?: number;
  }
) {
  const where = ['sm.business_id = ?'];
  const args: (string | number)[] = [params.businessId];
  if (params.productId) {
    where.push('sm.product_id = ?');
    args.push(params.productId);
  }
  if (params.movementType && params.movementType !== 'all') {
    where.push('sm.movement_type = ?');
    args.push(params.movementType);
  }
  if (params.dateFrom) {
    where.push('substr(sm.created_at, 1, 10) >= ?');
    args.push(params.dateFrom);
  }
  if (params.dateTo) {
    where.push('substr(sm.created_at, 1, 10) <= ?');
    args.push(params.dateTo);
  }

  const limit = Math.min(500, Math.max(1, params.limit ?? 100));
  const offset = Math.max(0, params.offset ?? 0);
  const items = db.all<Record<string, unknown>>(
    `SELECT sm.*, p.name AS product_name, p.sku, u.short_name AS unit_short_name, usr.full_name AS created_by_name
     FROM stock_movements sm
     JOIN products p ON p.id = sm.product_id
     LEFT JOIN units u ON u.id = p.unit_id
     LEFT JOIN users usr ON usr.id = sm.created_by
     WHERE ${where.join(' AND ')}
     ORDER BY sm.id DESC
     LIMIT ? OFFSET ?`,
    ...args,
    limit,
    offset
  );
  const total = db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM stock_movements sm WHERE ${where.join(' AND ')}`, ...args)?.cnt ?? 0;
  return { items, total };
}
