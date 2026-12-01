import React, { useState } from 'react';
import { Calendar, CheckCircle, Trophy } from 'lucide-react';
import type {
  AttendanceRecord,
  Scenario,
  StaffMember,
  StaffRank,
  TrainingScheduleSession,
} from '../core/types';

interface Props {
  activeUser: StaffMember;
  schedules: TrainingScheduleSession[];
  attendance: AttendanceRecord[];
  scenarios: Scenario[];
  leaderboardEnabled: boolean;
  leaderboardEntries: Array<{
    staff: StaffMember;
    standingScore: number;
    milestonesCount: number;
  }>;
  onCreateSchedule: (payload: Partial<TrainingScheduleSession>) => Promise<void>;
  onRecordAttendance: (payload: {
    scheduleId: string;
    staffId?: string;
    status: AttendanceRecord['status'];
  }) => Promise<void>;
}

export const ScheduleLeaderboardView: React.FC<Props> = ({
  activeUser,
  schedules,
  attendance,
  scenarios,
  leaderboardEnabled,
  leaderboardEntries,
  onCreateSchedule,
  onRecordAttendance,
}) => {
  const isInstructor = activeUser.isInstructor || activeUser.isOwner;
  const [title, setTitle] = useState('');
  const [scenarioId, setScenarioId] = useState(scenarios[0]?.id ?? '');
  const [scheduledFor, setScheduledFor] = useState('2026-12-08T19:00:00Z');
  const [targetRank, setTargetRank] = useState<StaffRank>('Trial Moderator');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  const handleScheduleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !scenarioId) return;
    setBusy(true);
    try {
      await onCreateSchedule({
        title: title.trim(),
        scenarioId,
        scheduledFor,
        durationMinutes: 45,
        targetRank,
        notes: notes.trim(),
      });
      setTitle('');
      setNotes('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Weekly Training Schedule */}
      <div className="border border-[#1E293B] bg-[#0A0E17] rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1E293B] pb-3">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-blue-400" aria-hidden="true" />
            <h2 className="text-base font-semibold text-slate-100">
              Weekly Training Schedule & Attendance
            </h2>
          </div>
          <span className="text-xs text-slate-400">
            Announced in #academy-announcements
          </span>
        </div>

        {isInstructor && (
          <form onSubmit={handleScheduleSubmit} className="grid grid-cols-1 md:grid-cols-5 gap-3 p-3.5 bg-[#05070B] border border-[#1E293B] rounded-md">
            <div className="md:col-span-2">
              <label htmlFor="sched-title" className="sr-only">
                Session Title
              </label>
              <input
                id="sched-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="New training session title..."
                className="w-full bg-[#0A0E17] border border-[#1E293B] rounded px-3 py-1.5 text-xs text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="sched-scenario" className="sr-only">
                Scenario
              </label>
              <select
                id="sched-scenario"
                value={scenarioId}
                onChange={(e) => setScenarioId(e.target.value)}
                className="w-full bg-[#0A0E17] border border-[#1E293B] rounded px-2.5 py-1.5 text-xs text-slate-100"
              >
                {scenarios.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="sched-date" className="sr-only">
                Date and time ISO
              </label>
              <input
                id="sched-date"
                type="text"
                value={scheduledFor}
                onChange={(e) => setScheduledFor(e.target.value)}
                className="w-full bg-[#0A0E17] border border-[#1E293B] rounded px-2.5 py-1.5 text-xs font-mono text-slate-100"
              />
            </div>
            <div className="flex items-center gap-2">
              <select
                aria-label="Target rank"
                value={targetRank}
                onChange={(e) => setTargetRank(e.target.value as StaffRank)}
                className="flex-1 bg-[#0A0E17] border border-[#1E293B] rounded px-2 py-1.5 text-xs text-slate-100"
              >
                <option value="Trial Moderator">Trial Mod</option>
                <option value="Moderator">Moderator</option>
                <option value="Chief Moderator">Chief Mod</option>
                <option value="Executive Admin">Exec Admin</option>
              </select>
              <button
                type="submit"
                disabled={busy}
                className="px-3 py-1.5 text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white rounded whitespace-nowrap shrink-0"
              >
                Schedule
              </button>
            </div>
          </form>
        )}

        <div className="divide-y divide-[#1E293B]">
          {schedules.map((sched) => {
            const myRecord = attendance.find(
              (a) => a.scheduleId === sched.id && a.staffId === activeUser.id
            );
            const totalAttendees = attendance.filter((a) => a.scheduleId === sched.id);

            return (
              <div
                key={sched.id}
                className="py-4 first:pt-1 last:pb-1 flex flex-wrap items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <p className="text-xs text-slate-400 tabular-nums">
                    {sched.scheduledFor} · {sched.durationMinutes} min · Target: {sched.targetRank} · Instructor: {sched.instructorName}
                  </p>
                  <h3 className="text-sm font-semibold text-slate-100">{sched.title}</h3>
                  {sched.notes && <p className="text-xs text-slate-400">{sched.notes}</p>}
                  <p className="text-xs text-slate-500 tabular-nums">
                    Attendance records: {totalAttendees.map((a) => `${a.staffUsername} (${a.status})`).join(', ') || 'None yet'}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onRecordAttendance({
                        scheduleId: sched.id,
                        status: 'registered',
                      })
                    }
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                      myRecord?.status === 'registered'
                        ? 'border-blue-700 bg-blue-950/40 text-blue-300'
                        : 'border-[#1E293B] bg-[#0F1623] hover:bg-[#161F30] text-slate-200'
                    }`}
                  >
                    <CheckCircle className="w-3.5 h-3.5" aria-hidden="true" />
                    {myRecord ? `Status: ${myRecord.status}` : 'Register Attendance'}
                  </button>
                  {isInstructor && (
                    <button
                      type="button"
                      onClick={() =>
                        onRecordAttendance({
                          scheduleId: sched.id,
                          status: 'attended',
                        })
                      }
                      className="px-3 py-1.5 text-xs border border-[#1E293B] bg-[#05070B] hover:bg-[#161F30] text-slate-200 rounded-md whitespace-nowrap shrink-0"
                    >
                      Mark Attended
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Holistic Leaderboard */}
      <div className="border border-[#1E293B] bg-[#0A0E17] rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-[#1E293B] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Trophy className="w-4 h-4 text-blue-400" aria-hidden="true" />
            <h2 className="text-base font-semibold text-slate-100">Academy Training Leaderboard</h2>
          </div>
          <span className="text-xs text-slate-400">
            Ranked on consistency, evidence checks, completions, and improvement — never harsh punishments.
          </span>
        </div>

        {!leaderboardEnabled ? (
          <div className="p-8 text-center text-sm text-slate-400">
            The training leaderboard is currently disabled by Academy instructors.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#1E293B] text-xs text-slate-400 bg-[#070B12]">
                  <th className="py-2.5 px-4 font-medium">Pos</th>
                  <th className="py-2.5 px-4 font-medium">Staff Member</th>
                  <th className="py-2.5 px-4 font-medium">Rank</th>
                  <th className="py-2.5 px-4 font-medium text-right">Completed</th>
                  <th className="py-2.5 px-4 font-medium text-right">Consistency</th>
                  <th className="py-2.5 px-4 font-medium text-right">Evidence Rate</th>
                  <th className="py-2.5 px-4 font-medium text-right">Milestones</th>
                  <th className="py-2.5 px-4 font-medium text-right">Standing</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1E293B] text-xs">
                {leaderboardEntries.map((row, index) => (
                  <tr key={row.staff.id} className="hover:bg-[#0F1623]">
                    <td className="py-3 px-4 font-mono text-slate-400 tabular-nums">{index + 1}</td>
                    <td className="py-3 px-4 font-medium text-slate-100">{row.staff.username}</td>
                    <td className="py-3 px-4 text-slate-300">{row.staff.rank}</td>
                    <td className="py-3 px-4 text-right font-mono text-slate-200 tabular-nums">
                      {row.staff.completedSessions}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-slate-200 tabular-nums">
                      {row.staff.consistencyScore}%
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-slate-200 tabular-nums">
                      {row.staff.evidenceCheckRate}%
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-slate-200 tabular-nums">
                      {row.milestonesCount}
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-semibold text-blue-300 tabular-nums">
                      {row.standingScore}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
