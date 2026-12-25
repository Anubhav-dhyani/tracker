import { useMemo } from 'react';
import { AlertTriangle, ArrowRight, Smartphone } from 'lucide-react';
import { EVENT_META, PRIORITY_META, cn, deadlineHint, formatRelativeTime, taskState } from '../lib/utils';
import type { ActivityLog, Task, ViewId, WhatsAppStatus } from '../types';

interface DashboardViewProps {
  userName: string;
  isAdmin: boolean;
  myTasks: Task[];
  allTasks: Task[];
  logs: ActivityLog[];
  whatsapp: WhatsAppStatus | null;
  onNavigate: (view: ViewId) => void;
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

function summarize(tasks: Task[]) {
  const now = Date.now();
  let pending = 0;
  let overdue = 0;
  let doneThisWeek = 0;
  for (const t of tasks) {
    const s = taskState(t, now);
    if (s === 'pending') pending += 1;
    if (s === 'overdue') overdue += 1;
    if (s === 'done' && t.completedAt && now - Date.parse(t.completedAt) < WEEK_MS) doneThisWeek += 1;
  }
  return { pending, overdue, doneThisWeek };
}

function StatTile({ label, value, tone }: { label: string; value: number; tone: 'neutral' | 'bad' | 'good' }) {
  return (
    <div className="rounded-2xl border border-zinc-200/80 bg-white p-4 shadow-xs">
      <div className="text-[12.5px] font-medium text-zinc-500">{label}</div>
      <div
        className={cn(
          'mt-1 text-[26px] font-bold tabular-nums leading-none',
          tone === 'bad' && value > 0 ? 'text-red-600' : tone === 'good' ? 'text-emerald-700' : 'text-zinc-900'
        )}
      >
        {value}
      </div>
    </div>
  );
}

export function DashboardView({ userName, isAdmin, myTasks, allTasks, logs, whatsapp, onNavigate }: DashboardViewProps) {
  const mine = useMemo(() => summarize(myTasks), [myTasks]);
  const team = useMemo(() => summarize(allTasks), [allTasks]);

  // My open tasks, overdue first then nearest deadline (already sorted by the server).
  const upNext = useMemo(() => myTasks.filter((t) => t.status === 'pending').slice(0, 5), [myTasks]);

  return (
    <div className="flex w-full min-w-0 flex-col gap-5">
      <p className="m-0 text-[14px] text-zinc-600">
        Hi <strong className="text-zinc-900">{userName}</strong>
        {mine.overdue > 0
          ? `, you have ${mine.overdue} overdue task${mine.overdue === 1 ? '' : 's'}.`
          : mine.pending > 0
            ? `, you have ${mine.pending} task${mine.pending === 1 ? '' : 's'} in progress.`
            : ", you're all caught up."}
      </p>

      {isAdmin && whatsapp && !whatsapp.ready && (
        <button
          type="button"
          onClick={() => onNavigate('whatsapp')}
          className="flex w-full items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-left"
        >
          <Smartphone className="size-5 shrink-0 text-amber-700" />
          <div className="min-w-0 flex-1">
            <div className="text-[13.5px] font-semibold text-amber-900">WhatsApp is not connected</div>
            <div className="text-[12.5px] text-amber-800">
              Tasks still work, but nobody gets messages or reminders until a number is linked.
            </div>
          </div>
          <ArrowRight className="size-4 shrink-0 text-amber-700" />
        </button>
      )}

      <section className="flex flex-col gap-2.5">
        <h2 className="m-0 text-[13px] font-semibold tracking-wide text-zinc-500 uppercase">My tasks</h2>
        <div className="grid grid-cols-3 gap-3">
          <StatTile label="In progress" value={mine.pending} tone="neutral" />
          <StatTile label="Overdue" value={mine.overdue} tone="bad" />
          <StatTile label="Done this week" value={mine.doneThisWeek} tone="good" />
        </div>
      </section>

      {isAdmin && (
        <section className="flex flex-col gap-2.5">
          <h2 className="m-0 text-[13px] font-semibold tracking-wide text-zinc-500 uppercase">Whole team</h2>
          <div className="grid grid-cols-3 gap-3">
            <StatTile label="In progress" value={team.pending} tone="neutral" />
            <StatTile label="Overdue" value={team.overdue} tone="bad" />
            <StatTile label="Done this week" value={team.doneThisWeek} tone="good" />
          </div>
        </section>
      )}

      <div className={cn('grid grid-cols-1 gap-4', isAdmin && 'lg:grid-cols-2')}>
        <section className="rounded-2xl border border-zinc-200/80 bg-white shadow-xs">
          <div className="flex items-center justify-between border-b border-zinc-100 px-4 py-3">
            <h2 className="m-0 text-[14.5px] font-semibold text-zinc-900">Up next for you</h2>
            <button
              type="button"
              onClick={() => onNavigate('my')}
              className="text-[12.5px] font-semibold text-emerald-700 hover:text-emerald-800"
            >
              View all
            </button>
          </div>
          {upNext.length === 0 ? (
            <p className="m-0 px-4 py-6 text-center text-[13px] text-zinc-500">No open tasks. Nice work.</p>
          ) : (
            <ul className="m-0 list-none divide-y divide-zinc-100 p-0">
              {upNext.map((t) => {
                const overdue = taskState(t) === 'overdue';
                return (
                  <li key={t.id} className="flex items-center gap-3 px-4 py-2.5">
                    {overdue ? (
                      <AlertTriangle className="size-4 shrink-0 text-red-600" />
                    ) : (
                      <span className={cn('size-2 shrink-0 rounded-full', t.priority === 'high' ? 'bg-red-500' : t.priority === 'medium' ? 'bg-amber-500' : 'bg-zinc-300')} />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13.5px] font-medium text-zinc-900">{t.title}</div>
                      <div className="text-[12px] text-zinc-500">
                        {PRIORITY_META[t.priority].label} · from {t.assignedBy?.name || 'Deleted user'}
                      </div>
                    </div>
                    <span className={cn('shrink-0 text-[12px] font-medium tabular-nums', overdue ? 'text-red-700' : 'text-zinc-500')}>
                      {deadlineHint(t)}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {isAdmin && (
          <section className="rounded-2xl border border-zinc-200/80 bg-white shadow-xs">
            <div className="border-b border-zinc-100 px-4 py-3">
              <h2 className="m-0 text-[14.5px] font-semibold text-zinc-900">Recent activity</h2>
            </div>
            {logs.length === 0 ? (
              <p className="m-0 px-4 py-6 text-center text-[13px] text-zinc-500">No activity yet.</p>
            ) : (
              <ul className="m-0 max-h-[360px] list-none divide-y divide-zinc-100 overflow-y-auto p-0">
                {logs.slice(0, 25).map((log) => {
                  const meta = EVENT_META[log.event] || { label: log.event, tone: 'neutral' as const };
                  return (
                    <li key={log.id} className="flex items-start gap-3 px-4 py-2.5">
                      <span
                        className={cn(
                          'mt-0.5 shrink-0 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold',
                          meta.tone === 'ok' && 'border-emerald-200 bg-emerald-50 text-emerald-700',
                          meta.tone === 'warn' && 'border-amber-200 bg-amber-50 text-amber-800',
                          meta.tone === 'err' && 'border-red-200 bg-red-50 text-red-700',
                          meta.tone === 'neutral' && 'border-zinc-200 bg-zinc-50 text-zinc-600'
                        )}
                      >
                        {meta.label}
                      </span>
                      <div className="min-w-0 flex-1 text-[12.5px] text-zinc-700">
                        <div className="break-words">{log.detail}</div>
                      </div>
                      <span className="shrink-0 text-[11.5px] text-zinc-400 tabular-nums">{formatRelativeTime(log.ts)}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
