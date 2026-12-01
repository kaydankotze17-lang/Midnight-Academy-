import React, { useCallback, useEffect, useState } from 'react';
import {
  Award,
  BookOpen,
  Calendar,
  Lock,
  Menu,
  MessageSquare,
  Shield,
  Sliders,
  X,
} from 'lucide-react';
import { api, type AuthStatusResponse } from './api/client';
import { AdminBotView } from './components/AdminBotView';
import { ReportsProgressView } from './components/ReportsProgressView';
import { ScenariosView } from './components/ScenariosView';
import { ScheduleLeaderboardView } from './components/ScheduleLeaderboardView';
import { SimulationRoomView } from './components/SimulationRoomView';
import type { AiMemberReplyInput } from './core/aiRoleplay';
import type {
  AcademySettings,
  AttendanceRecord,
  AuditLogEntry,
  DifficultyLevel,
  Scenario,
  StaffMember,
  StaffRank,
  TrainingCertificate,
  TrainingScheduleSession,
  TrainingSession,
} from './core/types';

type NavTab = 'simulation' | 'scenarios' | 'reports' | 'schedule' | 'admin';

const NAV_ITEMS: Array<{ id: NavTab; label: string; icon: React.FC<{ className?: string }> }> = [
  { id: 'simulation', label: 'Simulation Room', icon: MessageSquare },
  { id: 'scenarios', label: 'Scenarios & Creator', icon: BookOpen },
  { id: 'reports', label: 'Progress & Reports', icon: Award },
  { id: 'schedule', label: 'Schedule & Standings', icon: Calendar },
  { id: 'admin', label: 'Instructor Admin', icon: Sliders },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('simulation');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [activeUser, setActiveUser] = useState<StaffMember | null>(null);
  const [loading, setLoading] = useState(true);
  const [appError, setAppError] = useState<string | null>(null);

  // Domain state
  const [settings, setSettings] = useState<AcademySettings | null>(null);
  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const [sessions, setSessions] = useState<TrainingSession[]>([]);
  const [selectedSession, setSelectedSession] = useState<TrainingSession | null>(null);
  const [staffRoster, setStaffRoster] = useState<StaffMember[]>([]);
  const [schedules, setSchedules] = useState<TrainingScheduleSession[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [certificates, setCertificates] = useState<TrainingCertificate[]>([]);
  const [leaderboard, setLeaderboard] = useState<{
    enabled: boolean;
    entries: Array<{ staff: StaffMember; standingScore: number; milestonesCount: number }>;
  }>({ enabled: true, entries: [] });
  const [analytics, setAnalytics] = useState<Parameters<typeof AdminBotView>[0]['analytics']>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);

  // Instructor / Owner Elevation modal
  const [unlockModalOpen, setUnlockModalOpen] = useState(false);
  const [unlockTargetStaffId, setUnlockTargetStaffId] = useState('staff_julian');
  const [unlockPasscode, setUnlockPasscode] = useState('');
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [unlockBusy, setUnlockBusy] = useState(false);

  const refreshData = useCallback(async (user: StaffMember) => {
    const [acadRes, scenRes, sessRes, staffRes, schedRes, certRes, lbRes] = await Promise.all([
      api.getAcademyInfo(),
      api.listScenarios(),
      api.listSessions(),
      api.listStaff(),
      api.listSchedules(),
      api.listCertificates(),
      api.getLeaderboard(),
    ]);
    setSettings(acadRes.settings);
    setScenarios(scenRes);
    setSessions(sessRes);
    setStaffRoster(staffRes);
    setSchedules(schedRes.schedules);
    setAttendance(schedRes.attendance);
    setCertificates(certRes);
    setLeaderboard(lbRes);

    setSelectedSession((prev) => {
      if (prev) {
        const updated = sessRes.find((s) => s.id === prev.id);
        if (updated) return updated;
      }
      return (
        sessRes.find((s) => s.status === 'active' && s.traineeId === user.id) ??
        sessRes.find((s) => s.status === 'active') ??
        sessRes[0] ??
        null
      );
    });

    if (user.isInstructor || user.isOwner) {
      const [anRes, logRes] = await Promise.all([api.getAnalytics(), api.getAuditLogs()]);
      setAnalytics(anRes);
      setAuditLogs(logRes);
    } else {
      setAnalytics(null);
      setAuditLogs([]);
    }
  }, []);

  // Initial bootstrap: obtain a signed Trainee session token from server
  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const status = await api.getAuthStatus();
        if (cancelled) return;
        setAuthStatus(status);

        const defaultTrainee =
          status.staffDirectory.find((s) => !s.isInstructor && !s.isOwner) ??
          status.staffDirectory[0];
        if (!defaultTrainee) {
          throw new Error('No Academy staff records found.');
        }

        const auth = await api.createSessionToken(defaultTrainee.id);
        if (cancelled) return;
        api.setToken(auth.token);
        setActiveUser(auth.staff);
        await refreshData(auth.staff);
      } catch (err) {
        if (!cancelled) setAppError((err as Error).message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    init();
    return () => {
      cancelled = true;
    };
  }, [refreshData]);

  const handleSwitchProfile = async (staffId: string) => {
    const target = authStatus?.staffDirectory.find((s) => s.id === staffId);
    if (!target) return;
    if (target.isInstructor || target.isOwner) {
      setUnlockTargetStaffId(target.id);
      setUnlockPasscode('');
      setUnlockError(null);
      setUnlockModalOpen(true);
      return;
    }
    setAppError(null);
    const auth = await api.createSessionToken(target.id);
    api.setToken(auth.token);
    setActiveUser(auth.staff);
    await refreshData(auth.staff);
  };

  const handleUnlockInstructor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!unlockPasscode.trim()) {
      setUnlockError('Passcode is required.');
      return;
    }
    setUnlockBusy(true);
    setUnlockError(null);
    try {
      const needsBootstrap = authStatus && !authStatus.adminPasscodeConfigured;
      const auth = needsBootstrap
        ? await api.bootstrapAdmin(unlockPasscode.trim(), unlockTargetStaffId)
        : await api.createSessionToken(unlockTargetStaffId, unlockPasscode.trim());

      api.setToken(auth.token);
      setActiveUser(auth.staff);
      const updatedStatus = await api.getAuthStatus();
      setAuthStatus(updatedStatus);
      await refreshData(auth.staff);
      setUnlockModalOpen(false);
      setUnlockPasscode('');
    } catch (err) {
      setUnlockError((err as Error).message);
    } finally {
      setUnlockBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#05070B] flex items-center justify-center text-sm text-slate-400">
        Loading Midnight Academy...
      </div>
    );
  }

  if (appError || !activeUser || !settings) {
    return (
      <div className="min-h-screen bg-[#05070B] flex items-center justify-center p-6">
        <div className="max-w-md border border-red-900/60 bg-[#0A0E17] rounded-lg p-6 space-y-3">
          <h1 className="text-lg font-semibold text-slate-100">Midnight Academy Unavailable</h1>
          <p className="text-sm text-red-300">{appError || 'Unable to initialize Academy session.'}</p>
        </div>
      </div>
    );
  }

  const activeNavLabel = NAV_ITEMS.find((n) => n.id === activeTab)?.label ?? 'Overview';

  return (
    <div className="min-h-screen bg-[#05070B] text-slate-100 flex">
      {/* Desktop Sidebar (pinned to viewport height so perspective switcher stays reachable) */}
      <aside className="hidden lg:flex lg:sticky lg:top-0 lg:h-screen w-64 shrink-0 flex-col border-r border-[#1E293B] bg-[#0A0E17]">
        <div className="h-14 px-5 flex items-center gap-3 border-b border-[#1E293B]">
          <img
            src="/src/assets/images/academy_crest_1796132949478.jpg"
            alt="Midnight Academy crest"
            referrerPolicy="no-referrer"
            className="w-7 h-7 rounded object-cover border border-[#1E293B] shrink-0"
          />
          <span className="text-sm font-semibold tracking-tight text-slate-100 whitespace-nowrap">
            Midnight Academy
          </span>
        </div>

        <nav aria-label="Academy navigation" className="flex-1 p-3 space-y-1 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-md transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#161F30] text-blue-300'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-[#0F1623]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Active Profile & Instructor Elevation Switcher */}
        <div className="p-4 border-t border-[#1E293B] space-y-3">
          <div className="space-y-1">
            <label htmlFor="profile-switcher" className="text-[11px] font-medium text-slate-400">
              Active Staff Perspective
            </label>
            <select
              id="profile-switcher"
              value={activeUser.id}
              onChange={(e) => handleSwitchProfile(e.target.value)}
              className="w-full bg-[#05070B] border border-[#1E293B] rounded-md px-2.5 py-1.5 text-xs text-slate-100"
            >
              {authStatus?.staffDirectory.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.username} · {s.rank}
                </option>
              ))}
            </select>
          </div>

          <div className="text-xs text-slate-400 space-y-0.5">
            <p className="text-slate-200 font-medium">{activeUser.displayName}</p>
            <p className="tabular-nums">
              {activeUser.rank} · {activeUser.isOwner ? 'Owner' : activeUser.isInstructor ? 'Instructor' : 'Trainee'}
            </p>
          </div>

          {!activeUser.isInstructor && !activeUser.isOwner && (
            <button
              type="button"
              onClick={() => {
                setUnlockTargetStaffId('staff_julian');
                setUnlockPasscode('');
                setUnlockError(null);
                setUnlockModalOpen(true);
              }}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[#1E293B] bg-[#0F1623] hover:bg-[#161F30] text-blue-300 rounded-md transition-colors"
            >
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              Unlock Instructor Access
            </button>
          )}
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative z-50 w-64 bg-[#0A0E17] border-r border-[#1E293B] flex flex-col">
            <div className="h-14 px-4 flex items-center justify-between border-b border-[#1E293B]">
              <span className="text-sm font-semibold text-slate-100">Midnight Academy</span>
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setMobileNavOpen(false)}
                className="p-1.5 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav aria-label="Mobile navigation" className="flex-1 p-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-sm font-medium rounded-md ${
                      activeTab === item.id
                        ? 'bg-[#161F30] text-blue-300'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    <Icon className="w-4 h-4" aria-hidden="true" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-[#1E293B] space-y-2.5">
              <label htmlFor="mobile-profile-switcher" className="text-[11px] text-slate-400">
                Active Staff Perspective
              </label>
              <select
                id="mobile-profile-switcher"
                value={activeUser.id}
                onChange={(e) => {
                  setMobileNavOpen(false);
                  handleSwitchProfile(e.target.value);
                }}
                className="w-full bg-[#05070B] border border-[#1E293B] rounded-md px-2.5 py-1.5 text-xs text-slate-100"
              >
                {authStatus?.staffDirectory.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.username} · {s.rank}
                  </option>
                ))}
              </select>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Breadcrumb on left, 1 primary action on right */}
        <header className="h-14 px-4 lg:px-8 border-b border-[#1E293B] bg-[#0A0E17] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-1.5 text-slate-400 hover:text-white border border-[#1E293B] rounded-md"
            >
              <Menu className="w-4 h-4" />
            </button>
            <h1 className="text-sm font-semibold text-slate-100 truncate">
              Midnight Academy / {activeNavLabel}
            </h1>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={async () => {
                const firstScen = scenarios.find((s) => s.status === 'published') ?? scenarios[0];
                if (!firstScen) return;
                const sess = await api.startSession({
                  scenarioId: firstScen.id,
                  mode: 'solo',
                });
                await refreshData(activeUser);
                setSelectedSession(sess);
                setActiveTab('simulation');
              }}
              className="px-4 py-1.5 text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              New Training Session
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 lg:p-8 max-w-7xl w-full mx-auto">
          {activeTab === 'simulation' && (
            <SimulationRoomView
              activeUser={activeUser}
              scenarios={scenarios}
              sessions={sessions}
              selectedSession={selectedSession}
              onSelectSession={setSelectedSession}
              onStartQuickSession={async (scenarioId, mode = 'solo', parentSessionId) => {
                const sess = await api.startSession({ scenarioId, mode, parentSessionId });
                await refreshData(activeUser);
                setSelectedSession(sess);
              }}
              onInspectEvidence={async (sessionId, evidenceId) => {
                const updated = await api.inspectEvidence(sessionId, evidenceId);
                setSelectedSession(updated);
                await refreshData(activeUser);
              }}
              onSubmitInput={async (sessionId, input, channel, skipStaticReactions = false) => {
                const res = await api.submitResponse(sessionId, input, channel, skipStaticReactions);
                setSelectedSession(res.session);
                await refreshData(activeUser);
                return res;
              }}
              onAppendMemberReplies={async (sessionId, replies: AiMemberReplyInput[]) => {
                const res = await api.appendMemberReplies(sessionId, replies);
                setSelectedSession(res.session);
                await refreshData(activeUser);
                return res.session;
              }}
              onCompleteSession={async (sessionId) => {
                const res = await api.completeSession(sessionId);
                setSelectedSession(res.session);
                if (res.updatedTrainee && res.updatedTrainee.id === activeUser.id) {
                  setActiveUser(res.updatedTrainee);
                }
                await refreshData(activeUser);
              }}
              onIntervene={async (sessionId, action, note, overrideScore) => {
                const updated = await api.interveneSession(sessionId, {
                  action,
                  note,
                  overrideScore,
                });
                setSelectedSession(updated);
                await refreshData(activeUser);
              }}
            />
          )}

          {activeTab === 'scenarios' && (
            <ScenariosView
              activeUser={activeUser}
              scenarios={scenarios}
              staffRoster={staffRoster}
              onStartSession={async (payload) => {
                const sess = await api.startSession(payload);
                await refreshData(activeUser);
                setSelectedSession(sess);
                setActiveTab('simulation');
              }}
              onCreateScenario={async (payload) => {
                await api.createScenario(payload);
                await refreshData(activeUser);
              }}
              onUpdateScenario={async (id, patch) => {
                await api.updateScenario(id, patch);
                await refreshData(activeUser);
              }}
              onDeleteScenario={async (id) => {
                await api.deleteScenario(id);
                await refreshData(activeUser);
              }}
            />
          )}

          {activeTab === 'reports' && (
            <ReportsProgressView
              activeUser={activeUser}
              staffRoster={staffRoster}
              certificates={certificates}
              onIssueCertificate={async (payload) => {
                await api.issueCertificate(payload);
                await refreshData(activeUser);
              }}
              onReplaySession={async (sessionId) => {
                const orig = sessions.find((s) => s.id === sessionId);
                if (!orig) return;
                const replay = await api.startSession({
                  scenarioId: orig.scenarioId,
                  mode: 'replay',
                  parentSessionId: orig.id,
                });
                await refreshData(activeUser);
                setSelectedSession(replay);
                setActiveTab('simulation');
              }}
            />
          )}

          {activeTab === 'schedule' && (
            <ScheduleLeaderboardView
              activeUser={activeUser}
              schedules={schedules}
              attendance={attendance}
              scenarios={scenarios}
              leaderboardEnabled={leaderboard.enabled}
              leaderboardEntries={leaderboard.entries}
              onCreateSchedule={async (payload) => {
                await api.createSchedule(payload);
                await refreshData(activeUser);
              }}
              onRecordAttendance={async (payload) => {
                await api.recordAttendance(payload);
                await refreshData(activeUser);
              }}
            />
          )}

          {activeTab === 'admin' && (
            <AdminBotView
              activeUser={activeUser}
              botConfigured={Boolean(authStatus?.botConfigured)}
              settings={settings}
              analytics={analytics}
              auditLogs={auditLogs}
              onUpdateSettings={async (patch) => {
                await api.updateAcademySettings(patch);
                await refreshData(activeUser);
              }}
              onUpdateStaff={async (id, patch) => {
                await api.updateStaff(id, patch);
                await refreshData(activeUser);
              }}
              onResetStaff={async (id) => {
                await api.resetStaffProgress(id);
                await refreshData(activeUser);
              }}
              onOpenInstructorUnlock={() => {
                setUnlockTargetStaffId('staff_julian');
                setUnlockPasscode('');
                setUnlockError(null);
                setUnlockModalOpen(true);
              }}
            />
          )}
        </main>
      </div>

      {/* Instructor / Owner Elevation Modal (supports first-run bootstrap or passcode verification) */}
      {unlockModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="unlock-dialog-title"
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleUnlockInstructor}
            className="w-full max-w-md border border-[#1E293B] bg-[#0A0E17] rounded-lg p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-blue-400" aria-hidden="true" />
                <h2 id="unlock-dialog-title" className="text-base font-semibold text-slate-100">
                  {authStatus && !authStatus.adminPasscodeConfigured
                    ? 'Set First-Run Instructor Passcode'
                    : 'Unlock Instructor & Owner Access'}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close unlock dialog"
                onClick={() => setUnlockModalOpen(false)}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-slate-400 leading-relaxed">
              {authStatus && !authStatus.adminPasscodeConfigured
                ? 'No ACADEMY_ADMIN_PASSCODE is configured yet. Choose a passcode (min 6 characters) to protect instructor interventions, private reports, and Academy settings.'
                : 'Enter the Academy instructor passcode to verify elevated access.'}
            </p>

            <div className="space-y-1.5">
              <label htmlFor="unlock-staff-select" className="text-xs font-medium text-slate-300">
                Instructor / Owner Account
              </label>
              <select
                id="unlock-staff-select"
                value={unlockTargetStaffId}
                onChange={(e) => setUnlockTargetStaffId(e.target.value)}
                className="w-full bg-[#05070B] border border-[#1E293B] rounded-md px-3 py-2 text-xs text-slate-100"
              >
                {authStatus?.staffDirectory
                  .filter((s) => s.isInstructor || s.isOwner)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.displayName} (@{s.username} · {s.rank})
                    </option>
                  ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="unlock-passcode-input" className="text-xs font-medium text-slate-300">
                {authStatus && !authStatus.adminPasscodeConfigured
                  ? 'New Instructor Passcode'
                  : 'Instructor Passcode'}
              </label>
              <input
                id="unlock-passcode-input"
                type="password"
                required
                minLength={6}
                value={unlockPasscode}
                onChange={(e) => setUnlockPasscode(e.target.value)}
                placeholder="Enter at least 6 characters..."
                className="w-full bg-[#05070B] border border-[#1E293B] rounded-md px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-blue-500"
              />
            </div>

            {unlockError && (
              <p role="alert" className="text-xs text-red-400">
                {unlockError}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setUnlockModalOpen(false)}
                className="px-3.5 py-2 text-xs border border-[#1E293B] text-slate-300 rounded-md hover:bg-[#161F30]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={unlockBusy}
                className="px-4 py-2 text-xs font-medium bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white rounded-md"
              >
                {authStatus && !authStatus.adminPasscodeConfigured
                  ? 'Save Passcode & Unlock'
                  : 'Verify & Unlock'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
