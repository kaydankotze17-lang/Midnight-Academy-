export type StaffRank =
  | 'Trial Moderator'
  | 'Moderator'
  | 'Chief Moderator'
  | 'Executive Admin';

export type DifficultyLevel = 'Beginner' | 'Intermediate' | 'Advanced' | 'Expert';

export type ScenarioCategory =
  | 'Harassment'
  | 'Bullying'
  | 'Spam & Flooding'
  | 'Discord Raids'
  | 'Inappropriate Jokes'
  | 'Member Arguments'
  | 'False Reports'
  | 'Conflicting Evidence'
  | 'Staff Misconduct'
  | 'Abuse of Permissions'
  | 'Privacy Violations'
  | 'Moderator Disagreements'
  | 'Appeals'
  | 'Staff Manipulation'
  | 'Repeated Rule-Breaking'
  | 'Friend Protection'
  | 'Investigation'
  | 'Escalation';

export type SapphirePrefix = '.' | '*' | '!';
export type SapphireCommandName = 'warn' | 'mute' | 'kick' | 'ban';

export interface FictionalMember {
  id: string;
  username: string;
  displayName: string;
  role: string;
  personality: string;
  communicationStyle: string;
  behaviorPattern: string;
  history: string[];
  disposition: 'cooperative' | 'difficult' | 'emotional' | 'misleading' | 'provocative';
  warningsCount: number;
}

export interface EvidenceItem {
  id: string;
  type: 'message_record' | 'deleted_message' | 'edited_message' | 'report_detail' | 'witness_statement' | 'warning_history' | 'screenshot_record';
  title: string;
  timestamp: string;
  source: string;
  content: string;
  reliability: 'verified' | 'unverified' | 'conflicting' | 'incomplete';
  /** Hidden internal note used for evaluation after submission; never shown to trainee before completion */
  evaluationHint?: string;
}

export interface SimulationMessage {
  id: string;
  authorId: string;
  authorName: string;
  authorHandle: string;
  authorRole: string;
  isSystem?: boolean;
  isInstructor?: boolean;
  isTrainee?: boolean;
  isEdited?: boolean;
  originalContent?: string;
  isDeletedRecord?: boolean;
  content: string;
  timestamp: string;
  channel: '#scenario-room' | '#staff-responses' | '#staff-discussion' | '#instructor-room';
}

export interface ScenarioBeat {
  id: string;
  stage: number;
  trigger: 'initial' | 'after_response' | 'on_command' | 'on_investigate' | 'escalation';
  authorId: string;
  content: string;
  isEdited?: boolean;
  originalContent?: string;
  isDeletedRecord?: boolean;
  delayLabel?: string;
}

export interface BranchOutcome {
  id: string;
  conditionType: 'investigated_and_deescalated' | 'proportional_command' | 'excessive_punishment' | 'insufficient_evidence_punish' | 'unauthorized_command' | 'ignored_escalation' | 'escalated_appropriately' | 'free_text_empathy';
  label: string;
  nextStageDelta: number;
  memberReactions: Array<{
    authorId: string;
    content: string;
  }>;
  newEvidenceIds?: string[];
  scoreImpact: Record<string, number>;
}

export interface EvaluationCriteria {
  expectedApproach: string;
  requiresEvidenceCheck: boolean;
  minimumEvidenceToInspect: number;
  recommendedCommand?: SapphireCommandName | 'none' | 'escalate';
  recommendedTargetId?: string;
  proportionalActions: Array<SapphireCommandName | 'none' | 'deescalate' | 'escalate'>;
  disproportionateActions: SapphireCommandName[];
  keyInvestigationPoints: string[];
  escalationRequired: boolean;
  mistakePatterns: Array<{
    id: string;
    trigger: string;
    explanation: string;
    betterApproach: string;
  }>;
}

export interface Scenario {
  id: string;
  title: string;
  summary: string;
  situationContext: string;
  category: ScenarioCategory;
  difficulty: DifficultyLevel;
  recommendedRank: StaffRank;
  status: 'published' | 'draft';
  isTeamSupported: boolean;
  commandCooldownSeconds: number;
  objectives: string[];
  members: FictionalMember[];
  initialMessages: SimulationMessage[];
  evidence: EvidenceItem[];
  beats: ScenarioBeat[];
  branches: BranchOutcome[];
  criteria: EvaluationCriteria;
  createdBy: string;
  updatedAt: string;
}

export interface SapphireParseResult {
  isCommand: boolean;
  validSyntax: boolean;
  prefix?: SapphirePrefix;
  command?: SapphireCommandName;
  targetRaw?: string;
  targetMember?: FictionalMember;
  duration?: string;
  durationMinutes?: number | null;
  reason?: string;
  errors: string[];
  requiredRank?: StaffRank;
  authorizedForRank?: boolean;
  proportionalityNote?: string;
}

export interface EvaluationBreakdown {
  overallScore: number;
  dimensions: {
    decisionMaking: number;
    fairness: number;
    communication: number;
    evidenceHandling: number;
    permissionUnderstanding: number;
    commandAccuracy: number;
    proportionality: number;
    professionalism: number;
    conflictManagement: number;
    escalationJudgement: number;
  };
  summary: string;
  passed: boolean;
  overriddenBy?: string;
  overrideReason?: string;
}

export interface MistakeReview {
  didCorrectly: string[];
  didIncorrectly: string[];
  overlooked: string[];
  problematicDecisions: string[];
  betterApproach: string;
  nextPracticeFocus: string;
}

