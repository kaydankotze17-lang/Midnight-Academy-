import type { AiMemberReplyInput } from '../core/aiRoleplay';
import type {
  AcademySettings,
  AttendanceRecord,
  AuditLogEntry,
  DifficultyLevel,
  EvaluationBreakdown,
  MistakeReview,
  PrivateTrainingReport,
  Scenario,
  StaffMember,
  StaffRank,
  TrainingCertificate,
  TrainingScheduleSession,
  TrainingSession,
} from '../core/types';

export interface AuthStatusResponse {
  adminPasscodeConfigured: boolean;
  envPasscodeActive: boolean;
  botConfigured: boolean;
  staffDirectory: Array<{
    id: string;
    username: string;
    displayName: string;
    rank: StaffRank;
    isInstructor: boolean;
    isOwner: boolean;
  }>;
}

class AcademyApiClient {
  private token: string | null = null;

  setToken(token: string | null): void {
    this.token = token;
  }

  getToken(): string | null {
    return this.token;
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(init.headers as Record<string, string> | undefined),
    };
    if (this.token) {
      headers.Authorization = `Bearer ${this.token}`;
    }
    const res = await fetch(path, { ...init, headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error((data as { error?: string }).error || `Request failed (${res.status})`);
      (err as Error & { status?: number; payload?: unknown }).status = res.status;
      (err as Error & { status?: number; payload?: unknown }).payload = data;
      throw err;
    }
    return data as T;
  }

  getAuthStatus(): Promise<AuthStatusResponse> {
    return this.request('/api/auth/status');
  }

  bootstrapAdmin(passcode: string, staffId?: string): Promise<{ token: string; staff: StaffMember; elevated: boolean }> {
    return this.request('/api/auth/bootstrap-admin', {
      method: 'POST',
      body: JSON.stringify({ passcode, staffId }),
    });
  }

  createSessionToken(staffId: string, passcode?: string): Promise<{ token: string; staff: StaffMember; elevated: boolean }> {
    return this.request('/api/auth/session', {
      method: 'POST',
      body: JSON.stringify({ staffId, passcode }),
    });
  }

  getAcademyInfo(): Promise<{
    settings: AcademySettings;
    channels: Array<{ name: string; visibility: string; purpose: string }>;
  }> {
    return this.request('/api/academy');
  }

  updateAcademySettings(patch: Partial<AcademySettings>): Promise<AcademySettings> {
    return this.request('/api/academy/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }

  listScenarios(): Promise<Scenario[]> {
    return this.request('/api/scenarios');
  }

  createScenario(payload: Partial<Scenario>): Promise<Scenario> {
    return this.request('/api/scenarios', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  updateScenario(id: string, patch: Partial<Scenario>): Promise<Scenario> {
    return this.request(`/api/scenarios/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }

  deleteScenario(id: string): Promise<{ deleted: boolean }> {
    return this.request(`/api/scenarios/${id}`, { method: 'DELETE' });
  }

  listSessions(): Promise<TrainingSession[]> {
    return this.request('/api/sessions');
  }

  startSession(payload: {
    scenarioId: string;
    mode?: 'solo' | 'team' | 'assessment' | 'replay';
    traineeId?: string;
    teamParticipants?: Array<{ staffId: string; username: string; assignedRole: string }>;
    parentSessionId?: string;
  }): Promise<TrainingSession> {
    return this.request('/api/sessions', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  inspectEvidence(sessionId: string, evidenceId: string): Promise<TrainingSession> {
    return this.request(`/api/sessions/${sessionId}/evidence`, {
      method: 'POST',
      body: JSON.stringify({ evidenceId }),
    });
  }

  submitResponse(
    sessionId: string,
    input: string,
    channel: '#scenario-room' | '#staff-responses' | '#staff-discussion' = '#scenario-room',
    skipStaticReactions = false
  ): Promise<{ session: TrainingSession; systemNotices: string[]; cooldownRejected?: boolean }> {
    return this.request(`/api/sessions/${sessionId}/respond`, {
      method: 'POST',
      body: JSON.stringify({ input, channel, skipStaticReactions }),
    });
  }

  appendMemberReplies(
    sessionId: string,
    replies: AiMemberReplyInput[]
  ): Promise<{ session: TrainingSession }> {
    return this.request(`/api/sessions/${sessionId}/member-replies`, {
      method: 'POST',
      body: JSON.stringify({ replies }),
    });
  }

  completeSession(sessionId: string): Promise<{
    session: TrainingSession;
    evaluation: EvaluationBreakdown;
    mistakeReview: MistakeReview;
    updatedTrainee?: StaffMember;
  }> {
    return this.request(`/api/sessions/${sessionId}/complete`, { method: 'POST' });
  }

  interveneSession(
    sessionId: string,
    payload: {
      action: 'pause' | 'resume' | 'stop' | 'inject_event' | 'commentary' | 'override_score';
      note: string;
      overrideScore?: number;
    }
  ): Promise<TrainingSession> {
    return this.request(`/api/sessions/${sessionId}/intervene`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  getPrivateReport(staffId: string): Promise<PrivateTrainingReport> {
    return this.request(`/api/reports/${staffId}`);
  }

  getLeaderboard(): Promise<{
    enabled: boolean;
    entries: Array<{ staff: StaffMember; standingScore: number; milestonesCount: number }>;
  }> {
    return this.request('/api/leaderboard');
  }

  listStaff(): Promise<StaffMember[]> {
    return this.request('/api/staff');
  }

  updateStaff(id: string, patch: { rank?: StaffRank; isInstructor?: boolean }): Promise<StaffMember> {
    return this.request(`/api/staff/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }

  resetStaffProgress(id: string): Promise<StaffMember> {
    return this.request(`/api/staff/${id}/reset`, { method: 'POST' });
  }

  listSchedules(): Promise<{
    schedules: TrainingScheduleSession[];
    attendance: AttendanceRecord[];
  }> {
    return this.request('/api/schedules');
  }

  createSchedule(payload: Partial<TrainingScheduleSession>): Promise<TrainingScheduleSession> {
    return this.request('/api/schedules', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  recordAttendance(payload: {
    scheduleId: string;
    staffId?: string;
    status: AttendanceRecord['status'];
    notes?: string;
  }): Promise<AttendanceRecord> {
    return this.request('/api/attendance', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  listCertificates(): Promise<TrainingCertificate[]> {
    return this.request('/api/certificates');
  }

  issueCertificate(payload: {
    traineeId: string;
    milestone: string;
    difficulty: DifficultyLevel;
  }): Promise<TrainingCertificate> {
    return this.request('/api/certificates', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  getAuditLogs(): Promise<AuditLogEntry[]> {
    return this.request('/api/admin/audit-logs');
  }

  getAnalytics(): Promise<{
    totalStaff: number;
    totalScenarios: number;
    publishedScenarios: number;
    completedSessions: number;
    activeSessions: number;
    averageScore: number;
    passRate: number;
    commandErrors: number;
    staff: StaffMember[];
  }> {
    return this.request('/api/admin/analytics');
  }
}

export const api = new AcademyApiClient();
