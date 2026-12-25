import { useMemo, useState } from 'react';
import { ClipboardList, Plus, Search } from 'lucide-react';
import { TaskCard } from '../components/TaskCard';
import { cn, taskState, type TaskState } from '../lib/utils';
import type { AppUser, Task } from '../types';

type Filter = 'open' | TaskState | 'all';

interface TasksViewProps {
  tasks: Task[];
  users: AppUser[];
  scope: 'mine' | 'all';
  currentUserId: string;
  isAdmin: boolean;
  loading: boolean;
  onCreate: () => void;
  onComplete: (task: Task) => void;
  onReopen: (task: Task) => void;
  onEdit: (task: Task) => void;
  onDelete: (task: Task) => void;
}

const FILTERS: Array<{ id: Filter; label: string }> = [
  { id: 'open', label: 'Open' },
  { id: 'overdue', label: 'Overdue' },
  { id: 'done', label: 'Done' },
  { id: 'all', label: 'All' },
];

export function TasksView({
  tasks,
  users,
  scope,
  currentUserId,
  isAdmin,
  loading,
  onCreate,
  onComplete,
  onReopen,
  onEdit,
  onDelete,
}: TasksViewProps) {
  const [filter, setFilter] = useState<Filter>('open');
  const [query, setQuery] = useState('');
  const [assignee, setAssignee] = useState('');

  const counts = useMemo(() => {
    const c = { open: 0, overdue: 0, done: 0, all: tasks.length, pending: 0 };
    for (const t of tasks) {
      const s = taskState(t);
      c[s] += 1;
      if (s !== 'done') c.open += 1;
    }
    return c;
  }, [tasks]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tasks.filter((t) => {
      const s = taskState(t);
      if (filter === 'open' && s === 'done') return false;
      if (filter === 'overdue' && s !== 'overdue') return false;
      if (filter === 'done' && s !== 'done') return false;
      if (assignee && t.assignedTo?.id !== assignee) return false;
      if (q && !`${t.title} ${t.description}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [tasks, filter, query, assignee]);

  return (
    <div className="flex w-full min-w-0 flex-col gap-4">
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex gap-1 overflow-x-auto rounded-xl border border-zinc-200 bg-white p-1">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={cn(
                'shrink-0 rounded-lg px-3 py-1.5 text-[13px] font-medium',
                filter === f.id ? 'bg-zinc-900 text-white' : 'text-zinc-600 hover:bg-zinc-100'
              )}
            >
              {f.label}
              <span className={cn('ml-1.5 tabular-nums', filter === f.id ? 'text-zinc-300' : 'text-zinc-400')}>
                {counts[f.id]}
              </span>
            </button>
          ))}
        </div>

        <div className="flex gap-2">
          <label className="relative min-w-0 flex-1 sm:w-56 sm:flex-none">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-zinc-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search tasks"
              aria-label="Search tasks"
              className="w-full rounded-lg border border-zinc-300 bg-white py-2 pr-3 pl-9 text-[13.5px]"
            />
          </label>
          {scope === 'all' && (
            <select
              value={assignee}
              onChange={(e) => setAssignee(e.target.value)}
              aria-label="Filter by assignee"
              className="min-w-0 rounded-lg border border-zinc-300 bg-white px-2.5 py-2 text-[13.5px]"
            >
              <option value="">Everyone</option>
              {users
                .filter((u) => u.role !== 'superadmin')
                .map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
            </select>
          )}
        </div>
      </div>

      {loading && tasks.length === 0 ? (
        <div className="rounded-2xl border border-zinc-200 bg-white px-6 py-10 text-center text-[13.5px] text-zinc-500">
          Loading tasks…
        </div>
      ) : visible.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-300 bg-white px-6 py-10 text-center">
          <div className="grid size-10 place-items-center rounded-xl border border-zinc-200 bg-zinc-50 text-zinc-500">
            <ClipboardList className="size-5" />
          </div>
          <h3 className="mt-3 text-[14.5px] font-semibold text-zinc-900">
            {tasks.length === 0 ? (scope === 'mine' ? 'No tasks assigned to you yet' : 'No tasks yet') : 'Nothing matches'}
          </h3>
          <p className="mt-1 max-w-xs text-[13px] text-zinc-500">
            {tasks.length === 0
              ? isAdmin
                ? 'Create a task and assign it to someone. They get a WhatsApp message instantly.'
                : 'When an admin assigns you a task, it shows up here and on WhatsApp.'
              : 'Try another filter or clear the search.'}
          </p>
          {isAdmin && tasks.length === 0 && (
            <button
              type="button"
              onClick={onCreate}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-[13px] font-semibold text-white hover:bg-emerald-700"
            >
              <Plus className="size-4" />
              New Task
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {visible.map((task) => (
            <TaskCard
              key={task.id}
              task={task}
              currentUserId={currentUserId}
              isAdmin={isAdmin}
              showAssignee={scope === 'all'}
              onComplete={onComplete}
              onReopen={onReopen}
              onEdit={onEdit}
              onDelete={onDelete}
            />
          ))}
        </div>
      )}
    </div>
  );
}
