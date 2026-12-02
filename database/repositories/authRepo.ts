import crypto from 'node:crypto';
import type { DbClient } from '../connection';
import { AppError } from '../errors';
import { bootstrapBusinessDefaults } from '../seed';
import { writeAuditLog } from './helpers';
import type {
  InvoiceTitle,
  PaperSize,
  PaymentMethod,
  PermissionCode,
  RoleName,
  UserSession,
} from '../../electron/shared/types';

export function hashSecret(secret: string): { hash: string; salt: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(secret, salt, 64).toString('hex');
  return { hash, salt };
}

export function verifySecret(secret: string, storedHash: string, storedSalt: string): boolean {
  if (!storedHash || !storedSalt) return false;
  try {
    const derived = crypto.scryptSync(secret, storedSalt, 64);
    const expected = Buffer.from(storedHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function generateRecoveryKey(): string {
  const chunk = () => crypto.randomBytes(2).toString('hex').toUpperCase();
  return `CFP-${chunk()}-${chunk()}-${chunk()}`;
}

export function getUserEffectivePermissions(db: DbClient, userId: number): PermissionCode[] {
  const user = db.get<{ role_id: number; is_owner: number }>(
    `SELECT role_id, is_owner FROM users WHERE id = ?`,
    userId
  );
  if (!user) return [];

  if (user.is_owner === 1) {
    const all = db.all<{ code: PermissionCode }>(`SELECT code FROM permissions ORDER BY id ASC`);
    return all.map((p) => p.code);
  }

  const rolePerms = db.all<{ code: PermissionCode }>(
    `SELECT p.code FROM role_permissions rp
     JOIN permissions p ON p.id = rp.permission_id
     WHERE rp.role_id = ?`,
    user.role_id
  );
  const permSet = new Set<PermissionCode>(rolePerms.map((p) => p.code));

  const overrides = db.all<{ code: PermissionCode; effect: 'allow' | 'deny' }>(
    `SELECT p.code, up.effect FROM user_permissions up
     JOIN permissions p ON p.id = up.permission_id
     WHERE up.user_id = ?`,
    userId
  );
  for (const ov of overrides) {
    if (ov.effect === 'allow') permSet.add(ov.code);
    else permSet.delete(ov.code);
  }
  return Array.from(permSet);
}

export function buildUserSession(db: DbClient, userId: number): UserSession {
  const row = db.get<{
    id: number;
    business_id: number;
    branch_id: number;
    username: string;
    full_name: string;
    email: string | null;
    phone: string | null;
    role_id: number;
    role_name: RoleName;
    role_display_name: string;
    is_owner: number;
    pin_hash: string | null;
  }>(
    `SELECT u.id, u.business_id, u.branch_id, u.username, u.full_name, u.email, u.phone,
            u.role_id, r.name AS role_name, r.display_name AS role_display_name, u.is_owner, u.pin_hash
     FROM users u
     JOIN roles r ON r.id = u.role_id
     WHERE u.id = ? AND u.is_active = 1`,
    userId
  );
  if (!row) {
    throw new AppError('UNAUTHORIZED', 'User account is inactive or not found.', undefined, 401);
  }
  return {
    id: row.id,
    businessId: row.business_id,
    branchId: row.branch_id,
    username: row.username,
    fullName: row.full_name,
    email: row.email,
    phone: row.phone,
    roleId: row.role_id,
    roleName: row.role_name,
    roleDisplayName: row.role_display_name,
    isOwner: row.is_owner === 1,
    hasPin: Boolean(row.pin_hash),
    permissions: getUserEffectivePermissions(db, row.id),
  };
}

export function hasSetupCompleted(db: DbClient): boolean {
  const row = db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM users`);
  if ((row?.cnt ?? 0) === 0) return false;
  const biz = db.get<{ is_setup_complete: number }>(`SELECT is_setup_complete FROM business_settings LIMIT 1`);
  return Boolean(biz?.is_setup_complete);
}

export interface InitialSetupInput {
  registrationMode?: boolean;
  businessName: string;
  ownerName: string;
  phone: string;
  email: string;
  address: string;
  city: string;
  state: string;
  pincode: string;
  logoPath?: string;
  currency?: string;
  financialYearStart?: string;
  financialYearEnd?: string;
  invoicePrefix?: string;
  invoiceStartNumber?: number;
  defaultPaymentMethod?: PaymentMethod;
  defaultInvoiceFormat?: PaperSize;
  defaultInvoiceTitle?: InvoiceTitle;
  taxFreeMode?: boolean;
  username: string;
  password: string;
  pin?: string;
  recoveryQuestion: string;
  recoveryAnswer: string;
  backupDirectory?: string;
}

export function completeInitialSetup(
  db: DbClient,
  input: InitialSetupInput
): { session: UserSession; recoveryKey: string; businessId: number } {
  const existingUsers = db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM users`);
  if ((existingUsers?.cnt ?? 0) > 0 && !input.registrationMode) {
    throw new AppError('VALIDATION_ERROR', 'Initial application setup has already been completed.');
  }
  if (!input.businessName.trim()) {
    throw new AppError('VALIDATION_ERROR', 'Business name is required.');
  }
  if (!input.ownerName.trim()) {
    throw new AppError('VALIDATION_ERROR', 'Owner name is required.');
  }
  if (!input.username.trim() || input.username.trim().length < 3) {
    throw new AppError('VALIDATION_ERROR', 'Username must be at least 3 characters.');
  }
  if (!input.password || input.password.length < 6) {
    throw new AppError('VALIDATION_ERROR', 'Password must be at least 6 characters.');
  }
  if (input.pin && !/^\d{4,6}$/.test(input.pin)) {
    throw new AppError('VALIDATION_ERROR', 'PIN must be 4 to 6 digits.');
  }

  const now = new Date().toISOString();
  const recoveryKey = generateRecoveryKey();
  const recoveryKeyHash = crypto.createHash('sha256').update(recoveryKey).digest('hex');
  const pwd = hashSecret(input.password);
  const pinCreds = input.pin ? hashSecret(input.pin) : null;
  const recAnswer = hashSecret(input.recoveryAnswer.trim().toLowerCase());

  const result = db.transaction(() => {
    const businessCount = db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM businesses`)?.cnt ?? 0;
    const bizCode = `BIZ-${String(businessCount + 1).padStart(3, '0')}`;
    const bizRes = db.run(
      `INSERT INTO businesses (name, code, is_active, created_at, updated_at) VALUES (?, ?, 1, ?, ?)`,
      input.businessName.trim(),
      bizCode,
      now,
      now
    );
    const businessId = bizRes.lastInsertRowid;

    const defaults = bootstrapBusinessDefaults(db, businessId, {
      businessName: input.businessName.trim(),
      invoicePrefix: (input.invoicePrefix || 'CFP-').trim(),
      invoiceStartNumber: Math.max(1, input.invoiceStartNumber || 1),
      backupDirectory: input.backupDirectory || '',
    });

    db.run(
      `UPDATE business_settings SET
         business_name = ?, owner_name = ?, phone = ?, email = ?, address = ?,
         city = ?, state = ?, pincode = ?, logo_path = ?, currency = ?,
         financial_year_start = COALESCE(NULLIF(?, ''), financial_year_start),
         financial_year_end = COALESCE(NULLIF(?, ''), financial_year_end),
         invoice_prefix = ?, invoice_start_number = ?, default_payment_method = ?,
         default_invoice_format = ?, default_invoice_title = ?, tax_free_mode = ?,
         backup_directory = ?, is_setup_complete = 1, updated_at = ?
       WHERE business_id = ?`,
      input.businessName.trim(),
      input.ownerName.trim(),
      input.phone.trim(),
      input.email.trim(),
      input.address.trim(),
      input.city.trim(),
      input.state.trim(),
      input.pincode.trim(),
      input.logoPath ?? '',
      input.currency || 'INR',
      input.financialYearStart || '',
      input.financialYearEnd || '',
      (input.invoicePrefix || 'CFP-').trim(),
      Math.max(1, input.invoiceStartNumber || 1),
      input.defaultPaymentMethod || 'cash',
      input.defaultInvoiceFormat || 'A4',
      input.defaultInvoiceTitle || 'CASH BILL',
      input.taxFreeMode === false ? 0 : 1,
      input.backupDirectory || '',
      now,
      businessId
    );

    const ownerRole = db.get<{ id: number }>(`SELECT id FROM roles WHERE name = 'owner'`);
    if (!ownerRole) {
      throw new AppError('INTERNAL_ERROR', 'System owner role is missing.');
    }

    const userRes = db.run(
      `INSERT INTO users (
        business_id, branch_id, username, full_name, email, phone,
        password_hash, password_salt, pin_hash, pin_salt,
        recovery_key_hash, recovery_question, recovery_answer_hash, recovery_answer_salt,
        role_id, is_owner, is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?)`,
      businessId,
      defaults.branchId,
      input.username.trim().toLowerCase(),
      input.ownerName.trim(),
      input.email.trim() || null,
      input.phone.trim() || null,
      pwd.hash,
      pwd.salt,
      pinCreds?.hash ?? null,
      pinCreds?.salt ?? null,
      recoveryKeyHash,
      input.recoveryQuestion.trim(),
      recAnswer.hash,
      recAnswer.salt,
      ownerRole.id,
      now,
      now
    );

    writeAuditLog(db, {
      businessId,
      userId: userRes.lastInsertRowid,
      username: input.username.trim().toLowerCase(),
      action: 'INITIAL_SETUP',
      entityType: 'business',
      entityId: businessId,
      summary: `Completed initial setup for ${input.businessName.trim()}`,
    });

    return {
      session: buildUserSession(db, userRes.lastInsertRowid),
      recoveryKey,
      businessId,
    };
  });

  return result;
}

export function authenticateUser(
  db: DbClient,
  username: string,
  password: string
): UserSession {
  const uname = username.trim().toLowerCase();
  const user = db.get<{
    id: number;
    business_id: number;
    username: string;
    password_hash: string;
    password_salt: string;
    is_active: number;
    failed_attempts: number;
    locked_until: string | null;
  }>(
    `SELECT id, business_id, username, password_hash, password_salt, is_active, failed_attempts, locked_until
     FROM users WHERE username = ?`,
    uname
  );

  if (!user || user.is_active !== 1) {
    throw new AppError('UNAUTHORIZED', 'Invalid username or password.', undefined, 401);
  }

  if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
    throw new AppError(
      'UNAUTHORIZED',
      'Account temporarily locked due to multiple failed login attempts. Please wait a few minutes or use recovery.',
      undefined,
      423
    );
  }

  const valid = verifySecret(password, user.password_hash, user.password_salt);
  const now = new Date().toISOString();

  if (!valid) {
    const attempts = user.failed_attempts + 1;
    const lockedUntil = attempts >= 5 ? new Date(Date.now() + 5 * 60 * 1000).toISOString() : null;
    db.run(
      `UPDATE users SET failed_attempts = ?, locked_until = ?, updated_at = ? WHERE id = ?`,
      attempts,
      lockedUntil,
      now,
      user.id
    );
    writeAuditLog(db, {
      businessId: user.business_id,
      userId: user.id,
      username: user.username,
      action: 'LOGIN_FAILED',
      entityType: 'user',
      entityId: user.id,
      summary: `Failed login attempt #${attempts} for ${user.username}`,
    });
    throw new AppError('UNAUTHORIZED', 'Invalid username or password.', undefined, 401);
  }

  db.run(
    `UPDATE users SET failed_attempts = 0, locked_until = NULL, last_login_at = ?, updated_at = ? WHERE id = ?`,
    now,
    now,
    user.id
  );
  writeAuditLog(db, {
    businessId: user.business_id,
    userId: user.id,
    username: user.username,
    action: 'LOGIN_SUCCESS',
    entityType: 'user',
    entityId: user.id,
    summary: `${user.username} signed in`,
  });

  return buildUserSession(db, user.id);
}

export function verifyUserPin(db: DbClient, userId: number, pin: string): boolean {
  const user = db.get<{ pin_hash: string | null; pin_salt: string | null; password_hash: string; password_salt: string }>(
    `SELECT pin_hash, pin_salt, password_hash, password_salt FROM users WHERE id = ? AND is_active = 1`,
    userId
  );
  if (!user) return false;
  if (user.pin_hash && user.pin_salt) {
    return verifySecret(pin, user.pin_hash, user.pin_salt);
  }
  return verifySecret(pin, user.password_hash, user.password_salt);
}

export function changeUserPassword(
  db: DbClient,
  userId: number,
  currentPassword: string,
  newPassword: string
): void {
  if (!newPassword || newPassword.length < 6) {
    throw new AppError('VALIDATION_ERROR', 'New password must be at least 6 characters.');
  }
  const user = db.get<{ id: number; business_id: number; username: string; password_hash: string; password_salt: string }>(
    `SELECT id, business_id, username, password_hash, password_salt FROM users WHERE id = ?`,
    userId
  );
  if (!user) throw new AppError('NOT_FOUND', 'User not found.');
  if (!verifySecret(currentPassword, user.password_hash, user.password_salt)) {
    throw new AppError('UNAUTHORIZED', 'Current password is incorrect.', undefined, 401);
  }
  const next = hashSecret(newPassword);
  const now = new Date().toISOString();
  db.run(
    `UPDATE users SET password_hash = ?, password_salt = ?, updated_at = ? WHERE id = ?`,
    next.hash,
    next.salt,
    now,
    userId
  );
  writeAuditLog(db, {
    businessId: user.business_id,
    userId: user.id,
    username: user.username,
    action: 'PASSWORD_CHANGED',
    entityType: 'user',
    entityId: user.id,
    summary: `Password changed for ${user.username}`,
  });
}

export function getRecoveryQuestion(db: DbClient, username: string): { question: string | null; hasRecoveryKey: boolean } {
  const user = db.get<{ recovery_question: string | null; recovery_key_hash: string | null }>(
    `SELECT recovery_question, recovery_key_hash FROM users WHERE username = ? AND is_active = 1`,
    username.trim().toLowerCase()
  );
  if (!user) {
    throw new AppError('NOT_FOUND', 'No active user found with that username.');
  }
  return {
    question: user.recovery_question,
    hasRecoveryKey: Boolean(user.recovery_key_hash),
  };
}

export function recoverPassword(
  db: DbClient,
  params: {
    username: string;
    recoveryKey?: string;
    recoveryAnswer?: string;
    newPassword: string;
  }
): { newRecoveryKey?: string } {
  if (!params.newPassword || params.newPassword.length < 6) {
    throw new AppError('VALIDATION_ERROR', 'New password must be at least 6 characters.');
  }
  const user = db.get<{
    id: number;
    business_id: number;
    username: string;
    recovery_key_hash: string | null;
    recovery_answer_hash: string | null;
    recovery_answer_salt: string | null;
  }>(
    `SELECT id, business_id, username, recovery_key_hash, recovery_answer_hash, recovery_answer_salt
     FROM users WHERE username = ? AND is_active = 1`,
    params.username.trim().toLowerCase()
  );
  if (!user) {
    throw new AppError('NOT_FOUND', 'User account not found.');
  }

  let verified = false;
  let rotateRecoveryKey = false;
  if (params.recoveryKey && user.recovery_key_hash) {
    const providedHash = crypto.createHash('sha256').update(params.recoveryKey.trim()).digest('hex');
    if (
      providedHash.length === user.recovery_key_hash.length &&
      crypto.timingSafeEqual(Buffer.from(providedHash), Buffer.from(user.recovery_key_hash))
    ) {
      verified = true;
      rotateRecoveryKey = true;
    }
  }
  if (!verified && params.recoveryAnswer && user.recovery_answer_hash && user.recovery_answer_salt) {
    if (verifySecret(params.recoveryAnswer.trim().toLowerCase(), user.recovery_answer_hash, user.recovery_answer_salt)) {
      verified = true;
    }
  }

  if (!verified) {
    throw new AppError('UNAUTHORIZED', 'Recovery key or security answer did not match.', undefined, 401);
  }

  const nextPwd = hashSecret(params.newPassword);
  const now = new Date().toISOString();
  let newRecoveryKey: string | undefined;
  let nextKeyHash = user.recovery_key_hash;
  if (rotateRecoveryKey) {
    newRecoveryKey = generateRecoveryKey();
    nextKeyHash = crypto.createHash('sha256').update(newRecoveryKey).digest('hex');
  }

  db.run(
    `UPDATE users SET password_hash = ?, password_salt = ?, recovery_key_hash = ?, failed_attempts = 0, locked_until = NULL, updated_at = ?
     WHERE id = ?`,
    nextPwd.hash,
    nextPwd.salt,
    nextKeyHash,
    now,
    user.id
  );

  writeAuditLog(db, {
    businessId: user.business_id,
    userId: user.id,
    username: user.username,
    action: 'PASSWORD_RECOVERED',
    entityType: 'user',
    entityId: user.id,
    summary: `Password recovered for ${user.username}`,
  });

  return { newRecoveryKey };
}

export function listUsers(db: DbClient, businessId: number) {
  const users = db.all<{
    id: number;
    business_id: number;
    branch_id: number;
    username: string;
    full_name: string;
    email: string | null;
    phone: string | null;
    role_id: number;
    role_name: string;
    role_display_name: string;
    is_owner: number;
    is_active: number;
    pin_hash: string | null;
    last_login_at: string | null;
    created_at: string;
  }>(
    `SELECT u.id, u.business_id, u.branch_id, u.username, u.full_name, u.email, u.phone,
            u.role_id, r.name AS role_name, r.display_name AS role_display_name,
            u.is_owner, u.is_active, u.pin_hash, u.last_login_at, u.created_at
     FROM users u
     JOIN roles r ON r.id = u.role_id
     WHERE u.business_id = ?
     ORDER BY u.is_owner DESC, u.full_name ASC`,
    businessId
  );

  return users.map((u) => ({
    id: u.id,
    businessId: u.business_id,
    branchId: u.branch_id,
    username: u.username,
    fullName: u.full_name,
    email: u.email,
    phone: u.phone,
    roleId: u.role_id,
    roleName: u.role_name,
    roleDisplayName: u.role_display_name,
    isOwner: u.is_owner === 1,
    isActive: u.is_active === 1,
    hasPin: Boolean(u.pin_hash),
    lastLoginAt: u.last_login_at,
    createdAt: u.created_at,
    permissions: getUserEffectivePermissions(db, u.id),
  }));
}

export function listRolesAndPermissions(db: DbClient) {
  const roles = db.all<{ id: number; name: string; display_name: string; description: string }>(
    `SELECT id, name, display_name, description FROM roles ORDER BY id ASC`
  );
  const permissions = db.all<{ id: number; code: string; name: string; description: string; module: string }>(
    `SELECT id, code, name, description, module FROM permissions ORDER BY id ASC`
  );
  const roleMappings = db.all<{ role_id: number; code: string }>(
    `SELECT rp.role_id, p.code FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id`
  );

  return {
    roles: roles.map((r) => ({
      ...r,
      permissions: roleMappings.filter((m) => m.role_id === r.id).map((m) => m.code),
    })),
    permissions,
  };
}

export function createUserAccount(
  db: DbClient,
  actor: UserSession,
  input: {
    businessId: number;
    branchId: number;
    username: string;
    fullName: string;
    email?: string;
    phone?: string;
    password: string;
    pin?: string;
    roleId: number;
    permissionOverrides?: Array<{ code: PermissionCode; effect: 'allow' | 'deny' }>;
  }
) {
  if (input.businessId !== actor.businessId) {
    throw new AppError('FORBIDDEN', 'You can only create staff accounts for your current business.', undefined, 403);
  }
  const branch = db.get<{ id: number }>(
    `SELECT id FROM branches WHERE id = ? AND business_id = ? AND is_active = 1`,
    input.branchId,
    input.businessId
  );
  if (!branch) {
    throw new AppError('VALIDATION_ERROR', 'Selected branch does not belong to the current business.');
  }
  const role = db.get<{ name: string }>(`SELECT name FROM roles WHERE id = ?`, input.roleId);
  if (!role) {
    throw new AppError('VALIDATION_ERROR', 'Selected role does not exist.');
  }
  if (role.name === 'owner' && !actor.isOwner) {
    throw new AppError('FORBIDDEN', 'Only the Owner can assign the Owner role.', undefined, 403);
  }

  const uname = input.username.trim().toLowerCase();
  if (!uname || uname.length < 3) {
    throw new AppError('VALIDATION_ERROR', 'Username must be at least 3 characters.');
  }
  if (!input.password || input.password.length < 6) {
    throw new AppError('VALIDATION_ERROR', 'Password must be at least 6 characters.');
  }
  if (input.pin && !/^\d{4,6}$/.test(input.pin)) {
    throw new AppError('VALIDATION_ERROR', 'PIN must be 4 to 6 digits.');
  }

  const existing = db.get<{ id: number }>(`SELECT id FROM users WHERE username = ?`, uname);
  if (existing) {
    throw new AppError('VALIDATION_ERROR', `Username "${uname}" already exists.`);
  }

  const pwd = hashSecret(input.password);
  const pinCreds = input.pin ? hashSecret(input.pin) : null;
  const now = new Date().toISOString();

  return db.transaction(() => {
    const res = db.run(
      `INSERT INTO users (
        business_id, branch_id, username, full_name, email, phone,
        password_hash, password_salt, pin_hash, pin_salt, role_id, is_owner, is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?)`,
      input.businessId,
      input.branchId,
      uname,
      input.fullName.trim(),
      input.email?.trim() || null,
      input.phone?.trim() || null,
      pwd.hash,
      pwd.salt,
      pinCreds?.hash ?? null,
      pinCreds?.salt ?? null,
      input.roleId,
      now,
      now
    );

    if (input.permissionOverrides && input.permissionOverrides.length > 0) {
      for (const ov of input.permissionOverrides) {
        const p = db.get<{ id: number }>(`SELECT id FROM permissions WHERE code = ?`, ov.code);
        if (p) {
          db.run(
            `INSERT OR REPLACE INTO user_permissions (user_id, permission_id, effect) VALUES (?, ?, ?)`,
            res.lastInsertRowid,
            p.id,
            ov.effect
          );
        }
      }
    }

    writeAuditLog(db, {
      businessId: input.businessId,
      userId: actor.id,
      username: actor.username,
      action: 'USER_CREATED',
      entityType: 'user',
      entityId: res.lastInsertRowid,
      summary: `Created staff account ${uname}`,
    });

    return buildUserSession(db, res.lastInsertRowid);
  });
}

export function updateUserAccount(
  db: DbClient,
  actor: UserSession,
  input: {
    userId: number;
    fullName: string;
    email?: string;
    phone?: string;
    roleId: number;
    branchId: number;
    isActive: boolean;
    newPassword?: string;
    newPin?: string;
    permissionOverrides?: Array<{ code: PermissionCode; effect: 'allow' | 'deny' }>;
  }
) {
  const target = db.get<{ id: number; business_id: number; username: string; is_owner: number }>(
    `SELECT id, business_id, username, is_owner FROM users WHERE id = ?`,
    input.userId
  );
  if (!target) {
    throw new AppError('NOT_FOUND', 'User not found.');
  }
  if (target.is_owner === 1 && !input.isActive) {
    throw new AppError('VALIDATION_ERROR', 'The primary Owner account cannot be deactivated.');
  }
  if (input.newPassword && input.newPassword.length < 6) {
    throw new AppError('VALIDATION_ERROR', 'New password must be at least 6 characters.');
  }
  if (input.newPin && !/^\d{4,6}$/.test(input.newPin)) {
    throw new AppError('VALIDATION_ERROR', 'PIN must be 4 to 6 digits.');
  }

  const now = new Date().toISOString();
  db.transaction(() => {
    db.run(
      `UPDATE users SET full_name = ?, email = ?, phone = ?, role_id = ?, branch_id = ?, is_active = ?, updated_at = ?
       WHERE id = ?`,
      input.fullName.trim(),
      input.email?.trim() || null,
      input.phone?.trim() || null,
      input.roleId,
      input.branchId,
      input.isActive ? 1 : 0,
      now,
      target.id
    );

    if (input.newPassword) {
      const pwd = hashSecret(input.newPassword);
      db.run(
        `UPDATE users SET password_hash = ?, password_salt = ?, updated_at = ? WHERE id = ?`,
        pwd.hash,
        pwd.salt,
        now,
        target.id
      );
    }

    if (input.newPin) {
      const pin = hashSecret(input.newPin);
      db.run(
        `UPDATE users SET pin_hash = ?, pin_salt = ?, updated_at = ? WHERE id = ?`,
        pin.hash,
        pin.salt,
        now,
        target.id
      );
    }

    if (input.permissionOverrides) {
      db.run(`DELETE FROM user_permissions WHERE user_id = ?`, target.id);
      for (const ov of input.permissionOverrides) {
        const p = db.get<{ id: number }>(`SELECT id FROM permissions WHERE code = ?`, ov.code);
        if (p) {
          db.run(
            `INSERT INTO user_permissions (user_id, permission_id, effect) VALUES (?, ?, ?)`,
            target.id,
            p.id,
            ov.effect
          );
        }
      }
    }

    writeAuditLog(db, {
      businessId: target.business_id,
      userId: actor.id,
      username: actor.username,
      action: 'USER_UPDATED',
      entityType: 'user',
      entityId: target.id,
      summary: `Updated staff account ${target.username}`,
    });
  });
}
