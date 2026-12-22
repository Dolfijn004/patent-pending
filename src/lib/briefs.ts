import type { Brief } from './game';

/** The sketch briefs. Each one asks for something visible and a little absurd. */
export const SKETCH_BRIEFS: readonly Brief[] = [
  {
    id: 's-snooze',
    kind: 'sketch',
    title: 'The Snooze Machine',
    prompt: 'Draw a machine that gets you out of bed with maximum drama.',
  },
  {
    id: 's-breakfast',
    kind: 'sketch',
    title: 'Breakfast, But Wrong',
    prompt: 'Draw a gadget that makes breakfast in the most unnecessary way possible.',
  },
  {
    id: 's-sofa-hero',
    kind: 'sketch',
    title: 'The Sofa Hero',
    prompt: 'Draw a gadget that lets a superhero save the day without leaving the sofa.',
  },
  {
    id: 's-sloth',
    kind: 'sketch',
    title: 'A Vehicle for Sloths',
    prompt: "Draw the world's slowest, comfiest vehicle. Label the important parts.",
  },
  {
    id: 's-umbrella',
    kind: 'sketch',
    title: 'The Honest Umbrella',
    prompt: 'Draw an umbrella that tells you the truth about the weather, whatever it is.',
  },
  {
    id: 's-pet',
    kind: 'sketch',
    title: 'Chore Pet',
    prompt: 'Draw a pet that does your chores. Show one chore in action.',
  },
  {
    id: 's-picnic',
    kind: 'sketch',
    title: 'Space Picnic',
    prompt: 'Draw a picnic on the Moon for the moment gravity gets tired.',
  },
  {
    id: 's-monday',
    kind: 'sketch',
    title: 'Museum of Monday',
    prompt: 'Draw the star exhibit in a museum devoted entirely to Mondays.',
  },
];

/** The pitch briefs. Each one asks for a product name and a one-line pitch. */
export const PITCH_BRIEFS: readonly Brief[] = [
  {
    id: 'p-monday',
    kind: 'pitch',
    title: 'Ten Percent Less Monday',
    prompt: 'Name and pitch a gadget that makes Mondays 10% less Monday.',
  },
  {
    id: 'p-app',
    kind: 'pitch',
    title: 'An App Nobody Asked For',
    prompt: 'Write a product name and a one-line pitch for an app nobody asked for but everyone needs.',
  },
  {
    id: 'p-power',
    kind: 'pitch',
    title: 'The Must-Have Superpower',
    prompt: 'Pitch a useless superpower as the must-have skill of the year.',
  },
  {
    id: 'p-soup',
    kind: 'pitch',
    title: 'Soup of the Future',
    prompt: 'Name and pitch a soup that solves a modern problem.',
  },
  {
    id: 'p-rock',
    kind: 'pitch',
    title: 'Pet Rock 2.0',
    prompt: 'Write the name and a one-line sales pitch for the sequel nobody expected.',
  },
  {
    id: 'p-space',
    kind: 'pitch',
    title: 'Rejected by NASA',
    prompt: 'Name and pitch a gadget that is completely pointless in space.',
  },
  {
    id: 'p-villain',
    kind: 'pitch',
    title: 'Sidekick for Tired Villains',
    prompt: 'Pitch a sidekick service for supervillains who are simply exhausted.',
  },
  {
    id: 'p-shoe',
    kind: 'pitch',
    title: 'Two Floors, One Shoe',
    prompt: 'You have a two-floor elevator ride. Name and pitch a smell-proof sneaker.',
  },
];

function shuffled<T>(items: readonly T[], rng: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/**
 * A game plan: four rounds, alternating Sketch, Pitch, Sketch, Pitch, with two
 * different briefs of each kind. `rng` is injectable so tests are deterministic.
 */
export function pickPlan(rng: () => number = Math.random): Brief[] {
  const sketches = shuffled(SKETCH_BRIEFS, rng);
  const pitches = shuffled(PITCH_BRIEFS, rng);
  return [sketches[0], pitches[0], sketches[1], pitches[1]];
}
