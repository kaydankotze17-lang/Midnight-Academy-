import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  FileText,
  Pause,
  Play,
  RotateCcw,
  Send,
  ShieldAlert,
  Sparkles,
  Square,
  Terminal,
  Users,
} from 'lucide-react';
import type { AiMemberReplyInput } from '../core/aiRoleplay';
import type { Scenario, StaffMember, TrainingSession } from '../core/types';
import {
  generatePuterMemberReplies,
  isPuterBrowserAvailable,
} from '../services/puterAi';

interface Props {
  activeUser: StaffMember;
  scenarios: Scenario[];
  sessions: TrainingSession[];
  selectedSession: TrainingSession | null;
  onSelectSession: (session: TrainingSession) => void;
  onStartQuickSession: (scenarioId: string, mode?: 'solo' | 'team' | 'assessment' | 'replay', parentId?: string) => Promise<void>;
  onInspectEvidence: (sessionId: string, evidenceId: string) => Promise<void>;
  onSubmitInput: (
    sessionId: string,
    input: string,
    channel: '#scenario-room' | '#staff-responses' | '#staff-discussion',
    skipStaticReactions?: boolean
  ) => Promise<{ session: TrainingSession; systemNotices: string[]; cooldownRejected?: boolean }>;
  onAppendMemberReplies: (sessionId: string, replies: AiMemberReplyInput[]) => Promise<TrainingSession>;
  onCompleteSession: (sessionId: string) => Promise<void>;
  onIntervene: (
    sessionId: string,
    action: 'pause' | 'resume' | 'stop' | 'inject_event' | 'commentary' | 'override_score',
    note: string,
    overrideScore?: number
  ) => Promise<void>;
}

