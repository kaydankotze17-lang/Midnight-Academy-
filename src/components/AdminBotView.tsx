import React, { useState } from 'react';
import { Bot, ClipboardList, Settings, Shield, Users } from 'lucide-react';
import type {
  AcademySettings,
  AuditLogEntry,
  StaffMember,
  StaffRank,
} from '../core/types';

interface Props {
  activeUser: StaffMember;
  botConfigured: boolean;
  settings: AcademySettings;
  analytics: {
    totalStaff: number;
    totalScenarios: number;
    publishedScenarios: number;
    completedSessions: number;
    activeSessions: number;
    averageScore: number;
    passRate: number;
    commandErrors: number;
    staff: StaffMember[];
  } | null;
  auditLogs: AuditLogEntry[];
  onUpdateSettings: (patch: Partial<AcademySettings>) => Promise<void>;
  onUpdateStaff: (id: string, patch: { rank?: StaffRank; isInstructor?: boolean }) => Promise<void>;
  onResetStaff: (id: string) => Promise<void>;
  onOpenInstructorUnlock: () => void;
}

const SLASH_COMMAND_SPEC = [
  ['/academy info', 'General', 'Display Academy channels, Sapphire hierarchy, and rules'],
  ['/academy setup', 'Admin / Owner', 'Auto-create all 8 roles, 3 categories, 8 channels, and permission overwrites in Discord'],
  ['/train [mode]', 'General', 'Start a Solo or Team training simulation directly inside #scenario-room'],
  ['/scenarios', 'General', 'Browse published training scenarios by difficulty'],
  ['/progress', 'General', 'View personal training metrics and adaptive difficulty'],
  ['/assessment', 'General', 'Begin a formal graded moderation assessment'],
  ['/leaderboard', 'General', 'View holistic consistency & improvement rankings'],
  ['/report', 'General / Restricted', 'View private report (visible only to trainee & instructors)'],
  ['/scenario start | stop | pause | resume | intervene', 'Instructor', 'Control live sessions, inject new events, add commentary, or override scores'],
  ['/scenario create | edit | delete', 'Instructor', 'Open Discord Modal Creator (or pass fields), publish, edit, or delete scenarios'],
  ['/scenario replay | assign', 'Instructor', 'Launch replay attempts or assign scenarios to Discord trainees'],
  ['/academy staff | certificate', 'Admin / Instructor', 'Assign Academy ranks (syncing Discord roles) and post certificates in #training-results'],
  ['/academy settings | schedule | reset | analytics', 'Admin / Owner', 'Configure Academy settings, announce RSVP schedules in #academy-announcements, reset progress, and view analytics'],
];

