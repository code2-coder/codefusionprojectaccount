export type AppErrorCode =
  | 'DB_LOCKED'
  | 'DISK_FULL'
  | 'DB_CORRUPT'
  | 'CONSTRAINT_VIOLATION'
  | 'NOT_FOUND'
  | 'VALIDATION_ERROR'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'DUPLICATE_INVOICE'
  | 'DUPLICATE_SUPPLIER_NAME'
  | 'DUPLICATE_SUPPLIER_PHONE'
  | 'DUPLICATE_SUBMISSION'
  | 'INSUFFICIENT_STOCK'
  | 'PRINTER_ERROR'
  | 'BACKUP_ERROR'
  | 'MIGRATION_ERROR'
  | 'INTERNAL_ERROR';

export class AppError extends Error {
  public readonly code: AppErrorCode;
  public readonly userMessage: string;
  public readonly statusCode: number;

  constructor(code: AppErrorCode, userMessage: string, technicalDetail?: string, statusCode = 400) {
    super(technicalDetail || userMessage);
    this.name = 'AppError';
    this.code = code;
    this.userMessage = userMessage;
    this.statusCode = statusCode;
  }
}

export function mapSqliteError(err: unknown, fallbackMessage = 'A database error occurred.'): AppError {
  if (err instanceof AppError) return err;
  const msg = err instanceof Error ? err.message : String(err);
  const code = (err as { code?: string; errcode?: number })?.code ?? '';

  if (msg.includes('database is locked') || code === 'SQLITE_BUSY') {
    return new AppError(
      'DB_LOCKED',
      'Database is temporarily busy processing another action. Please retry in a moment.',
      msg,
      503
    );
  }
  if (msg.includes('database or disk is full') || msg.includes('ENOSPC') || code === 'SQLITE_FULL') {
    return new AppError(
      'DISK_FULL',
      'Insufficient disk space available. Free up disk space before continuing to protect your data.',
      msg,
      507
    );
  }
  if (msg.includes('malformed') || msg.includes('not a database') || code === 'SQLITE_CORRUPT') {
    return new AppError(
      'DB_CORRUPT',
      'Database integrity error detected. Please restore from a verified backup immediately.',
      msg,
      500
    );
  }
  if (msg.includes('UNIQUE constraint failed: sales.business_id, sales.invoice_number')) {
    return new AppError(
      'DUPLICATE_INVOICE',
      'Duplicate invoice number detected. Please verify invoice numbering settings.',
      msg,
      409
    );
  }
  if (msg.includes('UNIQUE constraint failed') && msg.includes('idempotency_key')) {
    return new AppError(
      'DUPLICATE_SUBMISSION',
      'This transaction was already submitted and recorded.',
      msg,
      409
    );
  }
  if (msg.includes('CONSTRAINT') || msg.includes('FOREIGN KEY constraint failed')) {
    return new AppError(
      'CONSTRAINT_VIOLATION',
      'This record is referenced by existing transactions and cannot be modified or removed.',
      msg,
      409
    );
  }
  return new AppError('INTERNAL_ERROR', fallbackMessage, msg, 500);
}
