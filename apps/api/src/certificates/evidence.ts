import { evidenceHash, evidenceSchema, type Evidence } from '@cp/shared/evidence';
import { z } from 'zod';

/**
 * Evidências públicas do certificado. É a ÚNICA montagem: a emissão assina o `evidenceHash` dela
 * e o `/verify` devolve o mesmo objeto, então os dois não divergem (ADR 0028).
 */

/** Trecho do `select` do Prisma que `buildEvidence` precisa (usado na emissão e no /verify). */
export const EVIDENCE_ASSESSMENTS_SELECT = {
  where: { type: { in: ['PRACTICAL', 'INTERVIEW'] as ('PRACTICAL' | 'INTERVIEW')[] } },
  select: {
    type: true,
    practicalSubmission: { select: { repoUrl: true, commitSha: true, aiReview: true } },
    interviewTurns: {
      orderBy: { turnNo: 'asc' as const },
      select: { turnNo: true, speaker: true, text: true, rubricScores: true },
    },
  },
};

const aiReviewSkillsSchema = z.object({ skills: z.array(z.string()).optional() });

function extractSkills(aiReview: unknown): string[] {
  const parsed = aiReviewSkillsSchema.safeParse(aiReview);
  return parsed.success && parsed.data.skills ? parsed.data.skills : [];
}

function sumRubric(rubricScores: unknown): number {
  if (!rubricScores || typeof rubricScores !== 'object') return 0;
  const obj = rubricScores as Record<string, unknown>;
  const target =
    obj.rubric && typeof obj.rubric === 'object' ? (obj.rubric as Record<string, unknown>) : obj;
  let sum = 0;
  for (const val of Object.values(target)) {
    if (typeof val === 'number' && Number.isFinite(val)) sum += val;
  }
  return sum;
}

interface TurnLike {
  turnNo: number;
  speaker: 'AI' | 'CANDIDATE';
  text: string;
  rubricScores: unknown;
}

function selectInterviewExcerpts(
  turns: readonly TurnLike[],
): { question: string; answer: string }[] {
  const pairs: { turnNo: number; score: number; question: string; answer: string }[] = [];
  let lastAiText: string | null = null;
  for (const turn of turns) {
    if (turn.speaker === 'AI') {
      lastAiText = turn.text;
    } else if (turn.speaker === 'CANDIDATE' && lastAiText !== null) {
      pairs.push({
        turnNo: turn.turnNo,
        score: sumRubric(turn.rubricScores),
        question: lastAiText,
        answer: turn.text,
      });
      lastAiText = null;
    }
  }
  pairs.sort((a, b) => b.score - a.score || a.turnNo - b.turnNo);
  return pairs.slice(0, 2).map(({ question, answer }) => ({ question, answer }));
}

export interface EvidenceSource {
  shareEvidence: boolean;
  assessments: readonly {
    type: string;
    practicalSubmission?: { repoUrl: string; commitSha: string | null; aiReview: unknown } | null;
    interviewTurns?: readonly TurnLike[];
  }[];
}

export function buildEvidence(source: EvidenceSource): Evidence {
  const practical = source.assessments.find((a) => a.type === 'PRACTICAL');
  const interview = source.assessments.find((a) => a.type === 'INTERVIEW');
  return evidenceSchema.parse({
    repoUrl: practical?.practicalSubmission?.repoUrl ?? '',
    commitSha: practical?.practicalSubmission?.commitSha ?? '',
    skills: extractSkills(practical?.practicalSubmission?.aiReview),
    interviewExcerpts: source.shareEvidence
      ? selectInterviewExcerpts(interview?.interviewTurns ?? [])
      : [],
  });
}

export function buildEvidenceHash(source: EvidenceSource): Promise<string> {
  return evidenceHash(buildEvidence(source));
}
