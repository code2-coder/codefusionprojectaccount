import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, DatabaseBackup, FolderOpen, Lock, RotateCcw, ShieldCheck } from 'lucide-react';
import { api } from '../../services/api';
import { useApp } from '../../stores/AppContext';
import { formatDateTimeIST } from '@shared/calculations';
import {
  Button,
  Card,
  DataTable,
  Field,
  KpiCard,
  PageHeader,
  StatusBadge,
  type TableColumn,
  inputClass,
} from '../../components/UiPrimitives';

function formatBytes(bytes: number | null): string {
  if (bytes === null || bytes === undefined) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function BackupRestoreModule() {
  const { defaultBackupDir, activeBusiness, reloadBootstrap, refreshTick, confirm, notify } = useApp();
  const [data, setData] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'history' | 'audit' | 'logs'>('history');
  const [historySearch, setHistorySearch] = useState('');
  const [historyType, setHistoryType] = useState('all');

  const [customBackupDir, setCustomBackupDir] = useState(activeBusiness?.backupDirectory || defaultBackupDir);
  const [backupPassphrase, setBackupPassphrase] = useState('');
  const [runningBackup, setRunningBackup] = useState(false);

  const [restorePath, setRestorePath] = useState('');
  const [restorePassphrase, setRestorePassphrase] = useState('');
  const [restoring, setRestoring] = useState(false);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getBackupStatus<any>();
      setData(res);
    } catch (err) {
      notify('error', 'Status Error', err instanceof Error ? err.message : 'Unable to query backup status.');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    loadStatus();
  }, [loadStatus, refreshTick]);

  const handleManualBackup = async (e: React.FormEvent) => {
    e.preventDefault();
    setRunningBackup(true);
    try {
      const res = await api.createManualBackup<any>({
        targetDir: customBackupDir,
        passphrase: backupPassphrase || undefined,
      });
      setBackupPassphrase('');
      await loadStatus();
      notify('success', 'Verified Backup Created', `${res.filePath} (${formatBytes(res.fileSizeBytes)})`);
    } catch (err) {
      notify('error', 'Backup Failed', err instanceof Error ? err.message : 'Backup failed.');
    } finally {
      setRunningBackup(false);
    }
  };

  const handlePickRestoreFile = async () => {
    const file = await api.pickBackupFile();
    if (file) setRestorePath(file);
  };

  const handleVerifyRestoreFile = async () => {
    if (!restorePath) return;
    try {
      const res = await api.verifyBackup(restorePath, restorePassphrase || undefined);
      notify('success', 'Integrity Verified', res.isEncrypted ? 'Encrypted archive verified cleanly.' : 'SQLite backup passed integrity & schema checks.');
    } catch (err) {
      notify('error', 'Verification Failed', err instanceof Error ? err.message : 'Invalid backup file.');
    }
  };

  const handleRestore = async () => {
    if (!restorePath) return;
    const ok = await confirm({
      title: 'Confirm Database Restoration',
      message: 'Restoring replaces your current working database with the selected backup. Code Fusion Projects will automatically create a verified pre-restore safety backup of your current data first.',
      confirmLabel: 'Verify & Restore Database',
      destructive: true,
    });
    if (!ok) return;

    setRestoring(true);
    try {
      const res = await api.restoreBackup(restorePath, restorePassphrase || undefined);
      await reloadBootstrap();
      await loadStatus();
      setRestorePassphrase('');
      notify('success', 'Database Restored Safely', `Pre-restore snapshot kept at: ${res.preRestoreBackupPath}`);
    } catch (err) {
      notify('error', 'Restore Failed', err instanceof Error ? err.message : 'Restoration aborted; previous database preserved.');
    } finally {
      setRestoring(false);
    }
  };

  const status = data?.status;
  const databaseHealth = !status
    ? 'CHECKING'
    : !status.integrityOk
      ? 'CRITICAL'
      : status.foreignKeysEnabled
        ? 'HEALTHY'
        : 'WARNING';
  const historyRows = (data?.history ?? []).filter((row: any) => {
    const matchesSearch = `${row.filePath} ${row.backupType}`.toLowerCase().includes(historySearch.trim().toLowerCase());
    const matchesType = historyType === 'all' || row.backupType === historyType;
    return matchesSearch && matchesType;
  });
  const historyCols: TableColumn<any>[] = [
    { key: 'createdAt', header: 'Date & Time', render: (r) => <span className="text-xs text-[#6B7280]">{formatDateTimeIST(r.createdAt)}</span> },
    { key: 'backupType', header: 'Trigger', render: (r) => <StatusBadge label={String(r.backupType).toUpperCase()} /> },
    { key: 'filePath', header: 'Backup File', render: (r) => <span className="text-xs break-all">{r.filePath}</span> },
    { key: 'size', header: 'Size', align: 'right', render: (r) => formatBytes(r.fileSizeBytes) },
    { key: 'encrypted', header: 'Security', render: (r) => (r.isEncrypted ? <StatusBadge label="AES-256-GCM" tone="solid" /> : 'Plain SQLite') },
    { key: 'status', header: 'Verification', render: (r) => <StatusBadge label={r.integrityVerified && r.status === 'success' ? 'VERIFIED' : 'FAILED'} tone={r.status === 'success' ? 'solid' : 'danger'} /> },
  ];

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Data Safety, Backup & Recovery"
        subtitle="Online SQLite backup API, integrity checks, AES-256-GCM encrypted archives, and atomic rollback-safe restore"
      />

      {/* Explicit Physical Risk Advisory (Section 23) */}
      <div className="p-3.5 rounded-lg border border-[#111111] bg-[#F9FAFB] flex items-start gap-3 text-xs text-[#111111]">
        <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
        <div>
          <strong>Important Data Protection Advisory:</strong> Local-only storage on this computer cannot protect your business records against physical hard-disk failure, theft, ransomware, or device destruction. Always export verified backups (optionally encrypted) to an <strong>external USB drive or secondary storage</strong> regularly.
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard
          label="Database Status"
          value={loading ? 'Checking...' : databaseHealth}
          subtext={`${status?.integrityResult || 'Integrity check pending'} • FK: ${status?.foreignKeysEnabled ? 'ON' : 'OFF'}`}
          alert={!loading && databaseHealth !== 'HEALTHY'}
        />
        <KpiCard
          label="Database Size"
          value={formatBytes(status?.dbSizeBytes ?? 0)}
          subtext={`Journal mode: ${status?.journalMode || '—'}`}
        />
        <KpiCard
          label="Available Disk Space"
          value={formatBytes(status?.freeDiskBytes ?? null)}
          subtext="On the database storage volume"
        />
        <KpiCard
          label="Verified Backups"
          value={String(status?.totalSuccessfulBackups ?? 0)}
          subtext="Verified successful backups"
        />
        <KpiCard
          label="Last Successful Backup"
          value={status?.lastVerifiedBackup ? formatDateTimeIST(status.lastVerifiedBackup.createdAt) : 'None yet'}
          subtext={status?.lastVerifiedBackup ? status.lastVerifiedBackup.backupType.toUpperCase() : 'Create a backup to protect your data'}
        />
        <KpiCard
          label="Recorded Transactions"
          value={String((status?.transactionCounts?.sales ?? 0) + (status?.transactionCounts?.purchases ?? 0))}
          subtext={`Sales: ${status?.transactionCounts?.sales ?? 0} • Purchases: ${status?.transactionCounts?.purchases ?? 0}`}
        />
        <KpiCard
          label="Backup Storage Location"
          value={customBackupDir ? 'Configured' : 'Not configured'}
          subtext={customBackupDir || defaultBackupDir}
        />
        <KpiCard
          label="Last Integrity Check"
          value={status?.integrityCheckedAt ? formatDateTimeIST(status.integrityCheckedAt) : 'Pending'}
          subtext={status?.integrityOk ? 'Database integrity and foreign keys checked' : status?.integrityResult || 'Check not completed'}
          alert={databaseHealth === 'CRITICAL'}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Manual & Encrypted External Backup */}
        <Card className="p-4 flex flex-col gap-3">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <DatabaseBackup className="w-4 h-4" aria-hidden="true" />
            <span>Create Verified Backup (Local or External Drive)</span>
          </div>
          <form onSubmit={handleManualBackup} className="flex flex-col gap-3">
            <Field label="Target Backup Directory (USB / External Drive / Folder)" htmlFor="bk-dir">
              <div className="flex gap-2">
                <input id="bk-dir" className={inputClass} value={customBackupDir} onChange={(e) => setCustomBackupDir(e.target.value)} />
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={async () => {
                    const dir = await api.pickDirectory();
                    if (dir) setCustomBackupDir(dir);
                  }}
                >
                  <FolderOpen className="w-4 h-4" aria-hidden="true" /> Browse
                </Button>
              </div>
            </Field>
            <Field
              label="Optional Encryption Passphrase (AES-256-GCM)"
              htmlFor="bk-pass"
              hint="Leave blank for standard .sqlite backup, or enter a passphrase to create an encrypted .cfpbak archive."
            >
              <input
                id="bk-pass"
                type="password"
                className={inputClass}
                value={backupPassphrase}
                onChange={(e) => setBackupPassphrase(e.target.value)}
                placeholder="Optional passphrase for encrypted archive"
              />
            </Field>
            <Button type="submit" disabled={runningBackup}>
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              {runningBackup ? 'Backing Up & Verifying...' : 'Run Verified Backup Now'}
            </Button>
          </form>
        </Card>

        {/* Atomic Restore */}
        <Card className="p-4 flex flex-col gap-3">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            <span>Verify &amp; Restore From Backup</span>
          </div>
          <Field label="Backup File (.sqlite or encrypted .cfpbak)" htmlFor="rs-file">
            <div className="flex gap-2">
              <input id="rs-file" className={inputClass} value={restorePath} onChange={(e) => setRestorePath(e.target.value)} placeholder="Select a backup file..." />
              <Button variant="secondary" size="sm" onClick={handlePickRestoreFile}>
                Browse
              </Button>
            </div>
          </Field>
          <Field label="Decryption Passphrase (if encrypted .cfpbak)" htmlFor="rs-pass">
            <input
              id="rs-pass"
              type="password"
              className={inputClass}
              value={restorePassphrase}
              onChange={(e) => setRestorePassphrase(e.target.value)}
              placeholder="Required only for encrypted backups"
            />
          </Field>
          <div className="flex gap-2">
            <Button variant="secondary" disabled={!restorePath} onClick={handleVerifyRestoreFile}>
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" /> Test Recovery
            </Button>
            <Button variant="danger" disabled={!restorePath || restoring} onClick={handleRestore}>
              <Lock className="w-4 h-4" aria-hidden="true" /> {restoring ? 'Restoring...' : 'Restore Database'}
            </Button>
          </div>
        </Card>
      </div>

      <div className="flex gap-2">
        <Button variant={tab === 'history' ? 'primary' : 'secondary'} size="sm" onClick={() => setTab('history')}>
          Backup History
        </Button>
        <Button variant={tab === 'audit' ? 'primary' : 'secondary'} size="sm" onClick={() => setTab('audit')}>
          Security &amp; Financial Audit Log
        </Button>
        <Button variant={tab === 'logs' ? 'primary' : 'secondary'} size="sm" onClick={() => setTab('logs')}>
          System Error Logs
        </Button>
      </div>

      {tab === 'history' && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Search backups" htmlFor="backup-search">
              <input
                id="backup-search"
                className={inputClass}
                value={historySearch}
                onChange={(event) => setHistorySearch(event.target.value)}
                placeholder="Search by file or backup type"
              />
            </Field>
            <Field label="Backup type" htmlFor="backup-type-filter">
              <select id="backup-type-filter" className={inputClass} value={historyType} onChange={(event) => setHistoryType(event.target.value)}>
                <option value="all">All backup types</option>
                <option value="startup">Startup</option>
                <option value="scheduled">Scheduled</option>
                <option value="manual">Manual</option>
                <option value="pre_migration">Pre-migration</option>
                <option value="pre_restore">Pre-restore</option>
              </select>
            </Field>
          </div>
          <DataTable caption="Backup History" columns={historyCols} rows={historyRows} rowKey={(r) => r.id} loading={loading} />
        </>
      )}

      {tab === 'audit' && (
        <DataTable
          caption="Audit Log"
          columns={[
            { key: 'created_at', header: 'Time', render: (r: any) => <span className="text-xs text-[#6B7280]">{formatDateTimeIST(r.created_at)}</span> },
            { key: 'username', header: 'User', render: (r: any) => r.username },
            { key: 'action', header: 'Action', render: (r: any) => <StatusBadge label={r.action} /> },
            { key: 'summary', header: 'Summary', render: (r: any) => r.summary },
          ]}
          rows={data?.auditLogs ?? []}
          rowKey={(r: any) => r.id}
        />
      )}

      {tab === 'logs' && (
        <Card className="p-4">
          <pre className="m-0 text-xs font-mono whitespace-pre-wrap max-h-80 overflow-y-auto text-[#111111]">
            {(data?.recentSystemLogs ?? []).join('\n') || 'No technical errors logged.'}
          </pre>
        </Card>
      )}
    </div>
  );
}
