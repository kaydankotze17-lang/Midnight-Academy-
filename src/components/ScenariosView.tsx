import React, { useState } from 'react';
import { BookOpen, Edit3, Play, Plus, Search, Trash2, Users } from 'lucide-react';
import type {
  DifficultyLevel,
  Scenario,
  ScenarioCategory,
  StaffMember,
  StaffRank,
} from '../core/types';

interface Props {
  activeUser: StaffMember;
  scenarios: Scenario[];
  staffRoster: StaffMember[];
  onStartSession: (payload: {
    scenarioId: string;
    mode: 'solo' | 'team' | 'assessment';
    teamParticipants?: Array<{ staffId: string; username: string; assignedRole: string }>;
  }) => Promise<void>;
  onCreateScenario: (payload: Partial<Scenario>) => Promise<void>;
  onUpdateScenario: (id: string, patch: Partial<Scenario>) => Promise<void>;
  onDeleteScenario: (id: string) => Promise<void>;
}

const DIFFICULTIES: Array<'All' | DifficultyLevel> = [
  'All',
  'Beginner',
  'Intermediate',
  'Advanced',
  'Expert',
];

const CATEGORIES: ScenarioCategory[] = [
  'Harassment',
  'Bullying',
  'Spam & Flooding',
  'Discord Raids',
  'Inappropriate Jokes',
  'Member Arguments',
  'False Reports',
  'Conflicting Evidence',
  'Staff Misconduct',
  'Abuse of Permissions',
  'Privacy Violations',
  'Moderator Disagreements',
  'Appeals',
  'Staff Manipulation',
  'Repeated Rule-Breaking',
  'Friend Protection',
  'Investigation',
  'Escalation',
];

