import { useEffect, useState, type FormEvent } from 'react';
import { Modal } from './Modal';
import { ROLE_META, toLocalInputValue } from '../lib/utils';
import type { AppUser, Priority, Task, TaskPayload } from '../types';

interface TaskEditorModalProps {
  open: boolean;
  task: Task | null; // null = create
  users: AppUser[];
  onClose: () => void;
  onSubmit: (payload: TaskPayload, editingId: string | null) => Promise<void>;
}

function defaultDeadline(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  d.setHours(18, 0, 0, 0);
  return toLocalInputValue(d);
}

const inputCls =
  'w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-[14px] text-zinc-900 focus:border-emerald-600';
const labelCls = 'flex flex-col gap-1 text-[12.5px] font-semibold text-zinc-700';

export function TaskEditorModal({ open, task, users, onClose, onSubmit }: TaskEditorModalProps) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<Priority>('medium');
  const [deadline, setDeadline] = useState(defaultDeadline());
  const [assignedTo, setAssignedTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Only admins and users can receive tasks (not the super admin).
  const assignable = users.filter((u) => u.role === 'admin' || u.role === 'user');

  useEffect(() => {
    if (!open) return;
    setError('');
    setBusy(false);
    if (task) {
      setTitle(task.title);
      setDescription(task.description || '');
      setPriority(task.priority);
      setDeadline(toLocalInputValue(task.deadline));
      setAssignedTo(task.assignedTo?.id || '');
    } else {
      setTitle('');
      setDescription('');
      setPriority('medium');
      setDeadline(defaultDeadline());
      setAssignedTo('');
    }
  }, [open, task]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!assignedTo) {
      setError('Choose who this task is for.');
      return;
    }
    const when = new Date(deadline);
    if (Number.isNaN(when.getTime())) {
      setError('Pick a valid deadline.');
      return;
    }
    setBusy(true);
    try {
      await onSubmit(
        { title: title.trim(), description: description.trim(), priority, deadline: when.toISOString(), assignedTo },
        task?.id || null
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save task.');
    } finally {
      setBusy(false);
    }
  };

  const selected = assignable.find((u) => u.id === assignedTo);

  return (
    <Modal
      open={open}
      onClose={busy ? undefined : onClose}
      title={task ? 'Edit Task' : 'Assign a Task'}
      description={task ? 'Changing the assignee sends them a WhatsApp message.' : 'The assignee gets a WhatsApp message right away.'}
      dismissable={!busy}
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
        <label className={labelCls}>
          Title
          <input
            required
            minLength={2}
            maxLength={120}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="e.g. Write literature review draft"
            className={inputCls}
          />
        </label>

        <label className={labelCls}>
          Description <span className="font-normal text-zinc-400">(optional)</span>
          <textarea
            rows={3}
            maxLength={2000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Details, links, acceptance criteria…"
            className={inputCls}
          />
        </label>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className={labelCls}>
            Assign to
            <select
              required
              value={assignedTo}
              onChange={(e) => setAssignedTo(e.target.value)}
              className={inputCls}
            >
              <option value="">Choose a person…</option>
              {assignable.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({ROLE_META[u.role].label})
                </option>
              ))}
            </select>
          </label>

          <label className={labelCls}>
            Priority
            <select value={priority} onChange={(e) => setPriority(e.target.value as Priority)} className={inputCls}>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>
          </label>
        </div>

        <label className={labelCls}>
          Deadline
          <input
            type="datetime-local"
            required
            value={deadline}
            onChange={(e) => setDeadline(e.target.value)}
            className={inputCls}
          />
          <span className="font-normal text-[12px] text-zinc-500">
            After this time, a WhatsApp reminder goes out every 24h until it's marked done.
          </span>
        </label>

        {selected && !selected.phone && (
          <p className="m-0 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12.5px] text-amber-900">
            {selected.name} has no WhatsApp number saved, so they won't get messages. Add one in Team.
          </p>
        )}

        {error && (
          <p className="m-0 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] font-medium text-red-700">
            {error}
          </p>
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
            {busy ? 'Saving…' : task ? 'Save Changes' : 'Assign Task'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
