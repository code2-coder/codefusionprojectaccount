import React, { useCallback, useEffect, useState } from 'react';
import { Edit3, KeyRound, Plus } from 'lucide-react';
import { api } from '../../services/api';
import { useApp } from '../../stores/AppContext';
import { formatDateTimeIST } from '@shared/calculations';
import {
  Button,
  DataTable,
  Field,
  ModalDialog,
  PageHeader,
  StatusBadge,
  type TableColumn,
  inputClass,
} from '../../components/UiPrimitives';
import type { PermissionCode } from '@shared/types';

export function StaffUsersModule() {
  const { branches, session, refreshTick, notify } = useApp();
  const [users, setUsers] = useState<any[]>([]);
  const [roles, setRoles] = useState<any[]>([]);
  const [permissions, setPermissions] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editUserId, setEditUserId] = useState<number | null>(null);
  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('');
  const [roleId, setRoleId] = useState<number>(1);
  const [branchId, setBranchId] = useState<number>(branches[0]?.id ?? 1);
  const [isActive, setIsActive] = useState(true);
  const [selectedOverrides, setSelectedOverrides] = useState<Record<string, 'default' | 'allow' | 'deny'>>({});

  const [pwdModalOpen, setPwdModalOpen] = useState(false);
  const [curPwd, setCurPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.listUsers<{ users: any[]; roles: any[]; permissions: any[] }>();
      setUsers(res.users);
      setRoles(res.roles);
      setPermissions(res.permissions);
    } catch (err) {
      notify('error', 'Access Denied / Error', err instanceof Error ? err.message : 'Unable to load staff accounts.');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers, refreshTick]);

  const openCreate = () => {
    setEditUserId(null);
    setUsername('');
    setFullName('');
    setEmail('');
    setPhone('');
    setPassword('');
    setPin('');
    const cashier = roles.find((r) => r.name === 'cashier') ?? roles[0];
    setRoleId(cashier?.id ?? 1);
    setBranchId(branches[0]?.id ?? 1);
    setIsActive(true);
    setSelectedOverrides({});
    setModalOpen(true);
  };

  const openEdit = (u: any) => {
    setEditUserId(u.id);
    setUsername(u.username);
    setFullName(u.fullName);
    setEmail(u.email || '');
    setPhone(u.phone || '');
    setPassword('');
    setPin('');
    setRoleId(u.roleId);
    setBranchId(u.branchId);
    setIsActive(u.isActive);
    const rolePerms = new Set<string>(roles.find((r) => r.id === u.roleId)?.permissions ?? []);
    const userPerms = new Set<string>(u.permissions ?? []);
    const ov: Record<string, 'default' | 'allow' | 'deny'> = {};
    for (const p of permissions) {
      if (userPerms.has(p.code) && !rolePerms.has(p.code)) ov[p.code] = 'allow';
      else if (!userPerms.has(p.code) && rolePerms.has(p.code)) ov[p.code] = 'deny';
      else ov[p.code] = 'default';
    }
    setSelectedOverrides(ov);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const permissionOverrides = Object.entries(selectedOverrides)
      .filter(([, eff]) => eff !== 'default')
      .map(([code, effect]) => ({ code: code as PermissionCode, effect: effect as 'allow' | 'deny' }));

    try {
      if (editUserId) {
        await api.updateUser({
          userId: editUserId,
          fullName,
          email,
          phone,
          roleId,
          branchId,
          isActive,
          newPassword: password || undefined,
          newPin: pin || undefined,
          permissionOverrides,
        });
        notify('success', 'User Updated', `${fullName} updated.`);
      } else {
        await api.createUser({
          username,
          fullName,
          email,
          phone,
          password,
          pin: pin || undefined,
          roleId,
          branchId,
          permissionOverrides,
        });
        notify('success', 'User Created', `Created account @${username}`);
      }
      setModalOpen(false);
      await loadUsers();
    } catch (err) {
      notify('error', 'Save Failed', err instanceof Error ? err.message : 'Unable to save user.');
    }
  };

  const columns: TableColumn<any>[] = [
    {
      key: 'name',
      header: 'User',
      render: (r) => (
        <div>
          <div className="font-semibold">{r.fullName}</div>
          <div className="text-[11px] text-[#6B7280]">@{r.username}</div>
        </div>
      ),
    },
    { key: 'role', header: 'Role', render: (r) => <StatusBadge label={r.roleDisplayName} tone={r.isOwner ? 'solid' : 'neutral'} /> },
    { key: 'pin', header: 'PIN Lock', render: (r) => (r.hasPin ? 'Configured' : 'Password Only') },
    { key: 'last_login', header: 'Last Login', render: (r) => formatDateTimeIST(r.lastLoginAt) },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge label={r.isActive ? 'ACTIVE' : 'DISABLED'} tone={r.isActive ? 'solid' : 'danger'} /> },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => (
        <Button size="sm" variant="ghost" aria-label={`Edit ${r.username}`} onClick={() => openEdit(r)}>
          <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
        </Button>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Staff, Users & Role Permissions"
        subtitle={`Signed in as ${session?.fullName} (${session?.roleDisplayName}) • Backend-enforced RBAC across 6 roles`}
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => setPwdModalOpen(true)}>
              <KeyRound className="w-3.5 h-3.5" aria-hidden="true" /> Change My Password
            </Button>
            <Button size="sm" onClick={openCreate}>
              <Plus className="w-4 h-4" aria-hidden="true" /> Add Staff User
            </Button>
          </>
        }
      />

      <DataTable caption="Staff Accounts" columns={columns} rows={users} rowKey={(r) => r.id} loading={loading} />

      <ModalDialog open={modalOpen} onClose={() => setModalOpen(false)} title={editUserId ? `Edit @${username}` : 'Create Staff Account'} size="wide">
        <form onSubmit={handleSave} className="flex flex-col gap-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {!editUserId && (
              <Field label="Username" htmlFor="uf-uname" required>
                <input id="uf-uname" className={inputClass} value={username} onChange={(e) => setUsername(e.target.value)} required />
              </Field>
            )}
            <Field label="Full Name" htmlFor="uf-fname" required>
              <input id="uf-fname" className={inputClass} value={fullName} onChange={(e) => setFullName(e.target.value)} required />
            </Field>
            <Field label="Role" htmlFor="uf-role">
              <select id="uf-role" className={inputClass} value={roleId} onChange={(e) => setRoleId(Number(e.target.value))}>
                {roles.map((r) => <option key={r.id} value={r.id}>{r.display_name}</option>)}
              </select>
            </Field>
            <Field label="Branch" htmlFor="uf-branch">
              <select id="uf-branch" className={inputClass} value={branchId} onChange={(e) => setBranchId(Number(e.target.value))}>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </Field>
            <Field label={editUserId ? 'New Password (optional)' : 'Password'} htmlFor="uf-pwd" required={!editUserId}>
              <input id="uf-pwd" type="password" className={inputClass} value={password} onChange={(e) => setPassword(e.target.value)} required={!editUserId} />
            </Field>
            <Field label="Quick-Lock PIN (4-6 digits)" htmlFor="uf-pin">
              <input id="uf-pin" type="password" inputMode="numeric" maxLength={6} className={inputClass} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))} />
            </Field>
            <Field label="Phone" htmlFor="uf-phone">
              <input id="uf-phone" className={inputClass} value={phone} onChange={(e) => setPhone(e.target.value)} />
            </Field>
            <Field label="Email" htmlFor="uf-email">
              <input id="uf-email" type="email" className={inputClass} value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
          </div>

          <fieldset className="border border-[#E5E7EB] rounded p-3">
            <legend className="text-xs font-semibold px-1">Per-User Permission Overrides</legend>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
              {permissions.map((p) => (
                <div key={p.code} className="flex items-center justify-between gap-2 p-2 border border-[#E5E7EB] rounded">
                  <span className="truncate-line" title={p.name}>{p.name}</span>
                  <select
                    aria-label={`Permission override for ${p.name}`}
                    className="border border-[#767676] rounded px-1.5 py-0.5 text-[11px] bg-[#FFFFFF]"
                    value={selectedOverrides[p.code] ?? 'default'}
                    onChange={(e) => setSelectedOverrides((prev) => ({ ...prev, [p.code]: e.target.value as any }))}
                  >
                    <option value="default">Role Default</option>
                    <option value="allow">Allow</option>
                    <option value="deny">Deny</option>
                  </select>
                </div>
              ))}
            </div>
          </fieldset>

          <div className="flex items-center justify-between pt-2">
            <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
              <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} className="accent-[#111111]" />
              Account Active
            </label>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setModalOpen(false)}>Cancel</Button>
              <Button type="submit">{editUserId ? 'Update User' : 'Create User'}</Button>
            </div>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog open={pwdModalOpen} onClose={() => setPwdModalOpen(false)} title="Change Your Password" size="sm">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api.changePassword(curPwd, newPwd);
              setPwdModalOpen(false);
              setCurPwd('');
              setNewPwd('');
              notify('success', 'Password Updated', 'Your local password has been changed.');
            } catch (err) {
              notify('error', 'Failed', err instanceof Error ? err.message : 'Unable to change password.');
            }
          }}
          className="flex flex-col gap-3"
        >
          <Field label="Current Password" htmlFor="cp-cur" required>
            <input id="cp-cur" type="password" className={inputClass} value={curPwd} onChange={(e) => setCurPwd(e.target.value)} required />
          </Field>
          <Field label="New Password (min 6 chars)" htmlFor="cp-new" required>
            <input id="cp-new" type="password" minLength={6} className={inputClass} value={newPwd} onChange={(e) => setNewPwd(e.target.value)} required />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setPwdModalOpen(false)}>Cancel</Button>
            <Button type="submit">Update Password</Button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
