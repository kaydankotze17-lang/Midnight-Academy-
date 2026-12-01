import type { FictionalMember, Scenario, TrainingSession } from './types';

export interface AiChatTurn {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface AiMemberReplyInput {
  username: string;
  content: string;
  isEdited?: boolean;
  originalContent?: string;
}

export function buildMemberRoleplayMessages(params: {
  scenario: Scenario;
  session: TrainingSession;
  traineeInput: string;
  latestOutcome?: string;
}): AiChatTurn[] {
  const { scenario, session, traineeInput, latestOutcome } = params;

  const memberRoster = scenario.members
    .map(
      (m) =>
        `- @${m.username} (${m.displayName}) | Role: ${m.role} | Disposition: ${m.disposition} | Prior warnings: ${m.warningsCount} | Personality: ${m.personality} | Style: ${m.communicationStyle} | Pattern: ${m.behaviorPattern} | History: ${m.history.join('; ')}`
    )
    .join('\n');

  const evidenceFacts = scenario.evidence
    .map((ev) => `- [${ev.reliability}] ${ev.title} (${ev.source}): ${ev.content}`)
    .join('\n');

  const recentTranscript = session.messages
    .filter((m) => m.channel !== '#staff-discussion')
    .slice(-14)
    .map((m) => {
      const label = m.isSystem
        ? `[System] ${m.authorName}`
        : `${m.authorName} (@${m.authorHandle}, ${m.authorRole})`;
      return `${label}: ${m.content}`;
    })
    .join('\n');

  const systemPrompt = [
    'You are roleplaying the Discord server members in a live Midnight Discord moderation scenario.',
    'A moderator or Trial Moderator is actively talking in chat, asking questions, investigating, or issuing Sapphire moderation commands.',
    '',
    `SCENARIO: ${scenario.title} (${scenario.difficulty} · ${scenario.category})`,
    `CONTEXT: ${scenario.situationContext}`,
    '',
    'MEMBERS IN THIS CHANNEL (use exact usernames):',
    memberRoster,
    '',
    evidenceFacts ? `GROUND TRUTH / EVIDENCE FACTS (stay consistent with these facts):\n${evidenceFacts}\n` : '',
    'RULES FOR REALISTIC ROLEPLAY:',
    '1. Stay 100% in character as the Discord member(s). Never mention AI, prompts, simulations, or training.',
    '2. Respond directly to what the moderator just said or asked. If they ask a follow-up question, answer it from that member’s perspective (honest if cooperative, defensive/evasive if misleading or caught, frustrated if wrongly accused).',
    '3. Keep messages natural and Discord-sized (1–3 concise sentences per message, matching each member’s communication style).',
    '4. Only reply as 1 or 2 members who would realistically speak next.',
    '5. If the moderator issued a Sapphire mute/kick/ban on a member, that member should NOT keep chatting casually unless reacting briefly to a warning or another bystander/colleague responds.',
    '6. Output ONLY a valid JSON array with no markdown commentary outside JSON:',
    '[{"username":"exact_member_username","content":"Discord reply text"}]',
  ]
    .filter(Boolean)
    .join('\n');

  const userContent = [
    'RECENT CHANNEL TRANSCRIPT:',
    recentTranscript || '(No prior messages)',
    '',
    `LATEST MODERATOR ACTION (${session.traineeUsername}, ${session.traineeRank}): ${traineeInput}`,
    latestOutcome ? `SYSTEM / COMMAND RESULT: ${latestOutcome}` : '',
    '',
    'Generate the next realistic Discord member response(s) as JSON:',
  ]
    .filter(Boolean)
    .join('\n');

  return [
    { role: 'system', content: systemPrompt },
    { role: 'user', content: userContent },
  ];
}

export function extractPuterResponseText(response: unknown): string {
  if (!response) return '';
  if (typeof response === 'string') return response.trim();
  if (typeof response === 'object') {
    const obj = response as Record<string, unknown>;
    if (obj.message && typeof obj.message === 'object') {
      const msg = obj.message as Record<string, unknown>;
      if (typeof msg.content === 'string') return msg.content.trim();
      if (Array.isArray(msg.content)) {
        return msg.content
          .map((part) => {
            if (typeof part === 'string') return part;
            if (part && typeof part === 'object' && 'text' in part) {
              return String((part as { text?: unknown }).text ?? '');
            }
            return '';
          })
          .join('')
          .trim();
      }
    }
    if (typeof obj.text === 'string') return obj.text.trim();
    if (typeof obj.content === 'string') return obj.content.trim();
    if (typeof (response as { toString?: () => string }).toString === 'function') {
      const str = String(response);
      if (str && str !== '[object Object]') return str.trim();
    }
  }
  return '';
}

function matchMember(usernameOrName: string, members: FictionalMember[]): FictionalMember | undefined {
  const cleaned = usernameOrName.trim().replace(/^@/, '').toLowerCase();
  return members.find(
    (m) =>
      m.username.toLowerCase() === cleaned ||
      m.displayName.toLowerCase() === cleaned ||
      m.id.toLowerCase() === cleaned
  );
}

export function parseMemberRoleplayResponse(
  rawText: string,
  members: FictionalMember[]
): AiMemberReplyInput[] {
  if (!rawText || members.length === 0) return [];

  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  // Attempt to isolate JSON array or object if wrapped in extra prose
  const arrayMatch = cleaned.match(/\[[\s\S]*\]/);
  const objectMatch = cleaned.match(/\{[\s\S]*\}/);
  const candidate = arrayMatch?.[0] ?? objectMatch?.[0] ?? cleaned;

  try {
    const parsed = JSON.parse(candidate) as unknown;
    const list = Array.isArray(parsed) ? parsed : [parsed];
    const results: AiMemberReplyInput[] = [];

    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const content = typeof rec.content === 'string' ? rec.content.trim() : '';
      if (!content) continue;

      const rawUser =
        typeof rec.username === 'string'
          ? rec.username
          : typeof rec.author === 'string'
            ? rec.author
            : '';
      const matched = (rawUser ? matchMember(rawUser, members) : undefined) ?? members[0];
      if (!matched) continue;

      results.push({
        username: matched.username,
        content: content.slice(0, 600),
        isEdited: Boolean(rec.isEdited),
        originalContent:
          typeof rec.originalContent === 'string' ? rec.originalContent.slice(0, 600) : undefined,
      });
      if (results.length >= 2) break;
    }

    if (results.length > 0) return results;
  } catch {
    // Plain-text fallback when model ignores JSON formatting
  }

  // Fallback: check "username: message" format or direct single reply from primary member
  const colonMatch = cleaned.match(/^@?([a-zA-Z0-9_.-]+)\s*:\s*(.+)$/s);
  if (colonMatch) {
    const matched = matchMember(colonMatch[1], members);
    if (matched && colonMatch[2].trim()) {
      return [{ username: matched.username, content: colonMatch[2].trim().slice(0, 600) }];
    }
  }

  if (cleaned.length >= 2 && !cleaned.startsWith('{') && !cleaned.startsWith('[')) {
    return [{ username: members[0].username, content: cleaned.slice(0, 600) }];
  }

  return [];
}
