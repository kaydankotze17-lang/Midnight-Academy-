import type { SapphireCommandName, StaffMember, StaffRank } from './types';

export const RANK_HIERARCHY: Record<StaffRank, number> = {
  'Trial Moderator': 1,
  'Moderator': 2,
  'Chief Moderator': 3,
  'Executive Admin': 4,
};

export const COMMAND_REQUIRED_RANK: Record<SapphireCommandName, StaffRank> = {
  warn: 'Trial Moderator',
  mute: 'Trial Moderator',
  kick: 'Moderator',
  ban: 'Chief Moderator',
};

export const RANK_ALLOWED_COMMANDS: Record<StaffRank, SapphireCommandName[]> = {
  'Trial Moderator': ['warn', 'mute'],
  'Moderator': ['warn', 'mute', 'kick'],
  'Chief Moderator': ['warn', 'mute', 'kick', 'ban'],
  'Executive Admin': ['warn', 'mute', 'kick', 'ban'],
};

export function hasRankPermission(traineeRank: StaffRank, requiredRank: StaffRank): boolean {
  return RANK_HIERARCHY[traineeRank] >= RANK_HIERARCHY[requiredRank];
}

export function canUseSapphireCommand(traineeRank: StaffRank, command: SapphireCommandName): boolean {
  return hasRankPermission(traineeRank, COMMAND_REQUIRED_RANK[command]);
}

export function getNextRank(currentRank: StaffRank): StaffRank | 'Executive Council' {
  switch (currentRank) {
    case 'Trial Moderator':
      return 'Moderator';
    case 'Moderator':
      return 'Chief Moderator';
    case 'Chief Moderator':
      return 'Executive Admin';
    case 'Executive Admin':
      return 'Executive Council';
  }
}

export function canManageScenarios(actor: Pick<StaffMember, 'isInstructor' | 'isOwner'>): boolean {
  return actor.isInstructor || actor.isOwner;
}

export function canInterveneInSession(actor: Pick<StaffMember, 'isInstructor' | 'isOwner'>): boolean {
  return actor.isInstructor || actor.isOwner;
}

export function canModifyAcademySettings(actor: Pick<StaffMember, 'isOwner' | 'rank'>): boolean {
  return actor.isOwner || actor.rank === 'Executive Admin';
}

export function canResetProgress(actor: Pick<StaffMember, 'isOwner' | 'rank'>): boolean {
  return actor.isOwner || actor.rank === 'Executive Admin';
}

export function canAccessPrivateReport(
  actor: Pick<StaffMember, 'id' | 'isInstructor' | 'isOwner'>,
  targetStaffId: string
): boolean {
  return actor.id === targetStaffId || actor.isInstructor || actor.isOwner;
}

export function canAccessDashboardAdmin(actor: Pick<StaffMember, 'isInstructor' | 'isOwner'>): boolean {
  return actor.isInstructor || actor.isOwner;
}
