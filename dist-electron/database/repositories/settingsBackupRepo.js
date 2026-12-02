"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getBusinessProfile = getBusinessProfile;
exports.listBusinesses = listBusinesses;
exports.listBranches = listBranches;
exports.createBusinessProfile = createBusinessProfile;
exports.createBranch = createBranch;
exports.updateBusinessSettings = updateBusinessSettings;
exports.listDocumentTemplates = listDocumentTemplates;
exports.saveDocumentTemplate = saveDocumentTemplate;
exports.createVerifiedBackup = createVerifiedBackup;
exports.verifyBackupFile = verifyBackupFile;
exports.listBackupHistory = listBackupHistory;
exports.getDataSafetyStatus = getDataSafetyStatus;
const node_crypto_1 = __importDefault(require("node:crypto"));
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const node_zlib_1 = __importDefault(require("node:zlib"));
const connection_1 = require("../connection");
const errors_1 = require("../errors");
const seed_1 = require("../seed");
const migrations_1 = require("../migrations");
const helpers_1 = require("./helpers");
function mapBusinessProfile(row, activeBranchId) {
    return {
        id: Number(row.business_id),
        name: String(row.business_name),
        ownerName: String(row.owner_name ?? ''),
        phone: String(row.phone ?? ''),
        email: String(row.email ?? ''),
        alternatePhone: String(row.alternate_phone ?? ''),
        website: String(row.website ?? ''),
        address: String(row.address ?? ''),
        city: String(row.city ?? ''),
        state: String(row.state ?? ''),
        country: String(row.country ?? 'India'),
        pincode: String(row.pincode ?? ''),
        gstEnabled: Number(row.gst_enabled ?? (Number(row.tax_free_mode ?? 1) === 0 ? 1 : 0)) === 1,
        gstPriceMode: row.gst_price_mode ?? 'exclusive',
        gstin: String(row.gstin ?? ''),
        pan: String(row.pan ?? ''),
        registrationDetails: String(row.registration_details ?? ''),
        bankName: String(row.bank_name ?? ''),
        bankAccountName: String(row.bank_account_name ?? ''),
        bankAccountNumber: String(row.bank_account_number ?? ''),
        bankIfscCode: String(row.bank_ifsc_code ?? ''),
        bankBranch: String(row.bank_branch ?? ''),
        bankAccountType: String(row.bank_account_type ?? ''),
        bankUpiId: String(row.bank_upi_id ?? ''),
        bankQrCodeDataUri: String(row.bank_qr_code_data_uri ?? ''),
        logoPath: String(row.logo_path ?? ''),
        currency: String(row.currency ?? 'INR'),
        financialYearStart: String(row.financial_year_start ?? '2026-04-01'),
        financialYearEnd: String(row.financial_year_end ?? '2027-03-31'),
        invoicePrefix: String(row.invoice_prefix ?? 'CFP-'),
        invoiceStartNumber: Number(row.invoice_start_number ?? 1),
        defaultPaymentMethod: row.default_payment_method ?? 'cash',
        defaultInvoiceFormat: row.default_invoice_format ?? 'A4',
        defaultInvoiceTitle: row.default_invoice_title ?? 'CASH BILL',
        taxFreeMode: Number(row.tax_free_mode ?? 1) === 1,
        allowNegativeStock: Number(row.allow_negative_stock ?? 0) === 1,
        autoRoundOff: Number(row.auto_round_off ?? 1) === 1,
        dateFormat: String(row.date_format ?? 'DD-MMM-YYYY'),
        timeFormat: row.time_format ?? '12h',
        autoLockMinutes: Number(row.auto_lock_minutes ?? 15),
        backupSchedule: row.backup_schedule ?? 'daily',
        backupDirectory: String(row.backup_directory ?? ''),
        backupRetentionDays: Number(row.backup_retention_days ?? 30),
        termsAndConditions: String(row.terms_and_conditions ?? ''),
        thankYouMessage: String(row.thank_you_message ?? ''),
        activeBranchId,
        isSetupComplete: Number(row.is_setup_complete ?? 0) === 1,
    };
}
function getBusinessProfile(db, businessId) {
    const row = db.get(`SELECT * FROM business_settings WHERE business_id = ?`, businessId);
    if (!row)
        throw new errors_1.AppError('NOT_FOUND', 'Business settings not found.');
    const branch = db.get(`SELECT id FROM branches WHERE business_id = ? AND is_active = 1 ORDER BY is_default DESC, id ASC LIMIT 1`, businessId);
    return mapBusinessProfile(row, branch?.id ?? 1);
}
function listBusinesses(db) {
    return db.all(`SELECT b.*, bs.city, bs.state, bs.invoice_prefix, bs.currency
     FROM businesses b
     LEFT JOIN business_settings bs ON bs.business_id = b.id
     WHERE b.is_active = 1
     ORDER BY b.id ASC`);
}
function listBranches(db, businessId) {
    return db.all(`SELECT * FROM branches WHERE business_id = ? AND is_active = 1 ORDER BY is_default DESC, id ASC`, businessId);
}
function createBusinessProfile(db, actor, input) {
    if (!input.name.trim())
        throw new errors_1.AppError('VALIDATION_ERROR', 'Business name is required.');
    const now = new Date().toISOString();
    return db.transaction(() => {
        const count = db.get(`SELECT COUNT(*) AS cnt FROM businesses`)?.cnt ?? 0;
        const code = `BIZ-${String(count + 1).padStart(3, '0')}`;
        const res = db.run(`INSERT INTO businesses (name, code, is_active, created_at, updated_at) VALUES (?, ?, 1, ?, ?)`, input.name.trim(), code, now, now);
        const bizId = res.lastInsertRowid;
        (0, seed_1.bootstrapBusinessDefaults)(db, bizId, {
            businessName: input.name.trim(),
            invoicePrefix: (input.invoicePrefix || `B${count + 1}-`).trim(),
        });
        db.run(`UPDATE business_settings SET
         owner_name = ?, phone = ?, email = ?, address = ?, city = ?, state = ?, pincode = ?,
         is_setup_complete = 1, updated_at = ?
       WHERE business_id = ?`, input.ownerName.trim(), (input.phone ?? '').trim(), (input.email ?? '').trim(), (input.address ?? '').trim(), (input.city ?? '').trim(), (input.state ?? '').trim(), (input.pincode ?? '').trim(), now, bizId);
        (0, helpers_1.writeAuditLog)(db, {
            businessId: bizId,
            userId: actor.id,
            username: actor.username,
            action: 'BUSINESS_CREATED',
            entityType: 'business',
            entityId: bizId,
            summary: `Created business profile "${input.name.trim()}"`,
        });
        return getBusinessProfile(db, bizId);
    });
}
function createBranch(db, actor, input) {
    if (!input.name.trim() || !input.code.trim()) {
        throw new errors_1.AppError('VALIDATION_ERROR', 'Branch name and code are required.');
    }
    const now = new Date().toISOString();
    const res = db.run(`INSERT INTO branches (business_id, name, code, address, phone, is_default, is_active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 0, 1, ?, ?)`, input.businessId, input.name.trim(), input.code.trim().toUpperCase(), (input.address ?? '').trim(), (input.phone ?? '').trim(), now, now);
    (0, helpers_1.writeAuditLog)(db, {
        businessId: input.businessId,
        userId: actor.id,
        username: actor.username,
        action: 'BRANCH_CREATED',
        entityType: 'branch',
        entityId: res.lastInsertRowid,
        summary: `Created branch "${input.name.trim()}"`,
    });
    return db.get(`SELECT * FROM branches WHERE id = ?`, res.lastInsertRowid);
}
function updateBusinessSettings(db, actor, businessId, updates) {
    const current = getBusinessProfile(db, businessId);
    const now = new Date().toISOString();
    const nextPrefix = (updates.invoicePrefix ?? current.invoicePrefix).trim() || 'CFP-';
    const nextStart = Math.max(1, Math.round(updates.invoiceStartNumber ?? current.invoiceStartNumber));
    const gstEnabled = updates.gstEnabled ?? (updates.taxFreeMode === undefined ? current.gstEnabled : !updates.taxFreeMode);
    const taxFreeMode = updates.taxFreeMode ?? !gstEnabled;
    const gstin = (updates.gstin ?? current.gstin).trim().toUpperCase();
    const pan = (updates.pan ?? current.pan).trim().toUpperCase();
    if (gstEnabled && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)) {
        throw new errors_1.AppError('VALIDATION_ERROR', 'Enter a valid GSTIN before enabling GST.');
    }
    if (gstEnabled && !(updates.state ?? current.state).trim()) {
        throw new errors_1.AppError('VALIDATION_ERROR', 'Business state is required when GST is enabled.');
    }
    if (pan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) {
        throw new errors_1.AppError('VALIDATION_ERROR', 'Enter a valid PAN or leave the field blank.');
    }
    if (!['exclusive', 'inclusive'].includes(updates.gstPriceMode ?? current.gstPriceMode)) {
        throw new errors_1.AppError('VALIDATION_ERROR', 'Select whether product prices include GST.');
    }
    const bankQrCodeDataUri = updates.bankQrCodeDataUri ?? current.bankQrCodeDataUri;
    if (bankQrCodeDataUri) {
        const qrMatch = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(bankQrCodeDataUri);
        if (!qrMatch || qrMatch[1].length % 4 !== 0) {
            throw new errors_1.AppError('VALIDATION_ERROR', 'Upload a valid PNG, JPG, or WebP UPI QR code image.');
        }
        const padding = qrMatch[1].endsWith('==') ? 2 : qrMatch[1].endsWith('=') ? 1 : 0;
        const sizeBytes = Math.floor((qrMatch[1].length * 3) / 4) - padding;
        if (sizeBytes > 1024 * 1024) {
            throw new errors_1.AppError('VALIDATION_ERROR', 'UPI QR code images must be smaller than 1 MB.');
        }
    }
    db.transaction(() => {
        db.run(`UPDATE business_settings SET
         business_name = ?, owner_name = ?, phone = ?, email = ?, address = ?,
         alternate_phone = ?, website = ?, city = ?, state = ?, country = ?, pincode = ?,
         gst_enabled = ?, gst_price_mode = ?, gstin = ?, pan = ?, registration_details = ?,
         bank_name = ?, bank_account_name = ?, bank_account_number = ?, bank_ifsc_code = ?,
         bank_branch = ?, bank_account_type = ?, bank_upi_id = ?, bank_qr_code_data_uri = ?, logo_path = ?, currency = ?,
         financial_year_start = ?, financial_year_end = ?,
         invoice_prefix = ?, invoice_start_number = ?,
         default_payment_method = ?, default_invoice_format = ?, default_invoice_title = ?,
         tax_free_mode = ?, allow_negative_stock = ?, auto_round_off = ?,
         date_format = ?, time_format = ?, auto_lock_minutes = ?,
         backup_schedule = ?, backup_directory = ?, backup_retention_days = ?,
         terms_and_conditions = ?, thank_you_message = ?, updated_at = ?
       WHERE business_id = ?`, (updates.name ?? current.name).trim(), (updates.ownerName ?? current.ownerName).trim(), (updates.phone ?? current.phone).trim(), (updates.email ?? current.email).trim(), (updates.address ?? current.address).trim(), (updates.alternatePhone ?? current.alternatePhone).trim(), (updates.website ?? current.website).trim(), (updates.city ?? current.city).trim(), (updates.state ?? current.state).trim(), (updates.country ?? current.country).trim() || 'India', (updates.pincode ?? current.pincode).trim(), gstEnabled ? 1 : 0, updates.gstPriceMode ?? current.gstPriceMode, gstin, pan, (updates.registrationDetails ?? current.registrationDetails).trim(), (updates.bankName ?? current.bankName).trim(), (updates.bankAccountName ?? current.bankAccountName).trim(), (updates.bankAccountNumber ?? current.bankAccountNumber).trim(), (updates.bankIfscCode ?? current.bankIfscCode).trim().toUpperCase(), (updates.bankBranch ?? current.bankBranch).trim(), (updates.bankAccountType ?? current.bankAccountType).trim(), (updates.bankUpiId ?? current.bankUpiId).trim(), bankQrCodeDataUri, updates.logoPath ?? current.logoPath, updates.currency ?? current.currency, updates.financialYearStart ?? current.financialYearStart, updates.financialYearEnd ?? current.financialYearEnd, nextPrefix, nextStart, updates.defaultPaymentMethod ?? current.defaultPaymentMethod, updates.defaultInvoiceFormat ?? current.defaultInvoiceFormat, updates.defaultInvoiceTitle ?? current.defaultInvoiceTitle, taxFreeMode ? 1 : 0, (updates.allowNegativeStock ?? current.allowNegativeStock) ? 1 : 0, (updates.autoRoundOff ?? current.autoRoundOff) ? 1 : 0, updates.dateFormat ?? current.dateFormat, updates.timeFormat ?? current.timeFormat, Math.max(0, Math.round(updates.autoLockMinutes ?? current.autoLockMinutes)), updates.backupSchedule ?? current.backupSchedule, updates.backupDirectory ?? current.backupDirectory, Math.max(1, Math.round(updates.backupRetentionDays ?? current.backupRetentionDays)), updates.termsAndConditions ?? current.termsAndConditions, updates.thankYouMessage ?? current.thankYouMessage, now, businessId);
        db.run(`UPDATE businesses SET name = ?, updated_at = ? WHERE id = ?`, (updates.name ?? current.name).trim(), now, businessId);
        db.run(`UPDATE invoice_sequences SET prefix = ?, next_number = MAX(next_number, ?) WHERE business_id = ? AND doc_type = 'sale'`, nextPrefix, nextStart, businessId);
        (0, helpers_1.writeAuditLog)(db, {
            businessId,
            userId: actor.id,
            username: actor.username,
            action: 'SETTINGS_UPDATED',
            entityType: 'business_settings',
            entityId: businessId,
            summary: 'Updated business profile & operational settings',
        });
    });
    return getBusinessProfile(db, businessId);
}
// Document Templates
function listDocumentTemplates(db, businessId) {
    const rows = db.all(`SELECT * FROM document_templates WHERE business_id = ? ORDER BY doc_type ASC, is_default DESC, id ASC`, businessId);
    return rows.map((r) => ({
        id: Number(r.id),
        businessId: Number(r.business_id),
        name: String(r.name),
        docType: r.doc_type,
        paperSize: r.paper_size,
        customWidthMm: Number(r.custom_width_mm),
        customHeightMm: Number(r.custom_height_mm),
        config: { ...(0, seed_1.buildDefaultTemplateConfig)(), ...JSON.parse(String(r.config_json || '{}')) },
        isDefault: Number(r.is_default) === 1,
    }));
}
function saveDocumentTemplate(db, actor, input) {
    const now = new Date().toISOString();
    return db.transaction(() => {
        if (input.isDefault) {
            db.run(`UPDATE document_templates SET is_default = 0 WHERE business_id = ? AND doc_type = ?`, input.businessId, input.docType);
        }
        if (input.id) {
            db.run(`UPDATE document_templates SET
           name = ?, doc_type = ?, paper_size = ?, custom_width_mm = ?, custom_height_mm = ?,
           config_json = ?, is_default = ?, updated_at = ?
         WHERE id = ? AND business_id = ?`, input.name.trim(), input.docType, input.paperSize, Math.max(40, Math.round(input.customWidthMm)), Math.max(50, Math.round(input.customHeightMm)), JSON.stringify(input.config), input.isDefault ? 1 : 0, now, input.id, input.businessId);
            (0, helpers_1.writeAuditLog)(db, {
                businessId: input.businessId,
                userId: actor.id,
                username: actor.username,
                action: 'TEMPLATE_UPDATED',
                entityType: 'document_template',
                entityId: input.id,
                summary: `Updated print template "${input.name.trim()}"`,
            });
            return listDocumentTemplates(db, input.businessId).find((t) => t.id === input.id);
        }
        const res = db.run(`INSERT INTO document_templates (
        business_id, name, doc_type, paper_size, custom_width_mm, custom_height_mm, config_json, is_default, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, input.businessId, input.name.trim(), input.docType, input.paperSize, Math.max(40, Math.round(input.customWidthMm)), Math.max(50, Math.round(input.customHeightMm)), JSON.stringify(input.config), input.isDefault ? 1 : 0, now, now);
        (0, helpers_1.writeAuditLog)(db, {
            businessId: input.businessId,
            userId: actor.id,
            username: actor.username,
            action: 'TEMPLATE_CREATED',
            entityType: 'document_template',
            entityId: res.lastInsertRowid,
            summary: `Created print template "${input.name.trim()}"`,
        });
        return listDocumentTemplates(db, input.businessId).find((t) => t.id === res.lastInsertRowid);
    });
}
// Backup & Restore System (Online SQLite Backup + Integrity Verification + Optional AES-256-GCM Encryption)
const CFP_BACKUP_MAGIC_V1 = Buffer.from('CFPBAK01', 'utf8');
const CFP_BACKUP_MAGIC = Buffer.from('CFPBAK02', 'utf8');
const backupLocks = new WeakSet();
function deriveBackupKey(passphrase, salt, useLegacyScrypt = false) {
    return new Promise((resolve, reject) => {
        if (useLegacyScrypt) {
            node_crypto_1.default.scrypt(passphrase, salt, 32, (error, key) => {
                if (error)
                    reject(error);
                else
                    resolve(key);
            });
            return;
        }
        node_crypto_1.default.pbkdf2(passphrase, salt, 600_000, 32, 'sha256', (error, key) => {
            if (error)
                reject(error);
            else
                resolve(key);
        });
    });
}
async function encryptBackupBundle(payloadBuffer, passphrase) {
    const salt = node_crypto_1.default.randomBytes(16);
    const iv = node_crypto_1.default.randomBytes(12);
    const key = await deriveBackupKey(passphrase, salt);
    const cipher = node_crypto_1.default.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(payloadBuffer), cipher.final()]);
    const authTag = cipher.getAuthTag();
    return Buffer.concat([CFP_BACKUP_MAGIC, salt, iv, authTag, encrypted]);
}
async function decryptBackupBundle(archiveBuffer, passphrase) {
    const versionOne = archiveBuffer.subarray(0, 8).equals(CFP_BACKUP_MAGIC_V1);
    const versionTwo = archiveBuffer.subarray(0, 8).equals(CFP_BACKUP_MAGIC);
    if (archiveBuffer.length < 52 || (!versionOne && !versionTwo)) {
        throw new errors_1.AppError('BACKUP_ERROR', 'Invalid encrypted backup file format.');
    }
    const salt = archiveBuffer.subarray(8, 24);
    const iv = archiveBuffer.subarray(24, 36);
    const authTag = archiveBuffer.subarray(36, 52);
    const ciphertext = archiveBuffer.subarray(52);
    const key = await deriveBackupKey(passphrase, salt, versionOne);
    const decipher = node_crypto_1.default.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    try {
        return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    }
    catch {
        throw new errors_1.AppError('BACKUP_ERROR', 'Incorrect decryption passphrase or corrupted backup archive.');
    }
}
async function createVerifiedBackup(db, params) {
    if (backupLocks.has(db)) {
        throw new errors_1.AppError('BACKUP_ERROR', 'A backup is already running. Wait for it to finish before starting another.');
    }
    backupLocks.add(db);
    const now = new Date().toISOString();
    const ts = `${now.replace(/[:.]/g, '-')}-${node_crypto_1.default.randomUUID()}`;
    const targetDir = params.backupDir;
    let tempSqlitePath = '';
    let partialBackupPath = '';
    try {
        node_fs_1.default.mkdirSync(targetDir, { recursive: true });
        tempSqlitePath = node_path_1.default.join(targetDir, `.tmp-backup-${ts}.sqlite`);
        await db.onlineBackup(tempSqlitePath);
        // Verify backup integrity on a read-only open before marking valid
        const checkDb = new connection_1.DbClient(tempSqlitePath, { readonly: true });
        let integrity;
        try {
            integrity = checkDb.verifyIntegrity();
        }
        finally {
            checkDb.close();
        }
        if (!integrity.ok) {
            node_fs_1.default.rmSync(tempSqlitePath, { force: true });
            throw new errors_1.AppError('BACKUP_ERROR', `Backup integrity verification failed (${integrity.integrityResult}, FK errors: ${integrity.foreignKeyErrors}).`);
        }
        // Collect required business assets (custom logo/attachments if present)
        const assets = {};
        if (params.assetsDir && node_fs_1.default.existsSync(params.assetsDir)) {
            for (const file of node_fs_1.default.readdirSync(params.assetsDir)) {
                const full = node_path_1.default.join(params.assetsDir, file);
                const stat = node_fs_1.default.statSync(full);
                if (stat.isFile() && stat.size >= 5 * 1024 * 1024) {
                    throw new errors_1.AppError('BACKUP_ERROR', `Business asset "${file}" exceeds the 5 MB backup limit. Reduce its size before creating a verified backup.`);
                }
                if (stat.isFile()) {
                    assets[file] = node_fs_1.default.readFileSync(full).toString('base64');
                }
            }
        }
        let finalPath;
        let isEncrypted = false;
        const sqliteBytes = node_fs_1.default.readFileSync(tempSqlitePath);
        if (params.passphrase && params.passphrase.trim().length > 0) {
            const bundleJson = JSON.stringify({
                version: 2,
                createdAt: now,
                sqliteBase64: sqliteBytes.toString('base64'),
                sqliteSha256: node_crypto_1.default.createHash('sha256').update(sqliteBytes).digest('hex'),
                assets,
            });
            const compressed = node_zlib_1.default.gzipSync(Buffer.from(bundleJson, 'utf8'));
            const encrypted = await encryptBackupBundle(compressed, params.passphrase.trim());
            finalPath = node_path_1.default.join(targetDir, `cfp-backup-${params.backupType}-${ts}.cfpbak`);
            partialBackupPath = finalPath;
            node_fs_1.default.writeFileSync(finalPath, encrypted, { flag: 'wx' });
            node_fs_1.default.rmSync(tempSqlitePath, { force: true });
            isEncrypted = true;
        }
        else {
            finalPath = node_path_1.default.join(targetDir, `cfp-backup-${params.backupType}-${ts}.sqlite`);
            partialBackupPath = finalPath;
            node_fs_1.default.copyFileSync(tempSqlitePath, finalPath, node_fs_1.default.constants.COPYFILE_EXCL);
            node_fs_1.default.rmSync(tempSqlitePath, { force: true });
            if (Object.keys(assets).length > 0) {
                node_fs_1.default.writeFileSync(`${finalPath}.assets.json`, JSON.stringify(assets), { flag: 'wx' });
            }
        }
        const finalVerification = await verifyBackupFile(finalPath, params.passphrase?.trim() || undefined);
        node_fs_1.default.rmSync(finalVerification.tempSqlitePath, { force: true });
        const finalBytes = node_fs_1.default.readFileSync(finalPath);
        const checksum = node_crypto_1.default.createHash('sha256').update(finalBytes).digest('hex');
        const size = finalBytes.length;
        const res = db.run(`INSERT INTO backup_history (
        business_id, backup_type, file_path, file_size_bytes, checksum_sha256,
        is_encrypted, integrity_verified, status, error_message, created_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, 1, 'success', NULL, ?, ?)`, params.businessId, params.backupType, finalPath, size, checksum, isEncrypted ? 1 : 0, params.createdBy ?? null, now);
        partialBackupPath = '';
        if (params.retentionDays && params.retentionDays > 0 && params.backupType !== 'manual') {
            pruneOldBackups(db, params.businessId, targetDir, params.retentionDays);
        }
        const row = db.get(`SELECT * FROM backup_history WHERE id = ?`, res.lastInsertRowid);
        return mapBackupHistoryRow(row);
    }
    catch (err) {
        if (tempSqlitePath)
            node_fs_1.default.rmSync(tempSqlitePath, { force: true });
        if (partialBackupPath) {
            node_fs_1.default.rmSync(partialBackupPath, { force: true });
            node_fs_1.default.rmSync(`${partialBackupPath}.assets.json`, { force: true });
        }
        const errMsg = err instanceof Error ? err.message : String(err);
        try {
            db.run(`INSERT INTO backup_history (
          business_id, backup_type, file_path, file_size_bytes, checksum_sha256,
          is_encrypted, integrity_verified, status, error_message, created_by, created_at
        ) VALUES (?, ?, ?, 0, '', ?, 0, 'failed', ?, ?, ?)`, params.businessId, params.backupType, targetDir, params.passphrase ? 1 : 0, errMsg, params.createdBy ?? null, now);
        }
        catch {
            // ignore secondary log failure
        }
        if (err instanceof errors_1.AppError)
            throw err;
        throw new errors_1.AppError('BACKUP_ERROR', `Backup failed: ${errMsg}`, errMsg, 500);
    }
    finally {
        backupLocks.delete(db);
    }
}
async function verifyBackupFile(filePath, passphrase) {
    if (!node_fs_1.default.existsSync(filePath)) {
        throw new errors_1.AppError('BACKUP_ERROR', 'Backup file does not exist.');
    }
    const raw = node_fs_1.default.readFileSync(filePath);
    const tmpSqlite = `${filePath}.verify-${node_crypto_1.default.randomUUID()}.sqlite`;
    let assets = {};
    const archiveVersion = raw.subarray(0, 8).equals(CFP_BACKUP_MAGIC_V1)
        ? 1
        : raw.subarray(0, 8).equals(CFP_BACKUP_MAGIC)
            ? 2
            : 0;
    const isEncrypted = archiveVersion > 0;
    try {
        if (isEncrypted) {
            if (!passphrase) {
                throw new errors_1.AppError('BACKUP_ERROR', 'This backup archive is encrypted. Enter the backup passphrase to verify and restore.');
            }
            const compressed = await decryptBackupBundle(raw, passphrase);
            const jsonStr = node_zlib_1.default.gunzipSync(compressed).toString('utf8');
            const bundle = JSON.parse(jsonStr);
            if (bundle.version !== archiveVersion) {
                throw new errors_1.AppError('BACKUP_ERROR', 'Encrypted backup version metadata does not match its archive format.');
            }
            const sqliteBuf = Buffer.from(bundle.sqliteBase64, 'base64');
            const actualHash = node_crypto_1.default.createHash('sha256').update(sqliteBuf).digest('hex');
            if (actualHash !== bundle.sqliteSha256) {
                throw new errors_1.AppError('BACKUP_ERROR', 'Backup checksum mismatch — archive may be corrupted.');
            }
            node_fs_1.default.writeFileSync(tmpSqlite, sqliteBuf);
            assets = bundle.assets ?? {};
        }
        else {
            node_fs_1.default.copyFileSync(filePath, tmpSqlite);
            const sidecarAssets = `${filePath}.assets.json`;
            if (node_fs_1.default.existsSync(sidecarAssets)) {
                assets = JSON.parse(node_fs_1.default.readFileSync(sidecarAssets, 'utf8'));
            }
        }
        const testDb = new connection_1.DbClient(tmpSqlite, { readonly: true });
        let integrity;
        let hasCoreTable;
        let schemaVersion = 0;
        try {
            integrity = testDb.verifyIntegrity();
            hasCoreTable = testDb.get(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'business_settings'`);
            schemaVersion = testDb.get(`SELECT COALESCE(MAX(version), 0) AS version FROM schema_migrations`)?.version ?? 0;
        }
        finally {
            testDb.close();
        }
        const currentSchemaVersion = migrations_1.MIGRATIONS[migrations_1.MIGRATIONS.length - 1]?.version ?? 0;
        if (!integrity.ok || !hasCoreTable) {
            throw new errors_1.AppError('BACKUP_ERROR', 'Selected file is not a valid Code Fusion Projects database backup.');
        }
        if (schemaVersion < 1 || schemaVersion > currentSchemaVersion) {
            throw new errors_1.AppError('BACKUP_ERROR', `Backup schema version ${schemaVersion} is not supported by this application.`);
        }
        return { valid: true, tempSqlitePath: tmpSqlite, assets, isEncrypted };
    }
    catch (err) {
        node_fs_1.default.rmSync(tmpSqlite, { force: true });
        if (err instanceof errors_1.AppError)
            throw err;
        throw new errors_1.AppError('BACKUP_ERROR', 'Backup verification failed — invalid or damaged file.', err instanceof Error ? err.message : String(err));
    }
}
function listBackupHistory(db, businessId) {
    const rows = db.all(`SELECT * FROM backup_history WHERE business_id = ? ORDER BY id DESC LIMIT 100`, businessId);
    return rows.map(mapBackupHistoryRow);
}
function mapBackupHistoryRow(r) {
    const filePath = String(r.file_path);
    const isMissing = !node_fs_1.default.existsSync(filePath);
    const status = isMissing ? 'failed' : r.status;
    return {
        id: Number(r.id),
        businessId: Number(r.business_id),
        backupType: r.backup_type,
        filePath,
        fileSizeBytes: Number(r.file_size_bytes ?? 0),
        checksumSha256: String(r.checksum_sha256 ?? ''),
        isEncrypted: Number(r.is_encrypted ?? 0) === 1,
        integrityVerified: !isMissing && Number(r.integrity_verified ?? 0) === 1,
        status,
        errorMessage: isMissing ? 'Backup file is missing from its recorded location.' : r.error_message != null ? String(r.error_message) : null,
        createdBy: r.created_by != null ? Number(r.created_by) : null,
        createdAt: String(r.created_at),
    };
}
function pruneOldBackups(db, businessId, dir, retentionDays) {
    const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
    const resolvedDir = node_path_1.default.resolve(dir);
    const verifiedBackups = db.all(`SELECT id, file_path FROM backup_history
     WHERE business_id = ? AND status = 'success' AND integrity_verified = 1
     ORDER BY id DESC`, businessId);
    const latest = verifiedBackups.find((row) => node_fs_1.default.existsSync(row.file_path));
    const rows = db.all(`SELECT id, backup_type, file_path, created_at FROM backup_history
     WHERE business_id = ? AND status = 'success' AND integrity_verified = 1
       AND backup_type IN ('startup', 'scheduled') ORDER BY id ASC`, businessId);
    for (const row of rows) {
        const backupId = Number(row.id);
        const backupPath = node_path_1.default.resolve(String(row.file_path));
        const createdAt = Date.parse(String(row.created_at));
        if (backupId === latest?.id || !Number.isFinite(createdAt) || createdAt >= cutoff)
            continue;
        if (node_path_1.default.dirname(backupPath) !== resolvedDir || !node_path_1.default.basename(backupPath).startsWith('cfp-backup-'))
            continue;
        db.run(`UPDATE backup_history SET status = 'failed', integrity_verified = 0,
       error_message = 'Expired and removed by the configured retention policy.'
       WHERE id = ? AND status = 'success' AND integrity_verified = 1`, backupId);
        try {
            node_fs_1.default.rmSync(backupPath);
            const sidecar = `${backupPath}.assets.json`;
            if (node_fs_1.default.existsSync(sidecar))
                node_fs_1.default.rmSync(sidecar);
            (0, helpers_1.writeAuditLog)(db, {
                businessId,
                userId: null,
                username: 'system',
                action: 'BACKUP_RETENTION_DELETED',
                entityType: 'backup',
                entityId: backupId,
                summary: `Removed expired backup "${node_path_1.default.basename(backupPath)}" under the retention policy`,
            });
        }
        catch (err) {
            db.run(`UPDATE backup_history SET error_message = ?
         WHERE id = ? AND status = 'failed'`, `Retention cleanup failed: ${err instanceof Error ? err.message : String(err)}`, backupId);
        }
    }
}
function getDataSafetyStatus(db, businessId) {
    const integrity = db.verifyIntegrity();
    const journalRow = db.get('PRAGMA journal_mode');
    const fkRow = db.get('PRAGMA foreign_keys');
    const verifiedBackups = db.all(`SELECT * FROM backup_history WHERE business_id = ? AND status = 'success' AND integrity_verified = 1 ORDER BY id DESC`, businessId);
    const existingVerifiedBackups = verifiedBackups.filter((backup) => node_fs_1.default.existsSync(String(backup.file_path)));
    const lastBackup = existingVerifiedBackups[0];
    const backupCount = existingVerifiedBackups.length;
    let dbSizeBytes = 0;
    let freeDiskBytes = null;
    if (db.dbPath !== ':memory:' && node_fs_1.default.existsSync(db.dbPath)) {
        dbSizeBytes = node_fs_1.default.statSync(db.dbPath).size;
        try {
            const statfs = node_fs_1.default.statfsSync(node_path_1.default.dirname(db.dbPath));
            freeDiskBytes = Number(statfs.bavail) * Number(statfs.bsize);
        }
        catch {
            freeDiskBytes = null;
        }
    }
    const txCounts = db.get(`SELECT
       (SELECT COUNT(*) FROM sales WHERE business_id = ?) AS sales,
       (SELECT COUNT(*) FROM purchases WHERE business_id = ?) AS purchases,
       (SELECT COUNT(*) FROM stock_movements WHERE business_id = ?) AS movements`, businessId, businessId, businessId);
    return {
        dbPath: db.dbPath,
        integrityCheckedAt: new Date().toISOString(),
        dbSizeBytes,
        freeDiskBytes,
        journalMode: journalRow?.journal_mode ?? 'unknown',
        foreignKeysEnabled: fkRow?.foreign_keys === 1,
        integrityOk: integrity.ok,
        integrityResult: integrity.integrityResult,
        foreignKeyErrors: integrity.foreignKeyErrors,
        lastVerifiedBackup: lastBackup ? mapBackupHistoryRow(lastBackup) : null,
        totalSuccessfulBackups: backupCount,
        transactionCounts: txCounts ?? { sales: 0, purchases: 0, movements: 0 },
    };
}
//# sourceMappingURL=settingsBackupRepo.js.map