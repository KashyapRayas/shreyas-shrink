// For Shreya: Gossip Girl with a little One Direction mixed in (song titles only).

export const SONGS = [
  'What Makes You Beautiful',
  'Little Things',
  'Night Changes',
  'Story of My Life',
  'Best Song Ever',
  'Drag Me Down',
  'Perfect',
  'History',
  'Midnight Memories',
  'Steal My Girl',
  'One Thing',
  'Kiss You',
];

/** Shown while files are being shrunk. */
export const WORKING_LINES = [
  'Gossip travels fast. So does this.',
  'Night changes. So do file sizes.',
  'Taking care of the little things.',
  'Every scandal starts small.',
  'One direction: smaller.',
  'Word on the Upper East Side is it’s almost done.',
];

/** Headline of the "blast" when a batch is done. */
export const DONE_TITLES = ['Spotted.', 'Scandal: solved.', 'Best shrink ever.', 'Now that’s a story.'];

export const pick = <T,>(arr: T[]) => arr[Math.floor(Math.random() * arr.length)];
