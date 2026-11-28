// A little tribute to Shreya — Gossip Girl & One Direction nods (titles only).

export const SONGS = [
  'What Makes You Beautiful',
  'Little Things',
  'Night Changes',
  'Story of My Life',
  'Best Song Ever',
  'Drag Me Down',
  'Perfect',
  'History',
  'Steal My Girl',
  'Midnight Memories',
  'Live While We’re Young',
  'One Thing',
  'You & I',
  'Kiss You',
];

export const WORKING_QUIPS = [
  'Taking care of the little things…',
  'Night changes — and so do file sizes…',
  'Making this the best compression ever…',
  'Going in one direction: smaller…',
  'This won’t drag you down…',
  'Writing a lighter chapter in this file’s story…',
];

export function greeting(): string {
  const h = new Date().getHours();
  if (h < 5) return 'Up late, Shreya?';
  if (h < 12) return 'Good morning, Shreya';
  if (h < 17) return 'Good afternoon, Shreya';
  return 'Good evening, Shreya';
}

export const pick = <T,>(arr: T[]) => arr[Math.floor(Math.random() * arr.length)];
