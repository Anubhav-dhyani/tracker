import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  CheckSquare,
  ClipboardList,
  LayoutGrid,
  ListChecks,
  LogOut,
  Plus,
  RefreshCw,
  Smartphone,
  UserCircle,
  Users,
} from 'lucide-react';
import { ConfirmDialog } from './components/ConfirmDialog';
import { TaskEditorModal } from './components/TaskEditorModal';
import { Toast } from './components/Toast';
import { UserEditorModal } from './components/UserEditorModal';
import { ApiError, apiRequest } from './lib/api';
import { cn, isAdminRole } from './lib/utils';
import { AccountView } from './views/AccountView';
import { DashboardView } from './views/DashboardView';
import { SenderAuthView } from './views/SenderAuthView';
import { TasksView } from './views/TasksView';
import { TeamView } from './views/TeamView';
import type {
  ActivityLog,
  AppUser,
  SenderInfo,
  SenderPoolSnapshot,
  SenderSettings,
  Task,
  TaskPayload,
  UserPayload,
  ViewId,
  WhatsAppStatus,
} from './types';

interface NavItem {
  id: ViewId;
  label: string;
  subtitle: string;
  icon: typeof LayoutGrid;
  adminOnly: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Home', subtitle: 'Your tasks at a glance', icon: LayoutGrid, adminOnly: false },
  { id: 'my', label: 'My Tasks', subtitle: 'Tasks assigned to you', icon: CheckSquare, adminOnly: false },
  { id: 'all', label: 'All Tasks', subtitle: 'Every task across the team', icon: ListChecks, adminOnly: true },
  { id: 'team', label: 'Team', subtitle: 'Admins and users who can sign in', icon: Users, adminOnly: true },
  { id: 'whatsapp', label: 'WhatsApp', subtitle: 'The number that sends notifications', icon: Smartphone, adminOnly: true },
  { id: 'account', label: 'Account', subtitle: 'Your profile and password', icon: UserCircle, adminOnly: false },
];

const DEFAULT_SETTINGS: SenderSettings = { minDelayMs: 2500, maxDelayMs: 7500, maxPerHour: 30, dailyCap: 150 };

const EMPTY_POOL: SenderPoolSnapshot = {
  provider: 'baileys',
  ready: false,
  activeCount: 0,
  cooldownCount: 0,
  bannedCount: 0,
  totalCount: 0,
  rotationMode: 'lru-round-robin',
  senders: [],
};

interface ConfirmState {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  tone: 'danger' | 'warn';
  action: (() => Promise<void>) | null;
}

const CLOSED_CONFIRM: ConfirmState = {
  open: false,
  title: '',
  description: '',
  confirmLabel: 'Confirm',
  tone: 'danger',
  action: null,
};

