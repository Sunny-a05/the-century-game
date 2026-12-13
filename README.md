# The Century — web game

A 10-year future-life game for 2–6 players on their phones. Open the site, create a room, share the 4-letter code.

- `config.js`: settings (years, World Shift years, timers, Supabase keys)
- `game.js`: card text, World Shifts and every rule (`apply()`)
- `app.js`: screens and live sync
- Test several players on one laptop with `?p=1`, `?p=2` … in the URL.

Rooms live in the Supabase table `public.rooms` (code, state, version). Each change is saved only if nobody else saved first; otherwise the phone re-reads and retries.
