import { Lock, Pencil, Plus, Trash2, Users } from 'lucide-react';
import { ROLE_META, cn, formatPhone, formatRelativeTime } from '../lib/utils';
import type { AppUser } from '../types';

interface TeamViewProps {
  users: AppUser[];
  currentUserId: string;
  loading: boolean;
  onCreate: () => void;
  onEdit: (user: AppUser) => void;
  onDelete: (user: AppUser) => void;
}

export function TeamView({ users, currentUserId, loading, onCreate, onEdit, onDelete }: TeamViewProps) {
  return (
    <div className="flex w-full min-w-0 flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <p className="m-0 text-[13px] text-zinc-500">
          {users.length} {users.length === 1 ? 'person' : 'people'}. Admins can add, edit and remove anyone except the super admin.
        </p>
        <button
          type="button"
          onClick={onCreate}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-[13px] font-semibold text-white hover:bg-emerald-700 active:scale-[0.98]"
        >
          <Plus className="size-4" />
          Add Member
        </button>
      </div>

      {loading && users.length === 0 ? (
        <div className="rounded-2xl border border-zinc-200 bg-white px-6 py-10 text-center text-[13.5px] text-zinc-500">Loading…</div>
      ) : users.length === 0 ? (
        <div className="flex flex-col items-center rounded-2xl border border-dashed border-zinc-300 bg-white px-6 py-10 text-center">
          <Users className="size-6 text-zinc-400" />
          <p className="mt-2 text-[13.5px] text-zinc-500">No team members yet.</p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-zinc-200/80 bg-white shadow-xs">
          <ul className="m-0 list-none divide-y divide-zinc-100 p-0">
            {users.map((u) => {
              const role = ROLE_META[u.role];
              const isSuper = u.role === 'superadmin';
              const isSelf = u.id === currentUserId;
              return (
                <li key={u.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[14px] font-semibold text-zinc-900">{u.name}</span>
                      {isSelf && <span className="text-[11.5px] text-zinc-400">(you)</span>}
                      <span className={cn('rounded-full border px-2 py-0.5 text-[11px] font-semibold', role.cls)}>{role.label}</span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[12.5px] text-zinc-500">
                      <span className="break-all">{u.email}</span>
                      <span className={cn('tabular-nums', !u.phone && 'text-amber-700')}>{formatPhone(u.phone)}</span>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 text-[12px] text-zinc-500">
                    {!isSuper && (
                      <span className="tabular-nums">
                        <strong className="text-zinc-900">{u.pendingTasks || 0}</strong> open
                      </span>
                    )}
                    <span className="hidden md:inline">Last login {formatRelativeTime(u.lastLoginAt)}</span>
                    {isSuper ? (
                      <span className="inline-flex items-center gap-1 text-[12px] text-zinc-400" title="Set in .env">
                        <Lock className="size-3.5" />
                        From .env
                      </span>
                    ) : (
                      <div className="ml-auto flex gap-2 sm:ml-0">
                        <button
                          type="button"
                          onClick={() => onEdit(u)}
                          aria-label={`Edit ${u.name}`}
                          className="grid size-8 place-items-center rounded-lg border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50"
                        >
                          <Pencil className="size-3.5" />
                        </button>
                        {!isSelf && (
                          <button
                            type="button"
                            onClick={() => onDelete(u)}
                            aria-label={`Remove ${u.name}`}
                            className="grid size-8 place-items-center rounded-lg border border-red-200 bg-white text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="size-3.5" />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
