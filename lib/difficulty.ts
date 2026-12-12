export const levels = {
  beginner: { label: "Beginner", description: "Often misses threats and leaves pieces open to capture." },
  casual: { label: "Casual", description: "Plays more consistently but still makes occasional mistakes." },
  intermediate: { label: "Intermediate", description: "Chooses between solid moves and spots basic tactics." },
  advanced: { label: "Advanced", description: "Looks further ahead and gives up fewer chances." },
  expert: { label: "Expert", description: "Searches deeply and plays close to the strongest line." },
  grandmaster: { label: "Grandmaster", description: "Plays Stockfish’s top move at the deepest search setting." },
} as const;

export type Difficulty = keyof typeof levels;
export const DEFAULT_DIFFICULTY: Difficulty = "intermediate";

export function isDifficulty(value: unknown): value is Difficulty {
  return typeof value === "string" && Object.hasOwn(levels, value);
}
