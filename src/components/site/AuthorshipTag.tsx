/* SMA-70 → renamed: every article says who made it. The writer's "AI-Crafted" flag (stored as
   `ai_generated`) shows "AI-Crafted"; every other article shows "Hand-Crafted". */
export const AUTHORSHIP_LABEL = { ai: 'AI-Crafted', human: 'Hand-Crafted' } as const;

export function authorshipLabel(aiGenerated: boolean): string {
  return aiGenerated ? AUTHORSHIP_LABEL.ai : AUTHORSHIP_LABEL.human;
}

export function AuthorshipTag({ aiGenerated }: { aiGenerated: boolean }) {
  return <span className={aiGenerated ? 'tag tag--ai' : 'tag tag--human'}>{authorshipLabel(aiGenerated)}</span>;
}