export const AdminBotView: React.FC<Props> = ({
  activeUser,
  botConfigured,
  settings,
  analytics,
  auditLogs,
  onUpdateSettings,
  onUpdateStaff,
  onResetStaff,
  onOpenInstructorUnlock,
}) => {
  const isInstructor = activeUser.isInstructor || activeUser.isOwner;
  const isOwnerOrExec = activeUser.isOwner || activeUser.rank === 'Executive Admin';

  const [cooldownInput, setCooldownInput] = useState(settings.defaultCommandCooldownSeconds);
  const [confirmResetId, setConfirmResetId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <div className="space-y-6">
      {!isInstructor && (
        <div className="border border-blue-900/60 bg-[#0A0E17] rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-slate-100">
              Instructor & Owner Administration Locked
            </h2>
            <p className="text-xs text-slate-400">
              You are viewing as {activeUser.username} ({activeUser.rank}). Unlock Instructor or Owner access to manage staff hierarchy, Academy settings, analytics, and audit logs.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenInstructorUnlock}
            className="px-4 py-2 text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white rounded-md whitespace-nowrap shrink-0"
          >
            Unlock Instructor Access
          </button>
        </div>
      )}

      {isInstructor && analytics && (
        <>
          {/* 4-column Analytics Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="border border-[#1E293B] bg-[#0A0E17] rounded-lg p-4">
              <p className="text-xs text-slate-400">Academy Staff</p>
              <p className="text-2xl font-semibold font-mono text-slate-100 mt-1 tabular-nums">
                {analytics.totalStaff}
              </p>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                {analytics.activeSessions} active session(s)
              </p>
            </div>
            <div className="border border-[#1E293B] bg-[#0A0E17] rounded-lg p-4">
              <p className="text-xs text-slate-400">Completed Simulations</p>
              <p className="text-2xl font-semibold font-mono text-slate-100 mt-1 tabular-nums">
                {analytics.completedSessions}
              </p>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                {analytics.passRate}% pass rate
              </p>
            </div>
            <div className="border border-[#1E293B] bg-[#0A0E17] rounded-lg p-4">
              <p className="text-xs text-slate-400">Team Average Score</p>
              <p className="text-2xl font-semibold font-mono text-slate-100 mt-1 tabular-nums">
                {analytics.averageScore}/100
              </p>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                {analytics.commandErrors} command syntax/rank errors
              </p>
            </div>
            <div className="border border-[#1E293B] bg-[#0A0E17] rounded-lg p-4">
              <p className="text-xs text-slate-400">Scenario Library</p>
              <p className="text-2xl font-semibold font-mono text-slate-100 mt-1 tabular-nums">
                {analytics.publishedScenarios}/{analytics.totalScenarios}
              </p>
              <p className="text-xs text-slate-500 mt-1">Published vs total drafts</p>
            </div>
          </div>

          {/* Academy Settings & Staff Management */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 border border-[#1E293B] bg-[#0A0E17] rounded-lg p-5 space-y-4">
              <div className="flex items-center gap-2 border-b border-[#1E293B] pb-3">
                <Settings className="w-4 h-4 text-blue-400" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-slate-100">Academy Settings</h2>
              </div>

              <div className="space-y-3 text-xs">
                <div className="flex items-center justify-between py-2 border-b border-[#1E293B]">
                  <div>
                    <p className="font-medium text-slate-200">Public Leaderboard</p>
                    <p className="text-slate-400">Allow trainees to view training standings</p>
                  </div>
                  <button
                    type="button"
                    disabled={!isOwnerOrExec || busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        await onUpdateSettings({ leaderboardEnabled: !settings.leaderboardEnabled });
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className={`px-3 py-1 rounded border transition-colors ${
                      settings.leaderboardEnabled
                        ? 'border-blue-700 bg-blue-950/40 text-blue-300'
                        : 'border-[#1E293B] bg-[#05070B] text-slate-400'
                    }`}
                  >
                    {settings.leaderboardEnabled ? 'Enabled' : 'Disabled'}
                  </button>
                </div>

                <div className="flex items-center justify-between py-2 border-b border-[#1E293B]">
                  <div>
                    <p className="font-medium text-slate-200">Adaptive Difficulty</p>
                    <p className="text-slate-400">Gradually adjust recommended tier by performance</p>
                  </div>
                  <button
                    type="button"
                    disabled={!isOwnerOrExec || busy}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        await onUpdateSettings({
                          adaptiveDifficultyEnabled: !settings.adaptiveDifficultyEnabled,
                        });
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className={`px-3 py-1 rounded border transition-colors ${
                      settings.adaptiveDifficultyEnabled
                        ? 'border-blue-700 bg-blue-950/40 text-blue-300'
                        : 'border-[#1E293B] bg-[#05070B] text-slate-400'
                    }`}
                  >
                    {settings.adaptiveDifficultyEnabled ? 'Enabled' : 'Disabled'}
                  </button>
                </div>

                <div className="flex items-center justify-between py-2">
                  <div>
                    <label htmlFor="admin-cooldown" className="font-medium text-slate-200">
                      Sapphire Command Cooldown (sec)
                    </label>
                    <p className="text-slate-400">Prevents command spamming during simulations</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      id="admin-cooldown"
                      type="number"
                      min={0}
                      max={120}
                      value={cooldownInput}
                      onChange={(e) => setCooldownInput(Number(e.target.value))}
                      className="w-16 bg-[#05070B] border border-[#1E293B] rounded px-2 py-1 font-mono text-slate-100 tabular-nums"
                    />
                    <button
                      type="button"
                      disabled={!isOwnerOrExec || busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          await onUpdateSettings({ defaultCommandCooldownSeconds: cooldownInput });
                        } finally {
                          setBusy(false);
                        }
                      }}
                      className="px-2.5 py-1 bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white rounded"
                    >
                      Save
                    </button>
                  </div>
                </div>
              </div>
            </div>

            {/* Staff Hierarchy & Permissions */}
            <div className="lg:col-span-7 border border-[#1E293B] bg-[#0A0E17] rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#1E293B] flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-blue-400" aria-hidden="true" />
                  <h2 className="text-sm font-semibold text-slate-100">
                    Staff Hierarchy & Permissions
                  </h2>
                </div>
                <span className="text-xs text-slate-400">Owner makes final promotions</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#1E293B] text-xs text-slate-400 bg-[#070B12]">
                      <th className="py-2.5 px-4 font-medium">Staff</th>
                      <th className="py-2.5 px-4 font-medium">Academy Rank</th>
                      <th className="py-2.5 px-4 font-medium">Instructor</th>
                      <th className="py-2.5 px-4 font-medium text-right">Avg</th>
                      <th className="py-2.5 px-4 font-medium text-right">Reset</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1E293B] text-xs">
                    {analytics.staff.map((s) => (
                      <tr key={s.id} className="hover:bg-[#0F1623]">
                        <td className="py-2.5 px-4">
                          <p className="font-medium text-slate-100">{s.username}</p>
                          <p className="text-[11px] text-slate-500">
                            {s.isOwner ? 'Server Owner' : s.currentDifficulty}
                          </p>
                        </td>
                        <td className="py-2.5 px-4">
                          <select
                            aria-label={`Rank for ${s.username}`}
                            disabled={!isOwnerOrExec}
                            value={s.rank}
                            onChange={(e) =>
                              onUpdateStaff(s.id, { rank: e.target.value as StaffRank })
                            }
                            className="bg-[#05070B] border border-[#1E293B] rounded px-2 py-1 text-xs text-slate-200 disabled:opacity-50"
                          >
                            <option value="Trial Moderator">Trial Moderator</option>
                            <option value="Moderator">Moderator</option>
                            <option value="Chief Moderator">Chief Moderator</option>
                            <option value="Executive Admin">Executive Admin</option>
                          </select>
                        </td>
                        <td className="py-2.5 px-4">
                          <button
                            type="button"
                            disabled={!isOwnerOrExec || s.isOwner}
                            onClick={() => onUpdateStaff(s.id, { isInstructor: !s.isInstructor })}
                            className={`px-2.5 py-1 rounded border text-[11px] ${
                              s.isInstructor
                                ? 'border-blue-700 bg-blue-950/40 text-blue-300'
                                : 'border-[#1E293B] bg-[#05070B] text-slate-400'
                            } disabled:opacity-50`}
                          >
                            {s.isInstructor ? 'Authorized' : 'Trainee'}
                          </button>
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono text-slate-100 tabular-nums">
                          {s.averageScore}
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          {confirmResetId === s.id ? (
                            <button
                              type="button"
                              onClick={async () => {
                                await onResetStaff(s.id);
                                setConfirmResetId(null);
                              }}
                              className="px-2 py-1 bg-red-600 text-white rounded text-[11px]"
                            >
                              Confirm Reset
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={!isOwnerOrExec}
                              onClick={() => setConfirmResetId(s.id)}
                              className="px-2 py-1 border border-[#1E293B] hover:border-red-800 text-slate-400 hover:text-red-300 rounded text-[11px] disabled:opacity-40"
                            >
                              Reset
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Audit Logs */}
          <div className="border border-[#1E293B] bg-[#0A0E17] rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#1E293B] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ClipboardList className="w-4 h-4 text-blue-400" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-slate-100">Academy Audit Logs</h2>
              </div>
              <span className="text-xs text-slate-400 tabular-nums">{auditLogs.length} recorded events</span>
            </div>
            <div className="max-h-72 overflow-y-auto divide-y divide-[#1E293B] text-xs">
              {auditLogs.map((log) => (
                <div key={log.id} className="px-5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <p className="text-slate-200">
                      <span className="font-mono text-blue-300">{log.action}</span> · {log.actorName}
                    </p>
                    <p className="text-slate-400">{log.details}</p>
                  </div>
                  <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                    {log.timestamp.replace('T', ' ').slice(0, 19)} UTC
                  </span>
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      {/* Standalone Discord Bot Setup, Isolation & Slash Command Reference */}
      <div className="border border-[#1E293B] bg-[#0A0E17] rounded-lg p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E293B] pb-3">
          <div className="flex items-center gap-2">
            <Bot className="w-4 h-4 text-blue-400" aria-hidden="true" />
            <h2 className="text-base font-semibold text-slate-100">
              Standalone Discord Bot & Slash Command Manifest
            </h2>
          </div>
          <span className="text-xs text-slate-400">
            Bot Environment: {botConfigured ? 'Discord Credentials Detected' : 'Set .env Credentials to Connect'}
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 space-y-3 text-xs text-slate-300">
            <div className="flex items-center gap-2 font-semibold text-slate-100">
              <Shield className="w-4 h-4 text-emerald-400" aria-hidden="true" />
              Bot Setup & Deployment Steps
            </div>
            <p className="text-slate-400 leading-relaxed">
              Midnight Academy runs as a standalone Node.js + discord.js v14 bot connected to your Midnight Academy Discord server. On startup (or via /academy setup), it auto-creates all 8 roles, 3 categories, and 8 channels with permission overwrites.
            </p>
            <pre className="p-3.5 bg-[#05070B] border border-[#1E293B] rounded font-mono text-[11px] text-slate-200 overflow-x-auto leading-relaxed">
{`# 1. Configure .env from .env.example
DISCORD_BOT_TOKEN=<separate_academy_bot_token>
DISCORD_CLIENT_ID=<academy_bot_client_id>
ACADEMY_GUILD_ID=<midnight_academy_server_id>
DB_PATH=./data/midnight_academy.db

# 2. Register all slash commands to the Academy guild
npm run bot:register

# 3. Start the standalone Discord bot (auto-creates roles/channels)
npm run bot`}
            </pre>
          </div>

          <div className="lg:col-span-7 space-y-2 min-w-0">
            <h3 className="text-xs font-semibold text-slate-100">Implemented Slash Commands</h3>
            <div className="border border-[#1E293B] rounded overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#1E293B] bg-[#070B12] text-slate-400">
                    <th className="py-2 px-3 font-medium">Command</th>
                    <th className="py-2 px-3 font-medium whitespace-nowrap">Access</th>
                    <th className="py-2 px-3 font-medium">Function</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1E293B]">
                  {SLASH_COMMAND_SPEC.map(([cmd, role, desc]) => (
                    <tr key={cmd} className="bg-[#05070B]">
                      <td className="py-2 px-3 font-mono text-[11px] text-blue-300 align-top">
                        {cmd}
                      </td>
                      <td className="py-2 px-3 text-slate-400 whitespace-nowrap align-top">
                        {role}
                      </td>
                      <td className="py-2 px-3 text-slate-300 align-top">{desc}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