export const ScenariosView: React.FC<Props> = ({
  activeUser,
  scenarios,
  staffRoster,
  onStartSession,
  onCreateScenario,
  onUpdateScenario,
  onDeleteScenario,
}) => {
  const [diffFilter, setDiffFilter] = useState<'All' | DifficultyLevel>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [showCreator, setShowCreator] = useState(false);
  const [editingScenario, setEditingScenario] = useState<Scenario | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [teamModalScenario, setTeamModalScenario] = useState<Scenario | null>(null);
  const [teamSelection, setTeamSelection] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Scenario Creator form state
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<ScenarioCategory>('Harassment');
  const [difficulty, setDifficulty] = useState<DifficultyLevel>('Intermediate');
  const [recommendedRank, setRecommendedRank] = useState<StaffRank>('Trial Moderator');
  const [status, setStatus] = useState<'draft' | 'published'>('draft');
  const [cooldown, setCooldown] = useState(5);
  const [context, setContext] = useState('');
  const [memberUsername, setMemberUsername] = useState('scenario_member_1');
  const [memberDisplay, setMemberDisplay] = useState('Scenario Member');
  const [openingLine, setOpeningLine] = useState('');
  const [evidenceTitle, setEvidenceTitle] = useState('');
  const [evidenceContent, setEvidenceContent] = useState('');
  const [expectedApproach, setExpectedApproach] = useState('');

  const isInstructor = activeUser.isInstructor || activeUser.isOwner;

  const filtered = scenarios.filter((s) => {
    const matchDiff = diffFilter === 'All' || s.difficulty === diffFilter;
    const q = searchQuery.trim().toLowerCase();
    const matchQuery =
      !q ||
      s.title.toLowerCase().includes(q) ||
      s.category.toLowerCase().includes(q) ||
      s.summary.toLowerCase().includes(q);
    return matchDiff && matchQuery;
  });

  const openNewCreator = () => {
    setEditingScenario(null);
    setTitle('');
    setCategory('Harassment');
    setDifficulty('Intermediate');
    setRecommendedRank('Trial Moderator');
    setStatus('draft');
    setCooldown(5);
    setContext('');
    setMemberUsername('scenario_member_1');
    setMemberDisplay('Scenario Member');
    setOpeningLine('');
    setEvidenceTitle('');
    setEvidenceContent('');
    setExpectedApproach('');
    setShowCreator(true);
    setErrorMsg(null);
  };

  const openEditCreator = (s: Scenario) => {
    setEditingScenario(s);
    setTitle(s.title);
    setCategory(s.category);
    setDifficulty(s.difficulty);
    setRecommendedRank(s.recommendedRank);
    setStatus(s.status);
    setCooldown(s.commandCooldownSeconds);
    setContext(s.situationContext);
    setMemberUsername(s.members[0]?.username ?? 'scenario_member_1');
    setMemberDisplay(s.members[0]?.displayName ?? 'Scenario Member');
    setOpeningLine(s.initialMessages[0]?.content ?? '');
    setEvidenceTitle(s.evidence[0]?.title ?? '');
    setEvidenceContent(s.evidence[0]?.content ?? '');
    setExpectedApproach(s.criteria.expectedApproach);
    setShowCreator(true);
    setErrorMsg(null);
  };

  const handleSaveScenario = async (e: React.FormEvent, saveAsStatus: 'draft' | 'published') => {
    e.preventDefault();
    if (!title.trim() || !context.trim()) {
      setErrorMsg('Scenario title and situation context are required.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const memId = editingScenario?.members[0]?.id ?? 'mem_custom_1';
      const payload: Partial<Scenario> = {
        title: title.trim(),
        summary: context.trim().slice(0, 160),
        situationContext: context.trim(),
        category,
        difficulty,
        recommendedRank,
        status: saveAsStatus,
        commandCooldownSeconds: Number(cooldown),
        members: [
          {
            id: memId,
            username: memberUsername.trim() || 'scenario_member_1',
            displayName: memberDisplay.trim() || 'Scenario Member',
            role: 'Member',
            personality: 'Scenario participant',
            communicationStyle: 'Conversational',
            behaviorPattern: 'Responds to moderator approach',
            history: ['Scenario training record'],
            disposition: 'difficult',
            warningsCount: 0,
          },
        ],
        initialMessages: [
          {
            id: editingScenario?.initialMessages[0]?.id ?? 'init_custom_1',
            authorId: memId,
            authorName: memberDisplay.trim() || 'Scenario Member',
            authorHandle: memberUsername.trim() || 'scenario_member_1',
            authorRole: 'Member',
            content: openingLine.trim() || context.trim(),
            timestamp: new Date().toISOString(),
            channel: '#scenario-room',
          },
        ],
        evidence:
          evidenceTitle.trim() && evidenceContent.trim()
            ? [
                {
                  id: editingScenario?.evidence[0]?.id ?? 'ev_custom_1',
                  type: 'message_record',
                  title: evidenceTitle.trim(),
                  timestamp: new Date().toISOString(),
                  source: 'Academy Log Simulation',
                  content: evidenceContent.trim(),
                  reliability: 'verified',
                },
              ]
            : editingScenario?.evidence ?? [],
        criteria: {
          expectedApproach:
            expectedApproach.trim() || 'Investigate context, communicate calmly, and keep actions proportional.',
          requiresEvidenceCheck: Boolean(evidenceTitle.trim()),
          minimumEvidenceToInspect: evidenceTitle.trim() ? 1 : 0,
          proportionalActions: ['warn', 'deescalate'],
          disproportionateActions: ['ban'],
          keyInvestigationPoints: [],
          escalationRequired: false,
          mistakePatterns: [],
        },
      };

      if (editingScenario) {
        await onUpdateScenario(editingScenario.id, payload);
      } else {
        await onCreateScenario(payload);
      }
      setShowCreator(false);
    } catch (err) {
      setErrorMsg((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const handleLaunchTeam = async () => {
    if (!teamModalScenario) return;
    const selected = staffRoster
      .filter((s) => teamSelection[s.id])
      .map((s) => ({
        staffId: s.id,
        username: s.username,
        assignedRole: teamSelection[s.id],
      }));
    if (selected.length === 0) {
      selected.push({
        staffId: activeUser.id,
        username: activeUser.username,
        assignedRole: 'Lead Moderator',
      });
    }
    setBusy(true);
    try {
      await onStartSession({
        scenarioId: teamModalScenario.id,
        mode: 'team',
        teamParticipants: selected,
      });
      setTeamModalScenario(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Filter & Actions Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border border-[#1E293B] bg-[#0A0E17] p-4 rounded-lg">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-[#05070B] border border-[#1E293B] rounded-md">
            {DIFFICULTIES.map((diff) => (
              <button
                key={diff}
                type="button"
                onClick={() => setDiffFilter(diff)}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  diffFilter === diff
                    ? 'bg-[#161F30] text-blue-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {diff}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <label htmlFor="scenario-search" className="sr-only">
              Search scenarios
            </label>
            <input
              id="scenario-search"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter by title or category..."
              className="bg-[#05070B] border border-[#1E293B] rounded-md pl-8 pr-3 py-1.5 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        {isInstructor && (
          <button
            type="button"
            onClick={openNewCreator}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            Create Scenario
          </button>
        )}
      </div>

      {errorMsg && (
        <div role="alert" className="border border-red-900/60 bg-red-950/30 text-red-200 px-4 py-3 rounded-lg text-sm">
          {errorMsg}
        </div>
      )}

      {/* Instructor Scenario Creator Form */}
      {showCreator && isInstructor && (
        <form
          onSubmit={(e) => handleSaveScenario(e, status)}
          className="border border-[#1E293B] bg-[#0A0E17] rounded-lg p-6 space-y-5"
        >
          <div className="flex items-center justify-between border-b border-[#1E293B] pb-3">
            <h2 className="text-base font-semibold text-slate-100">
              {editingScenario ? `Edit Scenario: ${editingScenario.title}` : 'Instructor Scenario Creator'}
            </h2>
            <button
              type="button"
              onClick={() => setShowCreator(false)}
              className="text-xs text-slate-400 hover:text-slate-200"
            >
              Cancel
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="scen-title" className="text-xs font-medium text-slate-300">
                Scenario Title
              </label>
              <input
                id="scen-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Late-Night Raid & Conflicting Reports"
                className="w-full bg-[#05070B] border border-[#1E293B] rounded-md px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-blue-500"
              />
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="space-y-1.5">
                <label htmlFor="scen-cat" className="text-xs font-medium text-slate-300">
                  Category
                </label>
                <select
                  id="scen-cat"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as ScenarioCategory)}
                  className="w-full bg-[#05070B] border border-[#1E293B] rounded-md px-2.5 py-2 text-xs text-slate-100"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="scen-diff" className="text-xs font-medium text-slate-300">
                  Difficulty
                </label>
                <select
                  id="scen-diff"
                  value={difficulty}
                  onChange={(e) => setDifficulty(e.target.value as DifficultyLevel)}
                  className="w-full bg-[#05070B] border border-[#1E293B] rounded-md px-2.5 py-2 text-xs text-slate-100"
                >
                  {(['Beginner', 'Intermediate', 'Advanced', 'Expert'] as DifficultyLevel[]).map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="scen-cooldown" className="text-xs font-medium text-slate-300">
                  Cooldown (s)
                </label>
                <input
                  id="scen-cooldown"
                  type="number"
                  min={0}
                  max={120}
                  value={cooldown}
                  onChange={(e) => setCooldown(Number(e.target.value))}
                  className="w-full bg-[#05070B] border border-[#1E293B] rounded-md px-2.5 py-2 text-xs font-mono text-slate-100 tabular-nums"
                />
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="scen-context" className="text-xs font-medium text-slate-300">
              Situation Context
            </label>
            <textarea
              id="scen-context"
              required
              rows={2}
              value={context}
              onChange={(e) => setContext(e.target.value)}
              placeholder="Describe the situation and what trainees observe when entering #scenario-room..."
              className="w-full bg-[#05070B] border border-[#1E293B] rounded-md px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="scen-mem-user" className="text-xs font-medium text-slate-300">
                Member Username
              </label>
              <input
                id="scen-mem-user"
                type="text"
                value={memberUsername}
                onChange={(e) => setMemberUsername(e.target.value)}
                className="w-full bg-[#05070B] border border-[#1E293B] rounded-md px-3 py-2 text-xs font-mono text-slate-100"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="scen-mem-disp" className="text-xs font-medium text-slate-300">
                Member Display Name
              </label>
              <input
                id="scen-mem-disp"
                type="text"
                value={memberDisplay}
                onChange={(e) => setMemberDisplay(e.target.value)}
                className="w-full bg-[#05070B] border border-[#1E293B] rounded-md px-3 py-2 text-xs text-slate-100"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="scen-rank" className="text-xs font-medium text-slate-300">
                Recommended Rank
              </label>
              <select
                id="scen-rank"
                value={recommendedRank}
                onChange={(e) => setRecommendedRank(e.target.value as StaffRank)}
                className="w-full bg-[#05070B] border border-[#1E293B] rounded-md px-3 py-2 text-xs text-slate-100"
              >
                <option value="Trial Moderator">Trial Moderator</option>
                <option value="Moderator">Moderator</option>
                <option value="Chief Moderator">Chief Moderator</option>
                <option value="Executive Admin">Executive Admin</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="scen-opening" className="text-xs font-medium text-slate-300">
                Opening Member Message
              </label>
              <input
                id="scen-opening"
                type="text"
                value={openingLine}
                onChange={(e) => setOpeningLine(e.target.value)}
                placeholder="First message posted in #scenario-room..."
                className="w-full bg-[#05070B] border border-[#1E293B] rounded-md px-3 py-2 text-sm text-slate-100"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="scen-approach" className="text-xs font-medium text-slate-300">
                Evaluation Expected Approach (hidden from trainees)
              </label>
              <input
                id="scen-approach"
                type="text"
                value={expectedApproach}
                onChange={(e) => setExpectedApproach(e.target.value)}
                placeholder="Describe ideal moderator judgement..."
                className="w-full bg-[#05070B] border border-[#1E293B] rounded-md px-3 py-2 text-sm text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="scen-ev-title" className="text-xs font-medium text-slate-300">
                Evidence Record Title (Optional)
              </label>
              <input
                id="scen-ev-title"
                type="text"
                value={evidenceTitle}
                onChange={(e) => setEvidenceTitle(e.target.value)}
                placeholder="e.g. Deleted Message Record"
                className="w-full bg-[#05070B] border border-[#1E293B] rounded-md px-3 py-2 text-xs text-slate-100"
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="scen-ev-content" className="text-xs font-medium text-slate-300">
                Evidence Record Content
              </label>
              <input
                id="scen-ev-content"
                type="text"
                value={evidenceContent}
                onChange={(e) => setEvidenceContent(e.target.value)}
                placeholder="Details revealed when trainee clicks Inspect..."
                className="w-full bg-[#05070B] border border-[#1E293B] rounded-md px-3 py-2 text-xs text-slate-100"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 pt-2 border-t border-[#1E293B]">
            <button
              type="button"
              disabled={busy}
              onClick={(e) => handleSaveScenario(e, 'draft')}
              className="px-4 py-2 text-xs font-medium border border-[#1E293B] bg-[#0F1623] hover:bg-[#161F30] text-slate-200 rounded-md"
            >
              Save Draft
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={(e) => handleSaveScenario(e, 'published')}
              className="px-4 py-2 text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white rounded-md"
            >
              Publish Scenario
            </button>
          </div>
        </form>
      )}

      {/* Team Simulation Setup Panel */}
      {teamModalScenario && (
        <div className="border border-blue-900/60 bg-[#0A0E17] rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-100">
              Configure Team Simulation — {teamModalScenario.title}
            </h3>
            <button
              type="button"
              onClick={() => setTeamModalScenario(null)}
              className="text-xs text-slate-400 hover:text-slate-200"
            >
              Close
            </button>
          </div>
          <p className="text-xs text-slate-400">
            Assign roles to staff members participating together. All participants can discuss in #staff-discussion while the lead executes final actions.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {staffRoster.map((member) => (
              <div
                key={member.id}
                className="flex items-center justify-between gap-2 p-2.5 bg-[#05070B] border border-[#1E293B] rounded-md"
              >
                <span className="text-xs text-slate-200">
                  {member.username} ({member.rank})
                </span>
                <select
                  aria-label={`Assign team role for ${member.username}`}
                  value={teamSelection[member.id] ?? ''}
                  onChange={(e) =>
                    setTeamSelection((prev) => ({ ...prev, [member.id]: e.target.value }))
                  }
                  className="bg-[#0F1623] border border-[#1E293B] rounded px-2 py-1 text-xs text-slate-200"
                >
                  <option value="">Not Assigned</option>
                  <option value="Lead Moderator">Lead Moderator</option>
                  <option value="Evidence Investigator">Evidence Investigator</option>
                  <option value="Member Liaison">Member Liaison</option>
                  <option value="Observer">Observer</option>
                </select>
              </div>
            ))}
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              disabled={busy}
              onClick={handleLaunchTeam}
              className="px-4 py-2 text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white rounded-md"
            >
              Start Team Session
            </button>
          </div>
        </div>
      )}

      {/* Scenarios List */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4" data-testid="scenario-library-grid">
        {filtered.length === 0 ? (
          <div className="md:col-span-2 border border-[#1E293B] bg-[#0A0E17] rounded-lg p-8 text-center text-sm text-slate-400">
            No training scenarios match your filter.
          </div>
        ) : (
          filtered.map((scen) => (
            <div
              key={scen.id}
              className="border border-[#1E293B] bg-[#0A0E17] rounded-lg p-5 flex flex-col justify-between gap-4"
            >
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-xs text-slate-400 tabular-nums">
                      {scen.difficulty} · {scen.category} · {scen.recommendedRank}
                      {scen.status === 'draft' ? ' · Draft' : ''}
                    </p>
                    <h3 className="text-base font-semibold text-slate-100 mt-1">{scen.title}</h3>
                  </div>
                </div>
                <p className="text-sm text-slate-400 leading-relaxed">{scen.summary}</p>
                <p className="text-xs text-slate-500 tabular-nums">
                  {scen.members.length} member(s) · {scen.evidence.length} evidence item(s) · {scen.commandCooldownSeconds}s cooldown
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#1E293B]">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onStartSession({ scenarioId: scen.id, mode: 'solo' })}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    <Play className="w-3 h-3" aria-hidden="true" />
                    Train
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onStartSession({ scenarioId: scen.id, mode: 'assessment' })}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[#1E293B] bg-[#0F1623] hover:bg-[#161F30] text-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    <BookOpen className="w-3 h-3" aria-hidden="true" />
                    Assess
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setTeamModalScenario(scen)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-[#1E293B] bg-[#0F1623] hover:bg-[#161F30] text-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    <Users className="w-3 h-3" aria-hidden="true" />
                    Team
                  </button>
                </div>

                {isInstructor && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      aria-label={`Edit scenario '${scen.title}'`}
                      onClick={() => openEditCreator(scen)}
                      className="p-1.5 text-slate-400 hover:text-slate-100 border border-[#1E293B] rounded-md"
                    >
                      <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                    {confirmDeleteId === scen.id ? (
                      <button
                        type="button"
                        onClick={async () => {
                          await onDeleteScenario(scen.id);
                          setConfirmDeleteId(null);
                        }}
                        className="px-2 py-1 text-xs bg-red-600 hover:bg-red-500 text-white rounded-md"
                      >
                        Confirm
                      </button>
                    ) : (
                      <button
                        type="button"
                        aria-label={`Delete scenario '${scen.title}'`}
                        onClick={() => setConfirmDeleteId(scen.id)}
                        className="p-1.5 text-slate-400 hover:text-red-400 border border-[#1E293B] rounded-md"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
