/* SMA-70 → renamed: every article says who made it. The writer's "AI+Human" flag (stored as
   `ai_generated`) shows "AI+Human"; every other article shows "Human". */
export const AUTHORSHIP_LABEL = { ai: 'AI+Human', human: 'Human' } as const;

export function authorshipLabel(aiGenerated: boolean): string {
  return aiGenerated ? AUTHORSHIP_LABEL.ai : AUTHORSHIP_LABEL.human;
}

export function AuthorshipTag({ aiGenerated }: { aiGenerated: boolean }) {
  return <span className={aiGenerated ? 'tag tag--ai' : 'tag tag--human'}>{authorshipLabel(aiGenerated)}</span>;
}
