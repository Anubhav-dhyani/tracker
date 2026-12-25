import { useEffect, useState, type FormEvent } from 'react';
import { Modal } from './Modal';
import type { AppUser, UserPayload } from '../types';

interface UserEditorModalProps {
  open: boolean;
  user: AppUser | null; // null = create
  currentUserId: string;
  onClose: () => void;
  onSubmit: (payload: UserPayload, editingId: string | null) => Promise<void>;
}

const inputCls =
  'w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-[14px] text-zinc-900 focus:border-emerald-600';
const labelCls = 'flex flex-col gap-1 text-[12.5px] font-semibold text-zinc-700';

export function UserEditorModal({ open, user, currentUserId, onClose, onSubmit }: UserEditorModalProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<'admin' | 'user'>('user');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const isSelf = Boolean(user && user.id === currentUserId);

  useEffect(() => {
    if (!open) return;
    setError('');
    setBusy(false);
    setPassword('');
    if (user) {
      setName(user.name);
      setEmail(user.email);
      setPhone(user.phone || '');
      setRole(user.role === 'admin' ? 'admin' : 'user');
    } else {
      setName('');
      setEmail('');
      setPhone('');
      setRole('user');
    }
  }, [open, user]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!user && password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (user && password && password.length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }
    setBusy(true);
    try {
      const payload: UserPayload = { name: name.trim(), email: email.trim(), phone: phone.trim(), role };
      if (password) payload.password = password;
      await onSubmit(payload, user?.id || null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={busy ? undefined : onClose}
      title={user ? `Edit ${user.name}` : 'Add a Team Member'}
      description={user ? undefined : 'Share the email and password with them so they can sign in.'}
      dismissable={!busy}
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
        <label className={labelCls}>
          Full name
          <input required minLength={2} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} className={inputCls} />
        </label>

        <label className={labelCls}>
          Email (used to sign in)
          <input
            type="email"
            required
            maxLength={120}
            autoComplete="off"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={inputCls}
          />
        </label>

        <label className={labelCls}>
          WhatsApp number
          <input
            type="tel"
            inputMode="numeric"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="919876543210 or 9876543210"
            className={`${inputCls} tabular-nums`}
          />
          <span className="font-normal text-[12px] text-zinc-500">
            Include the country code. 10-digit numbers are treated as Indian (+91). Leave empty for no WhatsApp messages.
          </span>
        </label>

        <fieldset className="flex flex-col gap-1.5" disabled={isSelf}>
          <legend className="mb-1 text-[12.5px] font-semibold text-zinc-700">Role</legend>
          <div className="grid grid-cols-2 gap-2">
            {(['user', 'admin'] as const).map((r) => (
              <label
                key={r}
                className={`flex cursor-pointer flex-col rounded-lg border px-3 py-2 text-[13px] ${
                  role === r ? 'border-emerald-600 bg-emerald-50' : 'border-zinc-300 bg-white'
                } ${isSelf ? 'cursor-not-allowed opacity-60' : ''}`}
              >
                <span className="flex items-center gap-2 font-semibold text-zinc-900">
                  <input
                    type="radio"
                    name="role"
                    value={r}
                    checked={role === r}
                    onChange={() => setRole(r)}
                    className="accent-emerald-600"
                  />
                  {r === 'admin' ? 'Admin' : 'User'}
                </span>
                <span className="mt-0.5 text-[12px] text-zinc-500">
                  {r === 'admin' ? 'Assigns tasks, manages team & WhatsApp' : 'Sees and completes own tasks'}
                </span>
              </label>
            ))}
          </div>
          {isSelf && <span className="text-[12px] text-zinc-500">You can't change your own role.</span>}
        </fieldset>

        <label className={labelCls}>
          {user ? 'Reset password' : 'Password'}
          {user && <span className="font-normal text-zinc-400">(leave empty to keep the current one)</span>}
          <input
            type="password"
            autoComplete="new-password"
            minLength={user ? undefined : 8}
            required={!user}
            maxLength={128}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={user ? '••••••••' : 'At least 8 characters'}
            className={inputCls}
          />
          {user && password && (
            <span className="font-normal text-[12px] text-amber-700">They'll be signed out and need the new password.</span>
          )}
        </label>

        {error && (
          <p className="m-0 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] font-medium text-red-700">{error}</p>
        )}

        <div className="mt-1 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="rounded-lg border border-zinc-300 bg-white px-4 py-2 text-[13.5px] font-semibold text-zinc-800 hover:bg-zinc-50 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-emerald-600 px-4 py-2 text-[13.5px] font-semibold text-white hover:bg-emerald-700 active:scale-[0.98] disabled:opacity-55"
          >
            {busy ? 'Saving…' : user ? 'Save Changes' : 'Add Member'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
