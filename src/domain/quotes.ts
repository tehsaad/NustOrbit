/** Short lines for lock-in mode. Written for Orbit, so no misattributed quotes. */
export const QUOTES = [
  "The tab you were about to open will still be there in 25 minutes. This chance to get ahead won't.",
  "Small sessions, done daily, beat one heroic all-nighter.",
  "You don't need to feel ready. You need to start.",
  "Future you, the night before the quiz, is very grateful for this.",
  "One focused hour now saves three distracted ones later.",
  "Discipline is choosing what you want most over what you want now.",
  "Progress, not perfection. Finish this block.",
  "Every page you read now is a page you won't panic over later.",
  "Being on time is a habit. You're building it right now.",
  "Hard now, easy later. Easy now, hard later.",
  "The pressure you like works best with a plan. This timer is the plan.",
  "Close the distraction, open the notes. You've got this.",
  "Consistency is what turns average marks into great ones.",
  "Your streak is counting on you.",
  "Done is better than perfect. Get this part done.",
  "The best time to start was yesterday. The next best time is right now.",
];

export function quoteFor(seed: number): string {
  return QUOTES[Math.abs(Math.floor(seed)) % QUOTES.length];
}
