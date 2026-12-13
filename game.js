// THE CENTURY — game content and rules. Everything the game does to the shared state is in apply().
(function () {
  const VALUES = [
    { k: "T", name: "Time", mean: "freedom, passions, people you love" },
    { k: "M", name: "Money", mean: "income, security, things you own" },
    { k: "H", name: "Health", mean: "body, mind, stress, energy" }
  ];
  const LEVELS = {
    1: { name: "Probable", sub: "What usually happens on this path", rule: "Keep the Cause and the Effect realistic and conventional." },
    2: { name: "Plausible", sub: "If something shifts: a trend, a chance, a bold choice", rule: "Show a bold shift driven by a trend, a chance or an unusual choice." },
    3: { name: "Possible / Preposterous", sub: "Wild and life-flipping", rule: "Make both the Cause and the Effect genuinely wild. A normal Effect doesn't count." }
  };
  const PROMPTS = {
    T1: "What usually happens to your free time and the people you love?",
    T2: "What shift could give you time back, or take it away?",
    T3: "What wild turn changes how you spend your days?",
    M1: "What usually happens to your income and savings?",
    M2: "What trend, chance or bold move changes your money?",
    M3: "What preposterous twist changes your fortune?",
    H1: "What usually happens to your body, mind and stress?",
    H2: "What shift could make you healthier, or wear you down?",
    H3: "What wild event changes your body or mind for good?"
  };
  const SHIFTS = [
    null,
    ["Borders close", "Travel stops for a year. Wherever you are, you stay."],
    ["Machines take desk work", "AI now does half of all office tasks. Some jobs vanish. New ones appear."],
    ["Home calls", "A parent needs daily care. Someone in the family has to be there."],
    ["Cities get expensive", "Rent in big cities doubles in two years."],
    ["The four-day week", "It becomes law. Everyone gets an extra day off at the same pay."],
    ["The crash", "Markets fall. Savings lose a third of their value and hiring freezes."],
    ["Water rises", "Your city floods every rainy season. Staying costs more each year."],
    ["Windfall", "An unexpected inheritance arrives: one year of income, no strings."]
  ];
  const CODES = ["T1", "T2", "T3", "M1", "M2", "M3", "H1", "H2", "H3"];

  const card = code => ({ code, v: VALUES.find(x => x.k === code[0]), l: LEVELS[+code[1]], n: +code[1], prompt: PROMPTS[code] });
  const clean = (t, n) => String(t == null ? "" : t).replace(/\s+/g, " ").trim().slice(0, n);
  const P = (s, id) => s.players.find(p => p.id === id);
  const coaches = s => s.players.filter(p => p.id !== s.hostId && !p.spectator);
  const fail = msg => { throw new Error(msg); };
  const pick = arr => arr[Math.floor(Math.random() * arr.length)];

  function post(s, e) {
    s.feed.push(Object.assign({ ts: Date.now() }, e));
    if (s.feed.length > 600) s.feed.splice(0, s.feed.length - 600);
  }

  function newRoom(id, name) {
    const s = {
      phase: "lobby", creator: id, hostId: null,
      players: [{ id, name: clean(name, 24) || "Player", hand: [], score: 0 }],
      setup: null, year: 0, subs: {}, history: [], progress: { T: 0, M: 0, H: 0 },
      shift: null, shiftsSeen: [], feed: [], timer: null
    };
    post(s, { k: "sys", text: `${s.players[0].name} opened the room.` });
    return s;
  }

  function checkMilestones(list, cfg, minCount, minYear) {
    const ms = (list || []).map(m => ({ y: +m.y, t: clean(m.t, 140) })).filter(m => m.t);
    if (ms.length < minCount) fail(`Add at least ${minCount} milestones.`);
    if (ms.length > cfg.MAX_MILESTONES) fail(`Use at most ${cfg.MAX_MILESTONES} milestones.`);
    const ys = ms.map(m => m.y);
    if (ys.some(y => !(y >= minYear && y <= cfg.YEARS - 1))) fail("Pick a year for every milestone.");
    if (new Set(ys).size !== ys.length) fail("Only one milestone per year.");
    return ms.sort((a, b) => a.y - b.y);
  }

  function startYear(s, y) {
    s.year = y; s.phase = "write"; s.subs = {}; s.timer = null; s.shift = null;
    post(s, { k: "year", text: `Year ${y}` });
    for (const m of s.setup.milestones) if (m.y === y - 1) post(s, { k: "mile", text: m.t });
  }

  function reveal(s) {
    s.phase = "pitch"; s.timer = null;
    for (const p of coaches(s)) {
      const sub = s.subs[p.id];
      if (sub) post(s, { k: "prop", who: p.id, name: p.name, card: sub.card, cause: sub.cause, effect: sub.effect });
    }
  }

  function nextYear(s, cfg) {
    if (s.year >= cfg.YEARS) {
      s.phase = "end"; s.timer = null;
      post(s, { k: "sys", text: `That's ${cfg.YEARS} years. Time to look back.` });
      return;
    }
    const y = s.year + 1;
    if (cfg.SHIFT_YEARS.includes(y)) {
      const left = [1, 2, 3, 4, 5, 6, 7, 8].filter(n => !s.shiftsSeen.includes(n));
      const n = pick(left.length ? left : [1, 2, 3, 4, 5, 6, 7, 8]);
      s.shiftsSeen.push(n);
      s.phase = "shift"; s.year = y; s.subs = {}; s.timer = null;
      s.shift = { n, title: SHIFTS[n][0], text: SHIFTS[n][1] };
      post(s, { k: "shift", n, title: SHIFTS[n][0], text: SHIFTS[n][1] });
      return;
    }
    startYear(s, y);
  }

  function apply(s0, a, cfg) {
    const s = JSON.parse(JSON.stringify(s0));
    const me = P(s, a.by);
    const isHost = a.by === s.hostId;
    const isRunner = isHost || a.by === s.creator;
    const player = me && !me.spectator;

    switch (a.type) {
      case "join": {
        const name = clean(a.name, 24) || "Player";
        if (me) { if (me.name !== name) me.name = name; return s; }
        const p = { id: a.by, name, hand: [], score: 0 };
        if (s.phase !== "lobby") p.spectator = true;
        s.players.push(p);
        post(s, { k: "sys", text: `${name} joined${p.spectator ? " to watch" : ""}.` });
        return s;
      }
      case "claim": {
        // A player who switched phone or browser takes their seat back.
        if (s.phase === "lobby") fail("The game hasn't started. Just join.");
        if (me && !me.spectator) fail("You already have a seat.");
        const t = P(s, a.target);
        if (!t || t.spectator) fail("That seat isn't available.");
        const old = t.id, nu = a.by;
        s.players = s.players.filter(p => p.id !== nu);
        t.id = nu;
        if (s.hostId === old) s.hostId = nu;
        if (s.creator === old) s.creator = nu;
        if (s.subs[old]) { s.subs[nu] = s.subs[old]; delete s.subs[old]; }
        s.history.forEach(h => { if (h.who === old) h.who = nu; });
        s.feed.forEach(e => { if (e.who === old) e.who = nu; });
        post(s, { k: "sys", text: `${t.name} is back on another device.` });
        return s;
      }
      case "setHost": {
        if (s.phase !== "lobby") fail("The Host is set once the game starts.");
        if (!player || !P(s, a.target)) fail("Player not found.");
        s.hostId = a.target;
        post(s, { k: "sys", text: `${P(s, a.target).name} is the Host. It's their future.` });
        return s;
      }
      case "remove": {
        if (s.phase !== "lobby") fail("Players can only be removed in the lobby.");
        if (!player) fail("Only players can do this.");
        const t = P(s, a.target); if (!t) return s;
        s.players = s.players.filter(p => p.id !== a.target);
        if (s.hostId === a.target) s.hostId = null;
        post(s, { k: "sys", text: `${t.name} left the room.` });
        return s;
      }
      case "start": {
        if (s.phase !== "lobby") fail("Already started.");
        if (!player) fail("Only players can start.");
        if (!s.hostId) fail("Choose the Host first.");
        if (coaches(s).length < 1) fail("You need at least one Life Coach.");
        for (const p of coaches(s)) { p.hand = CODES.concat(pick(CODES)); p.score = 0; }
        s.phase = "setup";
        post(s, { k: "sys", text: `Game on. ${P(s, s.hostId).name} is setting up their future. Each coach got 9 cards plus a mystery card.` });
        return s;
      }
      case "setup": {
        if (s.phase !== "setup" || !isHost) fail("Only the Host can do this now.");
        const dir = clean(a.dir, 160); if (!dir) fail("Write your Life Direction.");
        const c = { T: +a.coins.T, M: +a.coins.M, H: +a.coins.H };
        if (["T", "M", "H"].some(k => !(c[k] >= 0 && c[k] <= 10)) || c.T + c.M + c.H !== 10) fail("Your coins must add up to 10.");
        const milestones = checkMilestones(a.ms, cfg, cfg.MIN_MILESTONES, 1);
        s.setup = { dir, coins: c, why: clean(a.why, 400), milestones };
        s.phase = "qa";
        post(s, { k: "setup", dir, coins: c, why: s.setup.why, milestones });
        post(s, { k: "sys", text: "Coaches: ask the Host about their coins and milestones. Ask in the chat or out loud." });
        return s;
      }
      case "begin": {
        if (s.phase !== "qa" || !isRunner) fail("Only the Host can start Year 1.");
        startYear(s, 1);
        return s;
      }
      case "submit": {
        if (s.phase !== "write") fail("Proposals are closed.");
        if (!player || isHost) fail("Only coaches propose.");
        if (!me.hand.includes(a.card)) fail("That card isn't in your hand.");
        const cause = clean(a.cause, 280), effect = clean(a.effect, 280);
        if (!cause || !effect) fail("Write both a Cause and an Effect.");
        s.subs[a.by] = { card: a.card, cause, effect };
        if (coaches(s).every(p => s.subs[p.id] || !p.hand.length)) reveal(s);
        return s;
      }
      case "unsubmit": {
        if (s.phase !== "write") fail("Too late, the proposals are out.");
        delete s.subs[a.by];
        return s;
      }
      case "reveal": {
        if (s.phase !== "write" || !isRunner) fail("Only the Host can reveal.");
        if (!Object.keys(s.subs).length) fail("Nobody has sent a proposal yet.");
        reveal(s);
        return s;
      }
      case "timer": {
        if (!player) fail("Only players can start the timer.");
        s.timer = a.secs ? { label: clean(a.label, 20), ends: a.now + a.secs * 1000 } : null;
        return s;
      }
      case "pick": {
        if (s.phase !== "pitch" || !isHost) fail("Only the Host picks.");
        const sub = s.subs[a.target], w = P(s, a.target);
        if (!sub || !w) fail("That proposal is gone.");
        w.score += 1;
        s.progress[sub.card[0]] += 1;
        const others = [];
        for (const [id, x] of Object.entries(s.subs)) {
          const p = P(s, id); if (!p) continue;
          const i = p.hand.indexOf(x.card); if (i >= 0) p.hand.splice(i, 1);
          if (id !== a.target) others.push({ name: p.name, card: x.card });
        }
        s.history.push({ year: s.year, who: a.target, name: w.name, card: sub.card, cause: sub.cause, effect: sub.effect, others });
        post(s, { k: "win", year: s.year, who: a.target, name: w.name, card: sub.card, cause: sub.cause, effect: sub.effect });
        nextYear(s, cfg);
        return s;
      }
      case "shiftDone": {
        if (s.phase !== "shift" || !isHost) fail("Only the Host can continue.");
        const locked = s.setup.milestones.filter(m => m.y < s.year - 1);
        const edited = checkMilestones(a.ms, cfg, 0, s.year - 1);
        const all = checkMilestones(locked.concat(edited), cfg, 0, 1);
        const changed = JSON.stringify(all) !== JSON.stringify(s.setup.milestones);
        s.setup.milestones = all;
        if (changed) post(s, { k: "sys", text: `${P(s, s.hostId).name} changed their milestones.`, ms: all });
        startYear(s, s.year);
        return s;
      }
      case "chat": {
        if (!me) fail("Join the room first.");
        const text = clean(a.text, 400); if (!text) return s;
        post(s, { k: "chat", who: a.by, name: me.name, text });
        return s;
      }
      case "again": {
        if (s.phase !== "end" || !isRunner) fail("Only the Host can restart.");
        const keep = s.players.map(p => ({ id: p.id, name: p.name, hand: [], score: 0 }));
        const fresh = newRoom(s.creator, P(s, s.creator) ? P(s, s.creator).name : "Player");
        fresh.players = keep; fresh.hostId = null;
        fresh.feed = s.feed.slice(-40);
        post(fresh, { k: "sys", text: "New game. Choose who is the Host this time." });
        return fresh;
      }
      default: fail("Unknown action.");
    }
  }

  function hostWins(s, cfg) {
    if (!s.setup) return false;
    return ["T", "M", "H"].every(k => Math.abs(s.progress[k] - s.setup.coins[k]) <= cfg.MATCH_TOLERANCE);
  }

  window.GAME = { VALUES, LEVELS, PROMPTS, SHIFTS, CODES, card, newRoom, apply, coaches, hostWins, P };
})();
