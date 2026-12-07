// Pure deterministic plan shared by k6 and Node contract tests.
export function researchPlan(profile, seed) {
  if (!['steady', 'late'].includes(profile)) throw new Error('PROFILE must be steady or late');
  if (!Number.isInteger(seed) || seed < 1 || seed > 0xffffffff) throw new Error('SEED must be uint32 > 0');
  const corpus = Array.from({ length: 300 }, (_, i) => i);
  let state = seed >>> 0;
  for (let i = corpus.length - 1; i > 0; i -= 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = state % (i + 1);
    [corpus[i], corpus[j]] = [corpus[j], corpus[i]];
  }
  return corpus.map((solutionIndex, i) => ({
    index: i,
    solutionIndex,
    offsetS: profile === 'steady' ? (i + 0.5) * 2 : i < 60 ? (i + 0.5) * 8 : 480 + (i - 60 + 0.5) * 0.5,
  }));
}
