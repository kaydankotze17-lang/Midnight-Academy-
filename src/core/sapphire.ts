import { COMMAND_REQUIRED_RANK, canUseSapphireCommand } from './permissions';
import type {
  FictionalMember,
  SapphireCommandName,
  SapphireParseResult,
  SapphirePrefix,
  StaffRank,
} from './types';

const VALID_PREFIXES = new Set<string>(['.', '*', '!']);
const SUPPORTED_COMMANDS = new Set<string>(['warn', 'mute', 'kick', 'ban']);

/**
 * Parses durations like 10m, 2h, 3d, 1w, perm, permanent.
 * Returns minutes (or null if permanent), or undefined if invalid.
 */
export function parseDurationMinutes(raw: string): number | null | undefined {
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'perm' || normalized === 'permanent') {
    return null;
  }
  const match = normalized.match(/^(\d+)(s|m|h|d|w)$/);
  if (!match) {
    return undefined;
  }
  const amount = Number(match[1]);
  if (!Number.isFinite(amount) || amount <= 0) {
    return undefined;
  }
  const unit = match[2];
  switch (unit) {
    case 's':
      return Math.max(1, Math.round(amount / 60));
    case 'm':
      return amount;
    case 'h':
      return amount * 60;
    case 'd':
      return amount * 60 * 24;
    case 'w':
      return amount * 60 * 24 * 7;
    default:
      return undefined;
  }
}

export function resolveFictionalTarget(
  targetToken: string,
  members: FictionalMember[]
): FictionalMember | undefined {
  const cleaned = targetToken
    .trim()
    .replace(/^<@!?/, '')
    .replace(/>$/, '')
    .replace(/^@/, '')
    .toLowerCase();

  return members.find(
    (m) =>
      m.id.toLowerCase() === cleaned ||
      m.username.toLowerCase() === cleaned ||
      m.displayName.toLowerCase() === cleaned
  );
}

/**
 * Parses and validates a Sapphire moderation command against fictional members and staff rank.
 * Supported prefixes: ".", "*", "!"
 * Syntax:
 *   .warn @user <duration> <reason>
 *   .mute @user <duration> <reason>
 *   .kick @user <reason>
 *   .ban  @user <duration> <reason>
 */
export function parseSapphireCommand(
  input: string,
  traineeRank: StaffRank,
  fictionalMembers: FictionalMember[]
): SapphireParseResult {
  const trimmed = input.trim();
  if (!trimmed || !VALID_PREFIXES.has(trimmed[0])) {
    return { isCommand: false, validSyntax: false, errors: [] };
  }

  const prefix = trimmed[0] as SapphirePrefix;
  const tokens = trimmed.slice(1).trim().split(/\s+/).filter(Boolean);

  if (tokens.length === 0) {
    return { isCommand: false, validSyntax: false, errors: [] };
  }

  const rawCommand = tokens[0].toLowerCase();
  if (!SUPPORTED_COMMANDS.has(rawCommand)) {
    return {
      isCommand: true,
      validSyntax: false,
      prefix,
      errors: [
        `Unknown Sapphire command "${prefix}${rawCommand}". Supported commands: warn, mute, kick, ban.`,
      ],
    };
  }

  const command = rawCommand as SapphireCommandName;
  const requiredRank = COMMAND_REQUIRED_RANK[command];
  const authorizedForRank = canUseSapphireCommand(traineeRank, command);
  const errors: string[] = [];

  if (!authorizedForRank) {
    errors.push(
      `Permission denied: "${prefix}${command}" requires ${requiredRank} rank or higher. Your current rank is ${traineeRank}.`
    );
  }

  const targetRaw = tokens[1];
  if (!targetRaw) {
    const usage =
      command === 'kick'
        ? `${prefix}kick @user <reason>`
        : `${prefix}${command} @user <duration> <reason>`;
    errors.push(`Missing target member. Expected syntax: ${usage}`);
    return {
      isCommand: true,
      validSyntax: false,
      prefix,
      command,
      requiredRank,
      authorizedForRank,
      errors,
    };
  }

  const targetMember = resolveFictionalTarget(targetRaw, fictionalMembers);
  if (!targetMember) {
    errors.push(`Target "${targetRaw}" does not match any member in this scenario.`);
  }

  let duration: string | undefined;
  let durationMinutes: number | null | undefined;
  let reason: string | undefined;

  if (command === 'kick') {
    reason = tokens.slice(2).join(' ').trim();
    if (!reason) {
      errors.push(`Missing reason. Expected syntax: ${prefix}kick @user <reason>`);
    } else if (reason.length < 4) {
      errors.push('Reason is too vague. Provide a clear, specific moderation reason.');
    }
  } else {
    const durationToken = tokens[2];
    if (!durationToken) {
      errors.push(
        `Missing duration and reason. Expected syntax: ${prefix}${command} @user <duration> <reason>`
      );
    } else {
      duration = durationToken;
      durationMinutes = parseDurationMinutes(durationToken);
      if (durationMinutes === undefined) {
        errors.push(
          `Invalid duration "${durationToken}". Use formats such as 15m, 1h, 24h, 7d, or perm.`
        );
      }
      reason = tokens.slice(3).join(' ').trim();
      if (!reason) {
        errors.push(
          `Missing reason. Expected syntax: ${prefix}${command} @user <duration> <reason>`
        );
      } else if (reason.length < 4) {
        errors.push('Reason is too vague. Provide a clear, specific moderation reason.');
      }
    }
  }

  if (command === 'warn' && durationMinutes === null) {
    errors.push('A warning should use a valid expiry duration (e.g., 7d, 14d, 30d), not "perm".');
  }
  if (command === 'mute' && durationMinutes === null) {
    errors.push('Mutes should have a defined duration (e.g., 15m, 1h, 24h) rather than permanent.');
  }

  const validSyntax =
    Boolean(targetMember) &&
    Boolean(reason && reason.length >= 4) &&
    (command === 'kick' || durationMinutes !== undefined);

  return {
    isCommand: true,
    validSyntax,
    prefix,
    command,
    targetRaw,
    targetMember,
    duration,
    durationMinutes,
    reason,
    errors,
    requiredRank,
    authorizedForRank,
  };
}

export function formatSimulatedSapphireOutcome(parsed: SapphireParseResult): string {
  if (!parsed.authorizedForRank || !parsed.validSyntax || !parsed.targetMember || !parsed.command) {
    return parsed.errors.join(' ');
  }
  const target = `@${parsed.targetMember.username}`;
  if (parsed.command === 'kick') {
    return `Sapphire KICK applied to ${target}. Reason: "${parsed.reason}".`;
  }
  return `Sapphire ${parsed.command.toUpperCase()} applied to ${target} for ${parsed.duration}. Reason: "${parsed.reason}".`;
}
