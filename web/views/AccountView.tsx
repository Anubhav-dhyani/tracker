import { useState, type FormEvent } from 'react';
import { ROLE_META, cn, formatPhone } from '../lib/utils';
import type { AppUser } from '../types';

interface AccountViewProps {
  user: AppUser;
  onChangePassword: (currentPassword: string, newPassword: string) => Promise<void>;
}

const inputCls =
  'w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-[14px] text-zinc-900 focus:border-emerald-600';

export function AccountView({ user, onChangePassword }: AccountViewProps) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const role = ROLE_META[user.role];

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setDone(false);
    if (next.length < 8) return setError('New password must be at least 8 characters.');
    if (next !== confirm) return setError('The two new passwords do not match.');
    setBusy(true);
    try {
      await onChangePassword(current, next);
      setCurrent('');
      setNext('');
      setConfirm('');
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to change password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex w-full min-w-0 max-w-xl flex-col gap-4">
      <section className="rounded-2xl border border-zinc-200/80 bg-white p-4 shadow-xs sm:p-5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="m-0 text-[16px] font-semibold text-zinc-900">{user.name}</h2>
          <span className={cn('rounded-full border px-2 py-0.5 text-[11px] font-semibold', role.cls)}>{role.label}</span>
        </div>
        <dl className="mt-3 mb-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px]">
          <dt className="text-zinc-500">Email</dt>
          <dd className="m-0 break-all text-zinc-900">{user.email}</dd>
          <dt className="text-zinc-500">WhatsApp</dt>
          <dd className="m-0 text-zinc-900 tabular-nums">{formatPhone(user.phone)}</dd>
        </dl>
        <p className="mt-3 mb-0 text-[12.5px] text-zinc-500">
          {user.role === 'superadmin'
            ? 'Your details come from the server .env file (SUPERADMIN_*).'
            : 'To change your name, email or WhatsApp number, ask an admin.'}
        </p>
      </section>

      {user.role !== 'superadmin' && (
        <section className="rounded-2xl border border-zinc-200/80 bg-white p-4 shadow-xs sm:p-5">
          <h2 className="m-0 text-[15px] font-semibold text-zinc-900">Change password</h2>
          <form onSubmit={handleSubmit} className="mt-3 flex flex-col gap-3">
            <input
              type="password"
              required
              autoComplete="current-password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              placeholder="Current password"
              aria-label="Current password"
              className={inputCls}
            />
            <input
              type="password"
              required
              autoComplete="new-password"
              value={next}
              onChange={(e) => setNext(e.target.value)}
              placeholder="New password (8+ characters)"
              aria-label="New password"
              className={inputCls}
            />
            <input
              type="password"
              required
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              placeholder="Repeat new password"
              aria-label="Repeat new password"
              className={inputCls}
            />
            {error && (
              <p className="m-0 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] font-medium text-red-700">{error}</p>
            )}
            {done && (
              <p className="m-0 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[13px] font-medium text-emerald-800">
                Password changed. Other devices have been signed out.
              </p>
            )}
            <div>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-zinc-900 px-4 py-2 text-[13px] font-semibold text-white hover:bg-zinc-800 disabled:opacity-55"
              >
                {busy ? 'Saving…' : 'Update Password'}
              </button>
            </div>
          </form>
        </section>
      )}
    </div>
  );
}