export const SimulationRoomView: React.FC<Props> = ({
  activeUser,
  scenarios,
  sessions,
  selectedSession,
  onSelectSession,
  onStartQuickSession,
  onInspectEvidence,
  onSubmitInput,
  onAppendMemberReplies,
  onCompleteSession,
  onIntervene,
}) => {
  const [channelTab, setChannelTab] = useState<'#scenario-room' | '#staff-responses' | '#staff-discussion'>('#scenario-room');
  const [inputValue, setInputValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [aiTyping, setAiTyping] = useState(false);
  const [aiEnabled, setAiEnabled] = useState(true);
  const [aiStatusNote, setAiStatusNote] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [interventionNote, setInterventionNote] = useState('');
  const [overrideScoreInput, setOverrideScoreInput] = useState('85');
  const [quickScenarioId, setQuickScenarioId] = useState(scenarios[0]?.id ?? '');

  const currentScenario = selectedSession
    ? scenarios.find((s) => s.id === selectedSession.scenarioId)
    : undefined;

  const isInstructor = activeUser.isInstructor || activeUser.isOwner;
  const puterReady = isPuterBrowserAvailable();

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSession || !inputValue.trim()) return;
    const text = inputValue;
    const useAi = aiEnabled && puterReady && channelTab !== '#staff-discussion';
    setBusy(true);
    setErrorMsg(null);
    setAiStatusNote(null);
    try {
      const res = await onSubmitInput(selectedSession.id, text, channelTab, useAi);
      setInputValue('');

      if (useAi && !res.cooldownRejected && currentScenario) {
        setAiTyping(true);
        const aiResult = await generatePuterMemberReplies({
          scenario: currentScenario,
          session: res.session,
          traineeInput: text,
          latestOutcome: res.systemNotices.join(' '),
        });
        if (aiResult.replies.length > 0) {
          await onAppendMemberReplies(res.session.id, aiResult.replies);
        } else if (aiResult.error) {
          setAiStatusNote(`Puter AI note: ${aiResult.error}`);
        }
      }
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setAiTyping(false);
      setBusy(false);
    }
  };

  const handleEscalate = async () => {
    if (!selectedSession) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await onSubmitInput(
        selectedSession.id,
        'Escalating this incident to Chief Moderator / Executive Admin with preserved evidence logs for review.',
        '#scenario-room'
      );
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleFinish = async () => {
    if (!selectedSession) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await onCompleteSession(selectedSession.id);
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleInstructorAction = async (
    action: 'pause' | 'resume' | 'stop' | 'inject_event' | 'commentary' | 'override_score'
  ) => {
    if (!selectedSession) return;
    const note =
      interventionNote.trim() ||
      (action === 'pause'
        ? 'Paused by instructor for guidance.'
        : action === 'resume'
          ? 'Resumed by instructor.'
          : action === 'stop'
            ? 'Stopped by instructor.'
            : '');
    if (!note) {
      setErrorMsg('Enter an instructor note or event description first.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      await onIntervene(
        selectedSession.id,
        action,
        note,
        action === 'override_score' ? Number(overrideScoreInput) : undefined
      );
      setInterventionNote('');
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const filteredMessages = selectedSession
    ? selectedSession.messages.filter((m) =>
        channelTab === '#scenario-room'
          ? m.channel === '#scenario-room' || m.channel === '#staff-responses'
          : m.channel === channelTab
      )
    : [];

  return (
    <div className="space-y-6">
      {/* Top Session Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border border-[#1E293B] bg-[#0A0E17] p-4 rounded-lg">
        <div className="flex flex-wrap items-center gap-3">
          <label htmlFor="session-select" className="text-xs font-medium text-slate-400">
            Session
          </label>
          <select
            id="session-select"
            value={selectedSession?.id ?? ''}
            onChange={(e) => {
              const found = sessions.find((s) => s.id === e.target.value);
              if (found) onSelectSession(found);
            }}
            className="bg-[#0F1623] border border-[#1E293B] rounded-md px-3 py-1.5 text-sm text-slate-100 focus:outline-none focus:border-blue-500"
          >
            {sessions.length === 0 && <option value="">No sessions yet</option>}
            {sessions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.scenarioTitle} · {s.traineeUsername} ({s.status})
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="quick-scenario" className="sr-only">
            Select scenario to start
          </label>
          <select
            id="quick-scenario"
            value={quickScenarioId}
            onChange={(e) => setQuickScenarioId(e.target.value)}
            className="bg-[#0F1623] border border-[#1E293B] rounded-md px-3 py-1.5 text-sm text-slate-200 max-w-xs truncate focus:outline-none focus:border-blue-500"
          >
            {scenarios
              .filter((s) => s.status === 'published')
              .map((s) => (
                <option key={s.id} value={s.id}>
                  [{s.difficulty}] {s.title}
                </option>
              ))}
          </select>
          <button
            type="button"
            disabled={busy || !quickScenarioId}
            onClick={() => onStartQuickSession(quickScenarioId, 'solo')}
            className="px-4 py-1.5 text-sm font-medium bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            Start Simulation
          </button>
        </div>
      </div>

      {errorMsg && (
        <div role="alert" className="border border-red-900/60 bg-red-950/30 text-red-200 px-4 py-3 rounded-lg text-sm flex items-center justify-between">
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-xs text-red-300 hover:text-white underline ml-4"
          >
            Dismiss
          </button>
        </div>
      )}

      {!selectedSession || !currentScenario ? (
        <div className="border border-[#1E293B] bg-[#0A0E17] rounded-lg p-10 text-center space-y-4">
          <h2 className="text-xl font-semibold text-slate-100">No Active Simulation Selected</h2>
          <p className="text-sm text-slate-400 max-w-lg mx-auto">
            Choose a scenario from the selector above to enter the #scenario-room training session.
          </p>
          <button
            type="button"
            onClick={() => quickScenarioId && onStartQuickSession(quickScenarioId, 'solo')}
            className="px-5 py-2.5 text-sm font-medium bg-blue-600 hover:bg-blue-500 text-white rounded-md transition-colors"
          >
            Launch Selected Scenario
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left 8 cols: Live Discord Simulation Stream & Input */}
          <div className="lg:col-span-8 border border-[#1E293B] bg-[#0A0E17] rounded-lg overflow-hidden flex flex-col">
            {/* Simulation Subheader */}
            <div className="px-5 py-3.5 border-b border-[#1E293B] flex flex-wrap items-center justify-between gap-3 bg-[#0F1623]">
              <div>
                <h2 className="text-base font-semibold text-slate-100">{currentScenario.title}</h2>
                <p className="text-xs text-slate-400 mt-0.5 tabular-nums">
                  {currentScenario.difficulty} · {currentScenario.category} · Trainee: {selectedSession.traineeUsername} ({selectedSession.traineeRank}) · Status: {selectedSession.status.toUpperCase()}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setAiEnabled((v) => !v)}
                  disabled={!puterReady}
                  title="Toggle realistic AI member responses powered by Puter.js"
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                    aiEnabled && puterReady
                      ? 'border-blue-700 bg-blue-950/50 text-blue-300'
                      : 'border-[#1E293B] bg-[#05070B] text-slate-400'
                  } disabled:opacity-40`}
                >
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  {aiEnabled && puterReady ? 'AI Members: On (Puter.js)' : 'AI Members: Off'}
                </button>
                <div className="flex items-center gap-1 p-1 bg-[#05070B] border border-[#1E293B] rounded-md">
                  {(['#scenario-room', '#staff-responses', '#staff-discussion'] as const).map((ch) => (
                    <button
                      key={ch}
                      type="button"
                      onClick={() => setChannelTab(ch)}
                      className={`px-2.5 py-1 text-xs font-mono rounded transition-colors whitespace-nowrap shrink-0 ${
                        channelTab === ch
                          ? 'bg-[#161F30] text-blue-300'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {ch}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Team Participants Strip if team mode */}
            {selectedSession.mode === 'team' && selectedSession.teamParticipants && (
              <div className="px-5 py-2.5 border-b border-[#1E293B] bg-[#070B12] flex flex-wrap items-center gap-4 text-xs text-slate-300">
                <span className="inline-flex items-center gap-1.5 font-medium text-blue-300">
                  <Users className="w-3.5 h-3.5" aria-hidden="true" />
                  Team Simulation
                </span>
                {selectedSession.teamParticipants.map((p) => (
                  <span key={p.staffId} className="tabular-nums">
                    {p.username} ({p.assignedRole} · {p.contributions} actions)
                  </span>
                ))}
              </div>
            )}

            {/* Message Feed */}
            <div
              className="p-5 space-y-4 max-h-[460px] overflow-y-auto"
              data-testid="simulation-message-stream"
            >
              {filteredMessages.length === 0 ? (
                <p className="text-sm text-slate-500 py-6 text-center">
                  No messages posted in {channelTab} yet.
                </p>
              ) : (
                filteredMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`p-3.5 rounded-md border ${
                      msg.isInstructor
                        ? 'bg-[#11192B] border-blue-900/60'
                        : msg.isSystem
                          ? 'bg-[#0F1623] border-[#1E293B]'
                          : msg.isTrainee
                            ? 'bg-[#0D1526] border-blue-800/40'
                            : 'bg-[#070B12] border-[#1E293B]'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-semibold text-slate-100">{msg.authorName}</span>
                        <span className="font-mono text-slate-400">@{msg.authorHandle}</span>
                        <span aria-hidden="true" className="text-slate-600">·</span>
                        <span className="text-slate-400">{msg.authorRole}</span>
                        {msg.isEdited && (
                          <>
                            <span aria-hidden="true" className="text-slate-600">·</span>
                            <span className="text-amber-400">Edited Record</span>
                          </>
                        )}
                        {msg.isDeletedRecord && (
                          <>
                            <span aria-hidden="true" className="text-slate-600">·</span>
                            <span className="text-red-400">Deleted Record</span>
                          </>
                        )}
                      </div>
                      <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                        {msg.timestamp.slice(11, 19)} UTC
                      </span>
                    </div>
                    <p className="text-sm text-slate-200 whitespace-pre-line leading-relaxed">
                      {msg.content}
                    </p>
                    {msg.originalContent && (
                      <p className="mt-2 text-xs font-mono text-amber-300/80 border-t border-[#1E293B] pt-1.5">
                        Original pre-edit content: {msg.originalContent}
                      </p>
                    )}
                  </div>
                ))
              )}
            </div>

            {/* Free-Text & Sapphire Command Input */}
            <div className="p-4 border-t border-[#1E293B] bg-[#0F1623] space-y-3">
              {aiTyping && (
                <p className="text-xs text-blue-300 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 animate-pulse" aria-hidden="true" />
                  Members are typing a response via Puter.js...
                </p>
              )}
              {aiStatusNote && (
                <p className="text-xs text-amber-300">{aiStatusNote}</p>
              )}
              <form onSubmit={handleSend} className="flex flex-col sm:flex-row gap-2">
                <label htmlFor="sim-response-input" className="sr-only">
                  Moderator response or Sapphire command
                </label>
                <input
                  id="sim-response-input"
                  type="text"
                  value={inputValue}
                  disabled={busy || selectedSession.status !== 'active'}
                  onChange={(e) => setInputValue(e.target.value)}
                  placeholder={
                    selectedSession.status === 'active'
                      ? `Reply in ${channelTab} or run Sapphire command (.warn, *mute, !kick, .ban)...`
                      : `Session is ${selectedSession.status}`
                  }
                  className="flex-1 bg-[#05070B] border border-[#1E293B] rounded-md px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500 font-sans"
                />
                <button
                  type="submit"
                  disabled={busy || selectedSession.status !== 'active' || !inputValue.trim()}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0"
                >
                  <Send className="w-4 h-4" aria-hidden="true" />
                  Send Response
                </button>
              </form>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <p className="text-[11px] font-mono text-slate-400">
                  Prefixes: . * ! · warn / mute / ban @user &lt;duration&gt; &lt;reason&gt; · kick @user &lt;reason&gt;
                </p>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={busy || selectedSession.status !== 'active'}
                    onClick={handleEscalate}
                    className="px-3 py-1.5 text-xs font-medium border border-[#1E293B] bg-[#0A0E17] hover:bg-[#161F30] disabled:opacity-50 text-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    Escalate to Senior Staff
                  </button>
                  <button
                    type="button"
                    disabled={busy || selectedSession.status === 'completed'}
                    onClick={handleFinish}
                    className="px-3.5 py-1.5 text-xs font-medium bg-slate-100 hover:bg-white disabled:opacity-50 text-slate-950 rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    Submit & Evaluate
                  </button>
                </div>
              </div>
            </div>

            {/* Instructor Intervention Bar */}
            {isInstructor && (
              <div className="p-4 border-t border-[#1E293B] bg-[#070B12] space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-blue-300">
                    Instructor Intervention Controls
                  </h3>
                  <span className="text-xs text-slate-400">
                    Authorized: {activeUser.username}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <label htmlFor="instructor-note-input" className="sr-only">
                    Instructor intervention note or injected event
                  </label>
                  <input
                    id="instructor-note-input"
                    type="text"
                    value={interventionNote}
                    onChange={(e) => setInterventionNote(e.target.value)}
                    placeholder="Add instructor commentary, inject a new development, or explain override..."
                    className="flex-1 min-w-[220px] bg-[#05070B] border border-[#1E293B] rounded-md px-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
                  />
                  <button
                    type="button"
                    disabled={busy || selectedSession.status !== 'active'}
                    onClick={() => handleInstructorAction('pause')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs border border-[#1E293B] bg-[#0F1623] hover:bg-[#161F30] disabled:opacity-40 text-slate-200 rounded-md"
                  >
                    <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                    Pause
                  </button>
                  <button
                    type="button"
                    disabled={busy || selectedSession.status !== 'paused'}
                    onClick={() => handleInstructorAction('resume')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs border border-[#1E293B] bg-[#0F1623] hover:bg-[#161F30] disabled:opacity-40 text-slate-200 rounded-md"
                  >
                    <Play className="w-3.5 h-3.5" aria-hidden="true" />
                    Resume
                  </button>
                  <button
                    type="button"
                    disabled={busy || selectedSession.status === 'stopped'}
                    onClick={() => handleInstructorAction('stop')}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs border border-[#1E293B] bg-[#0F1623] hover:bg-[#161F30] disabled:opacity-40 text-red-300 rounded-md"
                  >
                    <Square className="w-3.5 h-3.5" aria-hidden="true" />
                    Stop
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleInstructorAction('inject_event')}
                    className="px-2.5 py-1.5 text-xs bg-blue-600/20 border border-blue-800/60 hover:bg-blue-600/30 text-blue-200 rounded-md"
                  >
                    Inject Event
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleInstructorAction('commentary')}
                    className="px-2.5 py-1.5 text-xs border border-[#1E293B] bg-[#0F1623] hover:bg-[#161F30] text-slate-200 rounded-md"
                  >
                    Add Note
                  </button>
                </div>

                {selectedSession.status === 'completed' && (
                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#1E293B]">
                    <label htmlFor="override-score-input" className="text-xs text-slate-400">
                      Override Score
                    </label>
                    <input
                      id="override-score-input"
                      type="number"
                      min={0}
                      max={100}
                      value={overrideScoreInput}
                      onChange={(e) => setOverrideScoreInput(e.target.value)}
                      className="w-20 bg-[#05070B] border border-[#1E293B] rounded-md px-2 py-1 text-xs font-mono text-slate-100 tabular-nums"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleInstructorAction('override_score')}
                      className="px-3 py-1 text-xs bg-amber-600/20 border border-amber-700/60 text-amber-200 hover:bg-amber-600/30 rounded-md"
                    >
                      Override Evaluation
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right 4 cols: Evidence Locker, Fictional Members, Objectives */}
          <div className="lg:col-span-4 space-y-6">
            {/* Evidence Locker */}
            <div className="border border-[#1E293B] bg-[#0A0E17] rounded-lg p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                  <FileText className="w-4 h-4 text-blue-400" aria-hidden="true" />
                  Evidence Locker
                </h3>
                <span className="text-xs font-mono text-slate-400 tabular-nums">
                  {selectedSession.inspectedEvidenceIds.length}/{currentScenario.evidence.length} reviewed
                </span>
              </div>

              {currentScenario.evidence.length === 0 ? (
                <p className="text-xs text-slate-400">No external evidence records for this scenario.</p>
              ) : (
                <div className="divide-y divide-[#1E293B]">
                  {currentScenario.evidence.map((ev) => {
                    const inspected = selectedSession.inspectedEvidenceIds.includes(ev.id);
                    return (
                      <div key={ev.id} className="py-3 first:pt-0 last:pb-0 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-xs font-medium text-slate-200">{ev.title}</p>
                            <p className="text-[11px] text-slate-400 tabular-nums">
                              {ev.source} · {ev.reliability} · {ev.timestamp.slice(11, 16)} UTC
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={busy || selectedSession.status !== 'active'}
                            onClick={() => onInspectEvidence(selectedSession.id, ev.id)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                              inspected
                                ? 'border-emerald-800/60 bg-emerald-950/30 text-emerald-300'
                                : 'border-[#1E293B] bg-[#0F1623] hover:bg-[#161F30] text-slate-200'
                            }`}
                          >
                            <Eye className="w-3 h-3" aria-hidden="true" />
                            {inspected ? 'Inspected' : 'Inspect'}
                          </button>
                        </div>
                        {inspected && (
                          <p className="text-xs text-slate-300 bg-[#05070B] border border-[#1E293B] rounded p-2.5 leading-relaxed">
                            {ev.content}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Scenario Members */}
            <div className="border border-[#1E293B] bg-[#0A0E17] rounded-lg p-4 space-y-3">
              <h3 className="text-sm font-semibold text-slate-100">Member Profiles</h3>
              <div className="divide-y divide-[#1E293B]">
                {currentScenario.members.map((m) => (
                  <div key={m.id} className="py-2.5 first:pt-0 last:pb-0 space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-100">
                        {m.displayName} <span className="font-mono text-slate-400">@{m.username}</span>
                      </span>
                      <span className="text-slate-400 tabular-nums">{m.warningsCount} warnings</span>
                    </div>
                    <p className="text-xs text-slate-400">
                      {m.role} · {m.personality}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* Sapphire Command Log */}
            {selectedSession.commandLogs.length > 0 && (
              <div className="border border-[#1E293B] bg-[#0A0E17] rounded-lg p-4 space-y-2.5">
                <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                  <Terminal className="w-4 h-4 text-blue-400" aria-hidden="true" />
                  Sapphire Command Log
                </h3>
                <div className="space-y-2">
                  {selectedSession.commandLogs.map((cmd) => (
                    <div key={cmd.id} className="p-2.5 bg-[#05070B] border border-[#1E293B] rounded text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <code className="text-blue-300">{cmd.rawInput}</code>
                        <span className={cmd.authorized && cmd.syntaxValid ? 'text-emerald-400' : 'text-red-400'}>
                          {cmd.authorized && cmd.syntaxValid ? 'Applied' : 'Rejected'}
                        </span>
                      </div>
                      <p className="text-slate-400">{cmd.outcomeMessage}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Post-Completion Evaluation & Mistake Review */}
      {selectedSession?.status === 'completed' && selectedSession.evaluation && selectedSession.mistakeReview && (
        <div
          className="border border-[#1E293B] bg-[#0A0E17] rounded-lg p-6 space-y-6"
          data-testid="evaluation-report-panel"
        >
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1E293B] pb-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                {selectedSession.evaluation.passed ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-400" aria-hidden="true" />
                ) : (
                  <AlertTriangle className="w-5 h-5 text-amber-400" aria-hidden="true" />
                )}
                <h3 className="text-lg font-semibold text-slate-100">
                  Evaluation & Mistake Review — {selectedSession.evaluation.overallScore}/100 ({selectedSession.evaluation.passed ? 'Pass' : 'Needs Practice'})
                </h3>
              </div>
              <p className="text-sm text-slate-300">{selectedSession.evaluation.summary}</p>
            </div>
            <button
              type="button"
              onClick={() =>
                onStartQuickSession(selectedSession.scenarioId, 'replay', selectedSession.id)
              }
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium border border-[#1E293B] bg-[#0F1623] hover:bg-[#161F30] text-slate-100 rounded-md transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Replay Scenario
            </button>
          </div>

          {/* 10 Dimension Scores */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {[
              ['Decision-Making', selectedSession.evaluation.dimensions.decisionMaking],
              ['Fairness', selectedSession.evaluation.dimensions.fairness],
              ['Communication', selectedSession.evaluation.dimensions.communication],
              ['Evidence Handling', selectedSession.evaluation.dimensions.evidenceHandling],
              ['Permissions', selectedSession.evaluation.dimensions.permissionUnderstanding],
              ['Command Accuracy', selectedSession.evaluation.dimensions.commandAccuracy],
              ['Proportionality', selectedSession.evaluation.dimensions.proportionality],
              ['Professionalism', selectedSession.evaluation.dimensions.professionalism],
              ['Conflict Mgmt', selectedSession.evaluation.dimensions.conflictManagement],
              ['Escalation', selectedSession.evaluation.dimensions.escalationJudgement],
            ].map(([label, val]) => (
              <div key={String(label)} className="p-3 bg-[#05070B] border border-[#1E293B] rounded-md">
                <p className="text-xs text-slate-400">{label}</p>
                <p className="text-lg font-semibold font-mono text-slate-100 mt-1 tabular-nums">
                  {val}
                </p>
              </div>
            ))}
          </div>

          {/* Detailed Mistake Review Breakdown */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
            <div className="space-y-3">
              <h4 className="text-sm font-semibold text-emerald-400">What You Did Correctly</h4>
              <ul className="space-y-1.5 text-sm text-slate-300 list-disc pl-5">
                {selectedSession.mistakeReview.didCorrectly.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>

              <h4 className="text-sm font-semibold text-amber-400 pt-2">Overlooked Factors</h4>
              <ul className="space-y-1.5 text-sm text-slate-300 list-disc pl-5">
                {selectedSession.mistakeReview.overlooked.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            </div>

            <div className="space-y-3">
              <h4 className="text-sm font-semibold text-red-400 flex items-center gap-1.5">
                <ShieldAlert className="w-4 h-4" aria-hidden="true" />
                Mistakes & Risky Decisions
              </h4>
              {selectedSession.mistakeReview.didIncorrectly.length === 0 &&
              selectedSession.mistakeReview.problematicDecisions.length === 0 ? (
                <p className="text-sm text-slate-400">No major procedural errors detected.</p>
              ) : (
                <ul className="space-y-1.5 text-sm text-slate-300 list-disc pl-5">
                  {[
                    ...selectedSession.mistakeReview.didIncorrectly,
                    ...selectedSession.mistakeReview.problematicDecisions,
                  ].map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              )}

              <div className="p-3.5 bg-[#05070B] border border-[#1E293B] rounded-md space-y-1.5">
                <p className="text-xs font-semibold text-blue-300">Recommended Approach</p>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {selectedSession.mistakeReview.betterApproach}
                </p>
                <p className="text-xs text-slate-400 pt-1">
                  Next Practice Focus: <span className="text-slate-200">{selectedSession.mistakeReview.nextPracticeFocus}</span>
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
