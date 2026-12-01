import React, { useEffect, useState } from 'react';
import { Award, Lock, RotateCcw, ShieldCheck } from 'lucide-react';
import { api } from '../api/client';
import type {
  DifficultyLevel,
  PrivateTrainingReport,
  StaffMember,
  TrainingCertificate,
} from '../core/types';

interface Props {
  activeUser: StaffMember;
  staffRoster: StaffMember[];
  certificates: TrainingCertificate[];
  onIssueCertificate: (payload: {
    traineeId: string;
    milestone: string;
    difficulty: DifficultyLevel;
  }) => Promise<void>;
  onReplaySession: (scenarioId: string, parentSessionId: string) => Promise<void>;
}

export const ReportsProgressView: React.FC<Props> = ({
  activeUser,
  staffRoster,
  certificates,
  onIssueCertificate,
  onReplaySession,
}) => {
  const isInstructor = activeUser.isInstructor || activeUser.isOwner;
  const [selectedStaffId, setSelectedStaffId] = useState(activeUser.id);
  const [report, setReport] = useState<PrivateTrainingReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Certificate issuer state (instructors only)
  const [certMilestone, setCertMilestone] = useState('Moderation Foundations & Proportional Action');
  const [certDifficulty, setCertDifficulty] = useState<DifficultyLevel>('Intermediate');

  useEffect(() => {
    if (!isInstructor) {
      setSelectedStaffId(activeUser.id);
    }
  }, [activeUser.id, isInstructor]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setErrorMsg(null);
    api
      .getPrivateReport(selectedStaffId)
      .then((data) => {
        if (!cancelled) setReport(data);
      })
      .catch((err) => {
        if (!cancelled) setErrorMsg((err as Error).message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedStaffId, activeUser.id]);

  const handleCertSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!certMilestone.trim()) return;
    await onIssueCertificate({
      traineeId: selectedStaffId,
      milestone: certMilestone.trim(),
      difficulty: certDifficulty,
    });
    setCertMilestone('');
  };

  const visibleCerts = certificates.filter(
    (c) => c.traineeId === selectedStaffId || (isInstructor && selectedStaffId === activeUser.id)
  );

  return (
    <div className="space-y-6">
      {/* Privacy & Trainee Selector Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border border-[#1E293B] bg-[#0A0E17] p-4 rounded-lg">
        <div className="flex items-center gap-2.5 text-xs text-slate-300">
          <Lock className="w-4 h-4 text-blue-400" aria-hidden="true" />
          <span>
            Private Training Reports (#training-reports) are strictly restricted to the individual trainee and authorized Academy instructors.
          </span>
        </div>

        {isInstructor ? (
          <div className="flex items-center gap-2">
            <label htmlFor="report-trainee-select" className="text-xs text-slate-400">
              Inspect Trainee Report
            </label>
            <select
              id="report-trainee-select"
              value={selectedStaffId}
              onChange={(e) => setSelectedStaffId(e.target.value)}
              className="bg-[#0F1623] border border-[#1E293B] rounded-md px-3 py-1.5 text-xs text-slate-100"
            >
              {staffRoster.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.username} ({s.rank})
                </option>
              ))}
            </select>
          </div>
        ) : (
          <span className="text-xs text-slate-400">
            Viewing Personal Report: <strong className="text-slate-200">{activeUser.username}</strong>
          </span>
        )}
      </div>

      {loading && (
        <div className="border border-[#1E293B] bg-[#0A0E17] rounded-lg p-8 text-sm text-slate-400">
          Loading private training report...
        </div>
      )}

      {errorMsg && (
        <div role="alert" className="border border-red-900/60 bg-red-950/30 text-red-200 p-4 rounded-lg text-sm">
          {errorMsg}
        </div>
      )}

      {report && !loading && (
        <>
          {/* 4-column Summary Metrics */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="border border-[#1E293B] bg-[#0A0E17] rounded-lg p-4">
              <p className="text-xs text-slate-400">Average Performance</p>
              <p className="text-2xl font-semibold font-mono text-slate-100 mt-1 tabular-nums">
                {report.averagePerformance}/100
              </p>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                {report.completedScenarios.length} completed scenario(s)
              </p>
            </div>
            <div className="border border-[#1E293B] bg-[#0A0E17] rounded-lg p-4">
              <p className="text-xs text-slate-400">Sapphire Command Accuracy</p>
              <p className="text-2xl font-semibold font-mono text-slate-100 mt-1 tabular-nums">
                {report.commandAccuracy}%
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Rank: {report.trainee.rank}
              </p>
            </div>
            <div className="border border-[#1E293B] bg-[#0A0E17] rounded-lg p-4">
              <p className="text-xs text-slate-400">Adaptive Difficulty</p>
              <p className="text-2xl font-semibold text-blue-300 mt-1">
                {report.recommendedNextDifficulty}
              </p>
              <p className="text-xs text-slate-500 mt-1 truncate" title={report.recommendedFocusArea}>
                {report.recommendedFocusArea}
              </p>
            </div>
            <div className="border border-[#1E293B] bg-[#0A0E17] rounded-lg p-4">
              <p className="text-xs text-slate-400">Promotion Readiness</p>
              <p className="text-lg font-semibold text-slate-100 mt-1">
                {report.promotionReadiness.readinessStatus}
              </p>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                Target: {report.promotionReadiness.targetRank} ({report.promotionReadiness.readinessScore}/100)
              </p>
            </div>
          </div>

          {/* Strengths, Weaknesses, Repeated Mistakes & Promotion Readiness */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 border border-[#1E293B] bg-[#0A0E17] rounded-lg p-5 space-y-5">
              <h2 className="text-base font-semibold text-slate-100">
                Performance Diagnostics — {report.trainee.username}
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-emerald-400">Observed Strengths</h3>
                  <ul className="space-y-1.5 text-xs text-slate-300 list-disc pl-4">
                    {report.strengths.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                </div>
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-amber-400">Development Areas</h3>
                  <ul className="space-y-1.5 text-xs text-slate-300 list-disc pl-4">
                    {report.weaknesses.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="pt-4 border-t border-[#1E293B] space-y-2">
                <h3 className="text-xs font-semibold text-red-400">Repeated Mistake Patterns</h3>
                {report.repeatedMistakes.length === 0 ? (
                  <p className="text-xs text-slate-400">No recurring mistake patterns detected.</p>
                ) : (
                  <ul className="space-y-1 text-xs text-slate-300 list-disc pl-4">
                    {report.repeatedMistakes.map((m, i) => (
                      <li key={i}>{m}</li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="pt-4 border-t border-[#1E293B] space-y-2">
                <h3 className="text-xs font-semibold text-slate-200">Difficulty Breakdown</h3>
                <div className="grid grid-cols-4 gap-2">
                  {(['Beginner', 'Intermediate', 'Advanced', 'Expert'] as DifficultyLevel[]).map((d) => (
                    <div key={d} className="p-2.5 bg-[#05070B] border border-[#1E293B] rounded text-xs">
                      <p className="text-slate-400">{d}</p>
                      <p className="font-mono text-slate-100 mt-1 tabular-nums">
                        {report.difficultyBreakdown[d].count} · {report.difficultyBreakdown[d].avgScore} avg
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Promotion Readiness Advisory */}
            <div className="lg:col-span-5 border border-[#1E293B] bg-[#0A0E17] rounded-lg p-5 space-y-4">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-blue-400" aria-hidden="true" />
                <h2 className="text-base font-semibold text-slate-100">
                  Promotion Readiness ({report.promotionReadiness.targetRank})
                </h2>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                {report.promotionReadiness.advisoryNote}
              </p>

              <div className="grid grid-cols-2 gap-2.5">
                {[
                  ['Practical Scenarios', report.promotionReadiness.criteriaScores.practicalScenarios],
                  ['Command Knowledge', report.promotionReadiness.criteriaScores.commandKnowledge],
                  ['Decision-Making', report.promotionReadiness.criteriaScores.decisionMaking],
                  ['Communication', report.promotionReadiness.criteriaScores.communication],
                  ['Fairness', report.promotionReadiness.criteriaScores.fairness],
                  ['Escalation Judgement', report.promotionReadiness.criteriaScores.escalationJudgement],
                ].map(([label, val]) => (
                  <div key={String(label)} className="p-2.5 bg-[#05070B] border border-[#1E293B] rounded">
                    <p className="text-[11px] text-slate-400">{label}</p>
                    <p className="text-sm font-semibold font-mono text-slate-100 tabular-nums">{val}/100</p>
                  </div>
                ))}
              </div>

              <div className="p-3 bg-[#05070B] border border-[#1E293B] rounded text-xs text-slate-400">
                {report.promotionReadiness.ownerNotice}
              </div>
            </div>
          </div>

          {/* Completed Scenario History + Replay */}
          <div className="border border-[#1E293B] bg-[#0A0E17] rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#1E293B]">
              <h2 className="text-sm font-semibold text-slate-100">Completed Training History & Replays</h2>
            </div>
            {report.completedScenarios.length === 0 ? (
              <p className="p-6 text-sm text-slate-400">No completed scenarios recorded yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#1E293B] text-xs text-slate-400 bg-[#070B12]">
                      <th className="py-2.5 px-4 font-medium">Scenario</th>
                      <th className="py-2.5 px-4 font-medium">Difficulty</th>
                      <th className="py-2.5 px-4 font-medium">Mode</th>
                      <th className="py-2.5 px-4 font-medium text-right">Score</th>
                      <th className="py-2.5 px-4 font-medium">Outcome</th>
                      <th className="py-2.5 px-4 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#1E293B] text-xs">
                    {report.completedScenarios.map((cs) => (
                      <tr key={cs.sessionId} className="hover:bg-[#0F1623]">
                        <td className="py-3 px-4 font-medium text-slate-200">{cs.scenarioTitle}</td>
                        <td className="py-3 px-4 text-slate-400">{cs.difficulty}</td>
                        <td className="py-3 px-4 text-slate-400">{cs.mode}</td>
                        <td className="py-3 px-4 text-right font-mono text-slate-100 tabular-nums">{cs.score}</td>
                        <td className={`py-3 px-4 ${cs.passed ? 'text-emerald-400' : 'text-amber-400'}`}>
                          {cs.passed ? 'Pass' : 'Needs Practice'}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => onReplaySession(cs.sessionId, cs.sessionId)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 border border-[#1E293B] bg-[#05070B] hover:bg-[#161F30] text-slate-200 rounded"
                          >
                            <RotateCcw className="w-3 h-3" aria-hidden="true" />
                            Replay
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Training Certificates */}
          <div className="border border-[#1E293B] bg-[#0A0E17] rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Award className="w-4 h-4 text-blue-400" aria-hidden="true" />
                <h2 className="text-sm font-semibold text-slate-100">Training Certificates</h2>
              </div>
              <span className="text-xs text-slate-400">
                Milestone achievements only — not proof of automatic promotion.
              </span>
            </div>

            {isInstructor && (
              <form onSubmit={handleCertSubmit} className="flex flex-wrap items-center gap-2 pt-1">
                <label htmlFor="cert-milestone" className="sr-only">
                  Certificate milestone title
                </label>
                <input
                  id="cert-milestone"
                  type="text"
                  value={certMilestone}
                  onChange={(e) => setCertMilestone(e.target.value)}
                  placeholder="Training milestone title..."
                  className="flex-1 min-w-[220px] bg-[#05070B] border border-[#1E293B] rounded-md px-3 py-1.5 text-xs text-slate-100"
                />
                <select
                  aria-label="Certificate difficulty level"
                  value={certDifficulty}
                  onChange={(e) => setCertDifficulty(e.target.value as DifficultyLevel)}
                  className="bg-[#05070B] border border-[#1E293B] rounded-md px-2.5 py-1.5 text-xs text-slate-100"
                >
                  <option value="Beginner">Beginner</option>
                  <option value="Intermediate">Intermediate</option>
                  <option value="Advanced">Advanced</option>
                  <option value="Expert">Expert</option>
                </select>
                <button
                  type="submit"
                  className="px-3.5 py-1.5 text-xs font-medium bg-blue-600 hover:bg-blue-500 text-white rounded-md"
                >
                  Issue Certificate
                </button>
              </form>
            )}

            {visibleCerts.length === 0 ? (
              <p className="text-xs text-slate-400">No training certificates issued yet.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {visibleCerts.map((cert) => (
                  <div
                    key={cert.id}
                    className="p-4 bg-[#05070B] border border-[#1E293B] rounded-md flex items-start gap-3"
                  >
                    <img
                      src="/src/assets/images/academy_crest_1796132949478.jpg"
                      alt="Midnight Academy crest"
                      referrerPolicy="no-referrer"
                      className="w-11 h-11 rounded object-cover border border-[#1E293B] shrink-0"
                    />
                    <div className="space-y-1">
                      <p className="text-xs text-blue-300 font-medium">
                        {cert.academyName} · {cert.difficulty}
                      </p>
                      <h3 className="text-sm font-semibold text-slate-100">{cert.milestone}</h3>
                      <p className="text-xs text-slate-400 tabular-nums">
                        Awarded to {cert.traineeUsername} · {cert.issuedAt.slice(0, 10)} · Issued by {cert.issuedBy}
                      </p>
                      <p className="text-[11px] text-slate-500">{cert.disclaimer}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};
