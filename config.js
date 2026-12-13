// THE CENTURY — settings you can change without touching the game code.
window.CENTURY = {
  SUPABASE_URL: "https://ifopuidoizqmnmwgrpav.supabase.co",
  SUPABASE_KEY: "sb_publishable_8PMcDm2pza71e_oIxWlg5w_bSTvRlCj", // publishable key, safe in the browser

  YEARS: 10,            // rounds (1 round = 1 year)
  SHIFT_YEARS: [4, 8],  // World Shift is revealed before these years
  MATCH_TOLERANCE: 0,   // Host wins if every value is within this many points of their coins
  MIN_MILESTONES: 2,
  MAX_MILESTONES: 4,
  PITCH_SECONDS: 60,
  DEBATE_SECONDS: 180,
  POLL_MS: 1500         // how often each phone checks for updates
};