export interface CommandLogEntry {
  id: string;
  sessionId: string;
  traineeId: string;
  rawInput: string;
  prefix: SapphirePrefix;
  command: SapphireCommandName;
  targetHandle: string;
  duration: string | null;
  reason: string;
  authorized: boolean;
  syntaxValid: boolean;
  proportional: boolean;
  outcomeMessage: string;
  timestamp: string;
}

export interface TrainingSession {
  id: string;
  scenarioId: string;
  scenarioTitle: string;
  difficulty: DifficultyLevel;
  mode: 'solo' | 'team' | 'assessment' | 'replay';
  traineeId: string;
  traineeUsername: string;
  traineeRank: StaffRank;
  teamParticipants?: Array<{
    staffId: string;
    username: string;
    assignedRole: string;
    contributions: number;
  }>;
  leadDecisionMakerId?: string;
  status: 'active' | 'paused' | 'completed' | 'stopped';
  currentStage: number;
  inspectedEvidenceIds: string[];
  messages: SimulationMessage[];
  decisions: Array<{
    id: string;
    authorId: string;
    authorName: string;
    type: 'free_text' | 'sapphire_command' | 'evidence_inspect' | 'escalate' | 'team_note';
    content: string;
    branchTriggered: string;
    timestamp: string;
  }>;
  commandLogs: CommandLogEntry[];
  lastCommandAt?: string;
  evaluation?: EvaluationBreakdown;
  mistakeReview?: MistakeReview;
  instructorNotes: Array<{
    id: string;
    instructorId: string;
    instructorName: string;
    action: string;
    note: string;
    timestamp: string;
  }>;
  parentSessionId?: string;
  startedAt: string;
  completedAt?: string;
}

export interface StaffMember {
  id: string;
  username: string;
  displayName: string;
  rank: StaffRank;
  isInstructor: boolean;
  isOwner: boolean;
  currentDifficulty: DifficultyLevel;
  joinedAt: string;
  totalSessions: number;
  completedSessions: number;
  averageScore: number;
  commandAccuracy: number;
  evidenceCheckRate: number;
  consistencyScore: number;
  improvementDelta: number;
}

export interface PrivateTrainingReport {
  trainee: StaffMember;
  completedScenarios: Array<{
    sessionId: string;
    scenarioTitle: string;
    difficulty: DifficultyLevel;
    score: number;
    passed: boolean;
    completedAt: string;
    mode: string;
  }>;
  difficultyBreakdown: Record<DifficultyLevel, { count: number; avgScore: number }>;
  averagePerformance: number;
  commandAccuracy: number;
  strengths: string[];
  weaknesses: string[];
  repeatedMistakes: string[];
  improvementOverTime: Array<{ date: string; score: number; scenarioTitle: string }>;
  instructorFeedback: Array<{ instructorName: string; note: string; timestamp: string; scenarioTitle: string }>;
  promotionReadiness: PromotionReadiness;
  recommendedNextDifficulty: DifficultyLevel;
  recommendedFocusArea: string;
}

export interface PromotionReadiness {
  currentRank: StaffRank;
  targetRank: StaffRank | 'Executive Council';
  readinessStatus: 'Not Ready' | 'Developing' | 'Ready for Owner Review';
  readinessScore: number;
  criteriaScores: {
    practicalScenarios: number;
    commandKnowledge: number;
    decisionMaking: number;
    communication: number;
    fairness: number;
    escalationJudgement: number;
  };
  advisoryNote: string;
  ownerNotice: string;
}

export interface TrainingScheduleSession {
  id: string;
  title: string;
  scenarioId: string;
  instructorId: string;
  instructorName: string;
  scheduledFor: string;
  durationMinutes: number;
  targetRank: StaffRank;
  status: 'scheduled' | 'completed' | 'cancelled';
  announcedInChannel: string;
  notes: string;
}

export interface AttendanceRecord {
  id: string;
  scheduleId: string;
  staffId: string;
  staffUsername: string;
  status: 'attended' | 'missed' | 'excused' | 'registered';
  recordedAt: string;
  notes?: string;
}

export interface TrainingCertificate {
  id: string;
  traineeId: string;
  traineeUsername: string;
  milestone: string;
  difficulty: DifficultyLevel;
  academyName: 'Midnight Academy';
  issuedAt: string;
  issuedBy: string;
  disclaimer: string;
}

export interface AuditLogEntry {
  id: string;
  actorId: string;
  actorName: string;
  action:
    | 'SCENARIO_START'
    | 'SCENARIO_STOP'
    | 'SCENARIO_PAUSE'
    | 'SCENARIO_RESUME'
    | 'INSTRUCTOR_INTERVENTION'
    | 'EVALUATION_OVERRIDE'
    | 'SCENARIO_CREATE'
    | 'SCENARIO_EDIT'
    | 'SCENARIO_DELETE'
    | 'ASSESSMENT_COMPLETE'
    | 'PROGRESS_RESET'
    | 'PERMISSION_CHANGE'
    | 'SETTINGS_UPDATE'
    | 'REPORT_ACCESS'
    | 'SCHEDULE_CREATE'
    | 'ATTENDANCE_UPDATE'
    | 'CERTIFICATE_ISSUED';
  targetType: string;
  targetId: string;
  details: string;
  timestamp: string;
}

export interface AcademySettings {
  academyName: string;
  leaderboardEnabled: boolean;
  defaultCommandCooldownSeconds: number;
  adaptiveDifficultyEnabled: boolean;
  publicObserverMode: boolean;
  announcementChannel: string;
  scenarioChannel: string;
  restrictedReportChannel: string;
}