export default function App() {
  const [checking, setChecking] = useState(true);
  const [me, setMe] = useState<AppUser | null>(null);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState('');

  const [view, setView] = useState<ViewId>('dashboard');
  const [loading, setLoading] = useState(true);
  const [myTasks, setMyTasks] = useState<Task[]>([]);
  const [allTasks, setAllTasks] = useState<Task[]>([]);
  const [users, setUsers] = useState<AppUser[]>([]);
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [pool, setPool] = useState<SenderPoolSnapshot>(EMPTY_POOL);
  const [whatsapp, setWhatsapp] = useState<WhatsAppStatus | null>(null);
  const [settings, setSettings] = useState<SenderSettings>(DEFAULT_SETTINGS);

  const [taskEditorOpen, setTaskEditorOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [userEditorOpen, setUserEditorOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<AppUser | null>(null);
  const [confirmState, setConfirmState] = useState<ConfirmState>(CLOSED_CONFIRM);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const isAdmin = isAdminRole(me?.role);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  const handleAuthLost = useCallback(() => {
    setMe(null);
    setMyTasks([]);
    setAllTasks([]);
    setUsers([]);
    setLogs([]);
  }, []);

  const loadData = useCallback(
    async (user: AppUser, silent = false) => {
      if (!silent) setLoading(true);
      try {
        const admin = isAdminRole(user.role);
        const [mine, all, team, wa, activity] = await Promise.all([
          apiRequest<{ tasks: Task[] }>('/api/tasks?scope=mine'),
          admin ? apiRequest<{ tasks: Task[] }>('/api/tasks?scope=all') : Promise.resolve(null),
          admin ? apiRequest<{ users: AppUser[] }>('/api/users') : Promise.resolve(null),
          admin
            ? apiRequest<{ pool: SenderPoolSnapshot; whatsapp: WhatsAppStatus; settings: SenderSettings }>('/api/whatsapp')
            : Promise.resolve(null),
          admin ? apiRequest<{ logs: ActivityLog[] }>('/api/activity') : Promise.resolve(null),
        ]);
        setMyTasks(mine.tasks);
        if (all) setAllTasks(all.tasks);
        if (team) setUsers(team.users);
        if (wa) {
          setPool(wa.pool);
          setWhatsapp(wa.whatsapp);
          setSettings(wa.settings);
        }
        if (activity) setLogs(activity.logs);
      } catch (err) {
        if (err instanceof ApiError && err.authRequired) {
          handleAuthLost();
        } else if (!silent) {
          showToast(err instanceof Error ? err.message : 'Failed to load data');
        }
      } finally {
        setLoading(false);
      }
    },
    [handleAuthLost, showToast]
  );

  const refresh = useCallback(() => (me ? loadData(me, true) : Promise.resolve()), [me, loadData]);

  // Restore session on page load.
  useEffect(() => {
    (async () => {
      try {
        const res = await apiRequest<{ user: AppUser }>('/api/auth/me');
        setMe(res.user);
        await loadData(res.user);
      } catch {
        setMe(null);
      } finally {
        setChecking(false);
      }
    })();
  }, [loadData]);

  // Quiet background refresh every 60s so overdue badges and new tasks show up.
  useEffect(() => {
    if (!me) return;
    const timer = window.setInterval(() => loadData(me, true), 60_000);
    return () => window.clearInterval(timer);
  }, [me, loadData]);

  // Poll faster while a WhatsApp number is being paired.
  useEffect(() => {
    if (!me || !isAdmin) return;
    const pairing = pool.senders.some((s) => s.status === 'awaiting_code' || s.status === 'connecting');
    if (!pairing) return;
    const timer = window.setInterval(async () => {
      try {
        const res = await apiRequest<{ pool: SenderPoolSnapshot; whatsapp: WhatsAppStatus }>('/api/whatsapp');
        if (res.pool.activeCount > pool.activeCount) showToast('WhatsApp connected');
        setPool(res.pool);
        setWhatsapp(res.whatsapp);
      } catch {
        // ignore transient poll errors
      }
    }, 2500);
    return () => window.clearInterval(timer);
  }, [me, isAdmin, pool.senders, pool.activeCount, showToast]);

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setLoginError('');
    setLoginBusy(true);
    try {
      const res = await apiRequest<{ user: AppUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setPassword('');
      setMe(res.user);
      setView('dashboard');
      await loadData(res.user);
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Login failed.');
    } finally {
      setLoginBusy(false);
    }
  };

  const handleLogout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    handleAuthLost();
    showToast('Signed out');
  };

  const navigate = useCallback((next: ViewId) => {
    setView(next);
    scrollRef.current?.scrollTo({ top: 0 });
  }, []);

  // Wraps an action: shows its error as a toast and signs out if the session expired.
  const run = useCallback(
    async (fn: () => Promise<void>) => {
      try {
        await fn();
      } catch (err) {
        if (err instanceof ApiError && err.authRequired) handleAuthLost();
        showToast(err instanceof Error ? err.message : 'Something went wrong');
      }
    },
    [handleAuthLost, showToast]
  );

  // ---------- Task actions ----------
  const openCreateTask = () => {
    setEditingTask(null);
    setTaskEditorOpen(true);
  };

  const handleSaveTask = async (payload: TaskPayload, editingId: string | null) => {
    if (editingId) {
      await apiRequest(`/api/tasks/${editingId}`, { method: 'PATCH', body: JSON.stringify(payload) });
      showToast('Task updated');
    } else {
      await apiRequest('/api/tasks', { method: 'POST', body: JSON.stringify(payload) });
      showToast('Task assigned. WhatsApp message on its way.');
    }
    setTaskEditorOpen(false);
    await refresh();
  };

  const handleComplete = (task: Task) =>
    setConfirmState({
      open: true,
      title: 'Mark this task as done?',
      description: `"${task.title}" will be marked complete. The person who assigned it and the admins get a WhatsApp message. Only an admin can reopen it.`,
      confirmLabel: 'Mark Done',
      tone: 'warn',
      action: async () => {
        await apiRequest(`/api/tasks/${task.id}/complete`, { method: 'POST' });
        showToast('Done! Admins have been notified.');
        await refresh();
      },
    });

  const handleReopen = (task: Task) =>
    run(async () => {
      await apiRequest(`/api/tasks/${task.id}/reopen`, { method: 'POST' });
      showToast('Task reopened. Assignee notified.');
      await refresh();
    });

  const handleDeleteTask = (task: Task) =>
    setConfirmState({
      open: true,
      title: 'Delete this task?',
      description: `"${task.title}" will be permanently removed. No message is sent.`,
      confirmLabel: 'Delete',
      tone: 'danger',
      action: async () => {
        await apiRequest(`/api/tasks/${task.id}`, { method: 'DELETE' });
        showToast('Task deleted');
        await refresh();
      },
    });

  // ---------- Team actions ----------
  const handleSaveUser = async (payload: UserPayload, editingId: string | null) => {
    if (editingId) {
      await apiRequest(`/api/users/${editingId}`, { method: 'PATCH', body: JSON.stringify(payload) });
      showToast('Saved');
    } else {
      await apiRequest('/api/users', { method: 'POST', body: JSON.stringify(payload) });
      showToast(`${payload.name} added`);
    }
    setUserEditorOpen(false);
    await refresh();
  };

  const handleDeleteUser = (user: AppUser) =>
    setConfirmState({
      open: true,
      title: `Remove ${user.name}?`,
      description: 'They will no longer be able to sign in. Finished tasks stay in the history.',
      confirmLabel: 'Remove',
      tone: 'danger',
      action: async () => {
        await apiRequest(`/api/users/${user.id}`, { method: 'DELETE' });
        showToast(`${user.name} removed`);
        await refresh();
      },
    });

  const handleChangePassword = async (currentPassword: string, newPassword: string) => {
    await apiRequest('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
    showToast('Password changed');
  };

  // ---------- WhatsApp actions ----------
  type PoolResponse = { pool: SenderPoolSnapshot; whatsapp: WhatsAppStatus };

  const applyPool = (res: PoolResponse) => {
    setPool(res.pool);
    setWhatsapp(res.whatsapp);
  };

  const handleAddSender = async (label: string, phone: string) => {
    const res = await apiRequest<PoolResponse>('/api/whatsapp/senders', {
      method: 'POST',
      body: JSON.stringify({ label, phone }),
    });
    applyPool(res);
    showToast('Pairing code ready');
  };

  const handleRepairSender = (senderId: string, phone: string) =>
    run(async () => {
      const res = await apiRequest<PoolResponse>(`/api/whatsapp/senders/${senderId}/pair`, {
        method: 'POST',
        body: JSON.stringify({ phone }),
      });
      applyPool(res);
      showToast('New code ready');
    });

  const handleTogglePause = (sender: SenderInfo) =>
    run(async () => {
      const res = await apiRequest<PoolResponse>(`/api/whatsapp/senders/${sender.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ paused: !sender.paused }),
      });
      applyPool(res);
      showToast(sender.paused ? `${sender.label} resumed` : `${sender.label} paused`);
    });

  const handleRequestDeleteSender = (sender: SenderInfo) =>
    setConfirmState({
      open: true,
      title: `Remove ${sender.label}?`,
      description: 'Logs this number out of WhatsApp and deletes its saved session. Messages stop until another number is linked.',
      confirmLabel: 'Remove',
      tone: 'danger',
      action: async () => {
        const res = await apiRequest<PoolResponse>(`/api/whatsapp/senders/${sender.id}`, { method: 'DELETE' });
        applyPool(res);
        showToast('Number removed');
      },
    });

  const handleSaveSettings = (patch: Partial<SenderSettings>) =>
    run(async () => {
      const res = await apiRequest<{ settings: SenderSettings }>('/api/whatsapp/settings', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setSettings(res.settings);
      showToast('Settings saved');
    });

  const runConfirmedAction = async () => {
    if (!confirmState.action) return;
    setConfirmBusy(true);
    try {
      await confirmState.action();
      setConfirmState(CLOSED_CONFIRM);
    } catch (err) {
      if (err instanceof ApiError && err.authRequired) handleAuthLost();
      showToast(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setConfirmBusy(false);
    }
  };

  // ---------- Render ----------
  if (checking) {
    return (
      <div className="grid h-dvh w-full place-items-center bg-[#f8fafc]">
        <div className="text-[13.5px] font-medium text-zinc-500">Loading…</div>
      </div>
    );
  }

  if (!me) {
    return (
      <div className="grid h-dvh w-full place-items-center bg-[#f8fafc] p-4">
        <div className="w-full max-w-sm rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="grid size-10 place-items-center rounded-xl bg-emerald-600 text-white">
              <ClipboardList className="size-5" />
            </div>
            <div>
              <h1 className="m-0 text-[18px] font-bold text-zinc-900">Task Tracker</h1>
              <p className="m-0 text-[12.5px] text-zinc-500">Sign in to see your tasks</p>
            </div>
          </div>

          <form onSubmit={handleLogin} className="mt-5 flex flex-col gap-3">
            <input
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="Email"
              aria-label="Email"
              className="w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2.5 text-[14px] text-zinc-900 focus:border-emerald-600"
            />
            <input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Password"
              aria-label="Password"
              className="w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2.5 text-[14px] text-zinc-900 focus:border-emerald-600"
            />
            <button
              type="submit"
              disabled={loginBusy}
              className="w-full rounded-lg bg-emerald-600 px-4 py-2.5 text-[14px] font-semibold text-white hover:bg-emerald-700 active:scale-[0.98] disabled:opacity-55"
            >
              {loginBusy ? 'Signing in…' : 'Sign In'}
            </button>
            {loginError && (
              <p className="m-0 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] font-medium text-red-700">
                {loginError}
              </p>
            )}
            <p className="m-0 text-center text-[12px] text-zinc-400">No account? Ask an admin to add you.</p>
          </form>
        </div>
        <Toast message={toast} />
      </div>
    );
  }

  const navItems = NAV_ITEMS.filter((n) => isAdmin || !n.adminOnly);
  const activeNav = navItems.find((n) => n.id === view) || navItems[0];
  const waReady = Boolean(whatsapp?.ready);
  const waLabel = whatsapp?.provider === 'dev' ? 'Dev mode' : waReady ? 'WhatsApp online' : 'WhatsApp offline';

  return (
    <div className="grid h-dvh w-full overflow-hidden bg-[#f8fafc] md:grid-cols-[236px_minmax(0,1fr)]">
      {/* Desktop sidebar */}
      <aside className="hidden h-dvh flex-col border-r border-zinc-200/80 bg-white px-3 py-5 md:flex">
        <div className="flex items-center gap-2.5 px-2">
          <div className="grid size-8 shrink-0 place-items-center rounded-lg bg-emerald-600 text-white">
            <ClipboardList className="size-4" />
          </div>
          <div className="min-w-0">
            <div className="text-[14.5px] font-bold leading-tight text-zinc-900">Task Tracker</div>
            <div className="truncate text-[11px] text-zinc-500">{me.name}</div>
          </div>
        </div>

        <nav className="mt-6 flex flex-col gap-1" aria-label="Primary navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeNav.id === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                className={cn(
                  'flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13.5px] font-medium transition-colors duration-100',
                  active ? 'bg-emerald-50 font-semibold text-emerald-800' : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900'
                )}
              >
                <Icon className="size-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="mt-auto flex flex-col gap-2">
          {isAdmin && (
            <button
              type="button"
              onClick={() => navigate('whatsapp')}
              className="flex w-full items-center gap-2.5 rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2.5 text-left hover:bg-zinc-100"
            >
              <span className={cn('size-2 shrink-0 rounded-full', waReady ? 'bg-emerald-500' : 'bg-amber-500')} />
              <div className="min-w-0">
                <div className="truncate text-[12px] font-semibold text-zinc-900">{waLabel}</div>
                <div className="truncate text-[11px] text-zinc-500">
                  {waReady ? 'Notifications are being sent' : 'Tap to connect a number'}
                </div>
              </div>
            </button>
          )}
          <button
            type="button"
            onClick={handleLogout}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-[12.5px] font-medium text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
          >
            <LogOut className="size-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Main content */}
      <div className="flex h-dvh min-w-0 flex-col overflow-hidden">
        <main ref={scrollRef} className="scroll-pane min-h-0 w-full min-w-0 flex-1 pt-[env(safe-area-inset-top)] md:pt-0">
          <div className="mx-auto w-full min-w-0 max-w-5xl px-4 pt-5 pb-6 md:px-8 md:pt-7 md:pb-10">
            <div className="mb-5 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h1 className="m-0 text-[23px] font-bold leading-tight text-zinc-900 md:text-[26px]">{activeNav.label}</h1>
                <p className="mt-0.5 text-[13.5px] text-zinc-500">{activeNav.subtitle}</p>
              </div>

              <div className="flex shrink-0 items-center gap-2 pt-0.5">
                <button
                  type="button"
                  aria-label="Refresh"
                  onClick={async () => {
                    await refresh();
                    showToast('Refreshed');
                  }}
                  className="grid size-9 shrink-0 place-items-center rounded-full border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 active:scale-95"
                >
                  <RefreshCw className="size-4" />
                </button>
                <button
                  type="button"
                  aria-label="Sign out"
                  onClick={handleLogout}
                  className="grid size-9 shrink-0 place-items-center rounded-full border border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 active:scale-95 md:hidden"
                >
                  <LogOut className="size-4" />
                </button>
                {isAdmin && (
                  <button
                    type="button"
                    onClick={openCreateTask}
                    className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-3.5 py-2 text-[13px] font-semibold text-white hover:bg-emerald-700 active:scale-[0.98]"
                  >
                    <Plus className="size-4" />
                    <span className="hidden sm:inline">New Task</span>
                  </button>
                )}
              </div>
            </div>

            {activeNav.id === 'dashboard' && (
              <DashboardView
                userName={me.name}
                isAdmin={isAdmin}
                myTasks={myTasks}
                allTasks={allTasks}
                logs={logs}
                whatsapp={whatsapp}
                onNavigate={navigate}
              />
            )}

            {(activeNav.id === 'my' || activeNav.id === 'all') && (
              <TasksView
                key={activeNav.id}
                tasks={activeNav.id === 'my' ? myTasks : allTasks}
                users={users}
                scope={activeNav.id === 'my' ? 'mine' : 'all'}
                currentUserId={me.id}
                isAdmin={isAdmin}
                loading={loading}
                onCreate={openCreateTask}
                onComplete={handleComplete}
                onReopen={handleReopen}
                onEdit={(task) => {
                  setEditingTask(task);
                  setTaskEditorOpen(true);
                }}
                onDelete={handleDeleteTask}
              />
            )}

            {activeNav.id === 'team' && (
              <TeamView
                users={users}
                currentUserId={me.id}
                loading={loading}
                onCreate={() => {
                  setEditingUser(null);
                  setUserEditorOpen(true);
                }}
                onEdit={(user) => {
                  setEditingUser(user);
                  setUserEditorOpen(true);
                }}
                onDelete={handleDeleteUser}
              />
            )}

            {activeNav.id === 'whatsapp' && (
              <SenderAuthView
                pool={pool}
                settings={settings}
                onAddSender={handleAddSender}
                onRepairSender={handleRepairSender}
                onTogglePause={handleTogglePause}
                onRequestDeleteSender={handleRequestDeleteSender}
                onSaveSettings={handleSaveSettings}
                onCopied={showToast}
              />
            )}

            {activeNav.id === 'account' && <AccountView user={me} onChangePassword={handleChangePassword} />}
          </div>
        </main>

        {/* Mobile bottom bar */}
        <nav
          aria-label="Mobile navigation"
          className="z-20 grid shrink-0 border-t border-zinc-200/80 bg-white px-1 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] md:hidden"
          style={{ gridTemplateColumns: `repeat(${navItems.length}, minmax(0, 1fr))` }}
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeNav.id === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                className={cn(
                  'flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[10.5px] font-medium',
                  active ? 'bg-emerald-50 font-semibold text-emerald-700' : 'text-zinc-500'
                )}
              >
                <Icon className="size-5" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {isAdmin && (
        <>
          <TaskEditorModal
            open={taskEditorOpen}
            task={editingTask}
            users={users}
            onClose={() => setTaskEditorOpen(false)}
            onSubmit={handleSaveTask}
          />
          <UserEditorModal
            open={userEditorOpen}
            user={editingUser}
            currentUserId={me.id}
            onClose={() => setUserEditorOpen(false)}
            onSubmit={handleSaveUser}
          />
        </>
      )}

      <ConfirmDialog
        open={confirmState.open}
        title={confirmState.title}
        description={confirmState.description}
        confirmLabel={confirmState.confirmLabel}
        tone={confirmState.tone}
        busy={confirmBusy}
        onCancel={() => setConfirmState(CLOSED_CONFIRM)}
        onConfirm={runConfirmedAction}
      />

      <Toast message={toast} />
    </div>
  );
}
