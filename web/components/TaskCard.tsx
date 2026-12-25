import { useState } from 'react';
import { BellRing, CheckCircle2, ChevronDown, Pencil, RotateCcw, Trash2 } from 'lucide-react';
import { PRIORITY_META, STATE_META, cn, deadlineHint, formatDateTime, taskState } from '../lib/utils';
import type { Task } from '../types';

interface TaskCardProps {
  task: Task;
  currentUserId: string;
  isAdmin: boolean;
  showAssignee: boolean;
  onComplete: (task: Task) => void;
  onReopen: (task: Task) => void;
  onEdit: (task: Task) => void;
  onDelete: (task: Task) => void;
}

export function TaskCard({
  task,
  currentUserId,
  isAdmin,
  showAssignee,
  onComplete,
  onReopen,
  onEdit,
  onDelete,
}: TaskCardProps) {
  const [expanded, setExpanded] = useState(false);
  const state = taskState(task);
  const st = STATE_META[state];
  const pr = PRIORITY_META[task.priority];
  const isMine = task.assignedTo?.id === currentUserId;
  const canComplete = isMine && task.status === 'pending';

  return (
    <article
      className={cn(
        'flex w-full min-w-0 flex-col gap-2.5 rounded-2xl border bg-white p-4 shadow-xs',
        state === 'overdue' ? 'border-red-200' : 'border-zinc-200/80'
      )}
    >
      <div className="flex min-w-0 items-start justify-between gap-3">
        <div className="min-w-0">
          <h3
            className={cn(
              'm-0 break-words text-[15px] font-semibold text-zinc-900',
              task.status === 'done' && 'text-zinc-500 line-through decoration-zinc-300'
            )}
          >
            {task.title}
          </h3>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <span className={cn('rounded-full border px-2 py-0.5 text-[11px] font-semibold', st.cls)}>{st.label}</span>
            <span className={cn('rounded-full border px-2 py-0.5 text-[11px] font-semibold', pr.cls)}>{pr.label}</span>
            <span
              className={cn(
                'text-[12px] font-medium tabular-nums',
                state === 'overdue' ? 'text-red-700' : 'text-zinc-500'
              )}
            >
              {deadlineHint(task)}
            </span>
            {task.reminderCount > 0 && task.status === 'pending' && (
              <span className="inline-flex items-center gap-1 text-[11.5px] text-zinc-500">
                <BellRing className="size-3" />
                {task.reminderCount} reminder{task.reminderCount === 1 ? '' : 's'}
              </span>
            )}
          </div>
        </div>

        {canComplete && (
          <button
            type="button"
            onClick={() => onComplete(task)}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-[12.5px] font-semibold text-white hover:bg-emerald-700 active:scale-[0.98]"
          >
            <CheckCircle2 className="size-4" />
            Mark Done
          </button>
        )}
      </div>

      <dl className="m-0 grid grid-cols-1 gap-x-4 gap-y-1 text-[12.5px] text-zinc-600 sm:grid-cols-2">
        <div className="flex gap-1.5">
          <dt className="text-zinc-400">Deadline</dt>
          <dd className="m-0 font-medium text-zinc-800">{formatDateTime(task.deadline)}</dd>
        </div>
        {showAssignee ? (
          <div className="flex gap-1.5">
            <dt className="text-zinc-400">Assigned to</dt>
            <dd className="m-0 font-medium text-zinc-800">
              {task.assignedTo ? (isMine ? 'You' : task.assignedTo.name) : 'Deleted user'}
            </dd>
          </div>
        ) : (
          <div className="flex gap-1.5">
            <dt className="text-zinc-400">From</dt>
            <dd className="m-0 font-medium text-zinc-800">{task.assignedBy?.name || 'Deleted user'}</dd>
          </div>
        )}
        {task.status === 'done' && (
          <div className="flex gap-1.5 sm:col-span-2">
            <dt className="text-zinc-400">Completed</dt>
            <dd className="m-0 font-medium text-zinc-800">
              {formatDateTime(task.completedAt)}
              {task.completedBy && !isMine ? ` by ${task.completedBy.name}` : ''}
            </dd>
          </div>
        )}
      </dl>

      {task.description && (
        <div>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 text-[12.5px] font-medium text-zinc-500 hover:text-zinc-800"
          >
            <ChevronDown className={cn('size-3.5 transition-transform', expanded && 'rotate-180')} />
            {expanded ? 'Hide details' : 'Details'}
          </button>
          {expanded && (
            <p className="mt-1.5 mb-0 whitespace-pre-wrap break-words rounded-lg bg-zinc-50 px-3 py-2 text-[13px] text-zinc-700">
              {task.description}
            </p>
          )}
        </div>
      )}

      {isAdmin && (
        <div className="flex flex-wrap items-center gap-2 border-t border-zinc-100 pt-2.5">
          {task.status === 'done' ? (
            <button
              type="button"
              onClick={() => onReopen(task)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-[12.5px] font-medium text-zinc-700 hover:bg-zinc-50"
            >
              <RotateCcw className="size-3.5" />
              Reopen
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onEdit(task)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-[12.5px] font-medium text-zinc-700 hover:bg-zinc-50"
            >
              <Pencil className="size-3.5" />
              Edit
            </button>
          )}
          <button
            type="button"
            onClick={() => onDelete(task)}
            aria-label={`Delete ${task.title}`}
            className="ml-auto grid size-8 place-items-center rounded-lg border border-red-200 bg-white text-red-600 hover:bg-red-50"
          >
            <Trash2 className="size-3.5" />
          </button>
        </div>
      )}
    </article>
  );
}
