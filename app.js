// THE CENTURY — screens, live sync (polling Supabase) and taps.
(() => {
  const C = window.CENTURY, G = window.GAME;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = v => String(v == null ? "" : v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const store = {
    get: k => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch { } }
  };
  const VK = ["T", "M", "H"];
  const VNAME = { T: "Time", M: "Money", H: "Health" };

  // ?p=2 gives this tab its own player, so one laptop can test several players.
  const slot = (new URLSearchParams(location.search).get("p") || "").replace(/[^\w-]/g, "").slice(0, 12);
  const K = k => "century." + k + (slot ? "." + slot : "");
  let myId = store.get(K("id"));
  if (!myId) { myId = (crypto.randomUUID ? crypto.randomUUID() : Date.now() + "-" + Math.random().toString(36).slice(2)); store.set(K("id"), myId); }
  let myName = store.get(K("name")) || (new URLSearchParams(location.search).get("n") || "").slice(0, 24);
  let code = null, state = null, version = 0, lastKey = "", lastFeed = "", busy = false, pollT = null, confirmPick = null, confirmClaim = null;
  let chatIO = null, chatVisible = true, chatSeenTs = 0;
  const draft = {};
  const app = $("#app");

  // ---------------------------------------------------------------- Supabase REST
  const H = { apikey: C.SUPABASE_KEY, "Content-Type": "application/json" };
  const base = `${C.SUPABASE_URL}/rest/v1/rooms`;
  async function getRoom(c) {
    const r = await fetch(`${base}?code=eq.${c}&select=state,version`, { headers: H, cache: "no-store" });
    if (!r.ok) throw new Error("net");
    return (await r.json())[0] || null;
  }
  async function createRoom(c, st) {
    const r = await fetch(base, { method: "POST", headers: { ...H, Prefer: "return=minimal" }, body: JSON.stringify({ code: c, state: st, version: 1 }) });
    if (r.status === 409) return false;
    if (!r.ok) throw new Error("net");
    return true;
  }
  async function saveRoom(c, st, v) {
    const r = await fetch(`${base}?code=eq.${c}&version=eq.${v}&select=version`, {
      method: "PATCH", headers: { ...H, Prefer: "return=representation" },
      body: JSON.stringify({ state: st, version: v + 1, updated_at: new Date().toISOString() })
    });
    if (!r.ok) throw new Error("net");
    return (await r.json()).length > 0;
  }

  function logChat(text) {
    const me = G.P(state, myId);
    fetch(`${C.SUPABASE_URL}/rest/v1/chat_log`, {
      method: "POST", headers: { ...H, Prefer: "return=minimal" },
      body: JSON.stringify({ code, player_id: myId, name: me ? me.name : myName, text: text.slice(0, 500) })
    }).catch(() => { });
  }

  async function act(a) {
    if (busy) return false;
    busy = true; document.body.classList.add("busy");
    a.by = myId; a.now = Date.now();
    try {
      for (let i = 0; i < 8; i++) {
        let next;
        try { next = G.apply(state, a, C); } catch (e) { toast(e.message); return false; }
        if (await saveRoom(code, next, version)) { state = next; version += 1; render(); return true; }
        const row = await getRoom(code);
        if (!row) { toast("This room no longer exists."); return false; }
        state = row.state; version = row.version;
      }
      toast("The room is busy. Try again.");
      return false;
    } catch { toast("Connection problem. Try again."); return false; }
    finally { busy = false; document.body.classList.remove("busy"); }
  }

  async function poll() {
    clearTimeout(pollT);
    if (!code) return;
    try {
      const r = await fetch(`${base}?code=eq.${code}&select=version`, { headers: H, cache: "no-store" });
      if (!r.ok) throw new Error("net");
      const v = ((await r.json())[0] || {}).version;
      setOnline(true);
      if (v && v !== version && !busy) {
        const row = await getRoom(code);
        if (row && row.version !== version && !busy) { state = row.state; version = row.version; render(); }
      }
    } catch { setOnline(false); }
    pollT = setTimeout(poll, document.hidden ? 5000 : C.POLL_MS);
  }
  document.addEventListener("visibilitychange", () => { if (!document.hidden) poll(); });

  function setOnline(ok) { const b = $("#net"); if (b) b.hidden = ok; }
  let toastT;
  function toast(msg) {
    const t = $("#toast"); t.textContent = msg; t.hidden = false;
    clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 3200);
  }

  // ---------------------------------------------------------------- rooms
  const ABC = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const newCode = () => Array.from({ length: 4 }, () => ABC[Math.floor(Math.random() * ABC.length)]).join("");

  async function create(name) {
    try {
      for (let i = 0; i < 6; i++) {
        const c = newCode(), st = G.newRoom(myId, name);
        if (await createRoom(c, st)) { await enter(c); return; }
      }
      toast("Couldn't make a room. Try again.");
    } catch { toast("Connection problem. Check your internet."); }
  }

  async function enter(c) {
    c = String(c || "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);
    if (c.length !== 4) { toast("Room codes have 4 letters."); return; }
    let row;
    try { row = await getRoom(c); } catch { toast("Connection problem. Check your internet."); return; }
    if (!row) { toast(`No room called ${c}.`); return; }
    code = c; state = row.state; version = row.version; lastKey = ""; lastFeed = "";
    if (location.hash.slice(1) !== c) history.replaceState(null, "", "#" + c);
    buildRoom();
    render();
    const me = G.P(state, myId);
    if (!me || me.name !== myName) await act({ type: "join", name: myName });
    poll();
  }

  function leave() {
    code = null; state = null; clearTimeout(pollT);
    history.replaceState(null, "", location.pathname + location.search);
    renderHome();
  }

  // ---------------------------------------------------------------- home
  function renderHome() {
    const hashCode = location.hash.slice(1).toUpperCase();
    app.innerHTML = `
    <section class="home">
      <div class="homeart" aria-hidden="true">${cone(3)}</div>
      <div class="homebox">
        <h1>The Century</h1>
        <p class="lead">A 10-year game about your future life. One player is the Host. Everyone else is a Life Coach, pitching what could happen next.</p>
        <label for="h-name">Your name</label>
        <input id="h-name" maxlength="24" autocomplete="nickname" value="${esc(myName)}" placeholder="e.g. Mint">
        <div class="homeact">
          <div class="joinrow">
            <input id="h-code" maxlength="4" autocapitalize="characters" value="${esc(hashCode)}" placeholder="CODE" aria-label="Room code">
            <button id="h-join" class="btn">Join room</button>
          </div>
          <p class="or">or</p>
          <button id="h-create" class="btn ghost">Create a new room</button>
        </div>
        <button id="h-rules" class="link">How to play</button>
      </div>
    </section>`;
    const nameOk = () => {
      const n = $("#h-name").value.trim();
      if (!n) { toast("Type your name first."); $("#h-name").focus(); return null; }
      myName = n.slice(0, 24); store.set(K("name"), myName); return myName;
    };
    $("#h-join").onclick = () => { if (nameOk()) enter($("#h-code").value || location.hash.slice(1)); };
    $("#h-code").onkeydown = e => { if (e.key === "Enter") $("#h-join").click(); };
    $("#h-create").onclick = () => { if (nameOk()) create(myName); };
    $("#h-rules").onclick = openRules;
  }

  // ---------------------------------------------------------------- room skeleton
  function buildRoom() {
    app.innerHTML = `
    <div class="room">
      <header class="top">
        <button class="brand" id="leave" title="Leave room">The Century</button>
        <span id="yr" class="yr"></span>
        <button id="codeBtn" class="code" title="Copy invite link"></button>
        <button id="rulesBtn" class="btn ghost sm">Rules</button>
      </header>
      <p id="net" class="net" hidden>Reconnecting…</p>
      <section id="life" class="life"></section>
      <button id="toChat" class="tochat" hidden>Chat <b id="unread" hidden></b></button>
      <main class="cols">
        <section class="stage"><div id="status" class="status"></div><div id="stage"></div></section>
        <aside class="chat" aria-label="Group chat">
          <div class="chathead">Group chat</div>
          <ol id="feed" class="feed"></ol>
          <form id="composer" class="composer" autocomplete="off">
            <input id="msg" maxlength="400" placeholder="Message the group" aria-label="Message">
            <button class="btn sm" type="submit">Send</button>
          </form>
        </aside>
      </main>
    </div>`;
    $("#leave").onclick = () => { if (confirmLeave()) leave(); };
    $("#toChat").onclick = () => $(".chat").scrollIntoView({ behavior: "smooth", block: "end" });
    if (chatIO) chatIO.disconnect();
    if ("IntersectionObserver" in window) {
      chatIO = new IntersectionObserver(([e]) => { chatVisible = e.isIntersecting; if (chatVisible) markChatSeen(); updateChatBtn(); }, { threshold: 0.2 });
      chatIO.observe($("#feed"));
    }
    $("#rulesBtn").onclick = openRules;
    $("#codeBtn").onclick = async () => {
      const url = location.origin + location.pathname + "#" + code;
      try { await navigator.clipboard.writeText(url); toast("Invite link copied."); } catch { toast(url); }
    };
    $("#composer").onsubmit = async e => {
      e.preventDefault();
      const t = $("#msg").value.trim(); if (!t) return;
      $("#msg").value = "";
      if (!(await act({ type: "chat", text: t }))) { $("#msg").value = t; return; }
      logChat(t);
    };
    $("#stage").addEventListener("click", onStageClick);
    $("#stage").addEventListener("input", onStageInput);
  }
  let leaveArm = 0;
  function confirmLeave() {
    if (Date.now() - leaveArm < 2500) return true;
    leaveArm = Date.now(); toast("Tap again to leave the room. You can rejoin with the code."); return false;
  }

  // phones stack the chat under the game, so a floating button jumps to it and counts new messages
  const stacked = window.matchMedia("(max-width: 860px)");
  function markChatSeen() { if (state && state.feed.length) chatSeenTs = state.feed[state.feed.length - 1].ts; }
  function updateChatBtn() {
    const b = $("#toChat"); if (!b || !state) return;
    if (chatVisible) markChatSeen();
    const n = state.feed.filter(e => e.k === "chat" && e.who !== myId && e.ts > chatSeenTs).length;
    const show = stacked.matches && !chatVisible;
    b.hidden = !show;
    const u = $("#unread"); u.hidden = !n; u.textContent = n > 9 ? "9+" : n;
    b.setAttribute("aria-label", n ? `Chat, ${n} new` : "Chat");
    document.body.classList.toggle("has-tochat", show);
  }
  stacked.addEventListener && stacked.addEventListener("change", updateChatBtn);

  // ---------------------------------------------------------------- render
  function role() {
    const me = G.P(state, myId);
    if (!me || me.spectator) return "watch";
    return state.hostId === myId ? "host" : "coach";
  }

  function render() {
    if (!code || !state) return renderHome();
    const s = state, r = role();
    const host = G.P(s, s.hostId);
    $("#codeBtn").textContent = code;
    $("#yr").textContent = {
      lobby: "Lobby", setup: "Setup", qa: "Setup · questions",
      write: `Year ${s.year} of ${C.YEARS}`, pitch: `Year ${s.year} of ${C.YEARS}`,
      shift: `World Shift · before Year ${s.year}`, end: "The end"
    }[s.phase] || "";
    renderLife(s);
    $("#life").onclick = () => $("#life").classList.toggle("open");
    renderStatus(s, r, host);
    const mySub = s.subs[myId];
    const key = [s.phase, s.year, r, s.hostId,
      s.phase === "write" ? (mySub ? "sent" : "draft") : "",
      s.phase === "lobby" ? s.players.map(p => p.id + p.name).join() : "",
      s.phase === "pitch" ? Object.keys(s.subs).join() : "",
      s.phase === "end" ? s.history.length : "",
      s.phase === "setup" && r !== "host" ? "" : ""].join("|");
    if (key !== lastKey) { lastKey = key; confirmPick = null; confirmClaim = null; renderStage(); }
    renderFeed(s);
    updateChatBtn();
  }

  function squares(target, lived) {
    const n = Math.max(target, lived), out = [];
    for (let i = 0; i < n; i++) out.push(`<i class="${i < Math.min(target, lived) ? "f" : i < target ? "e" : "x"}"></i>`);
    return out.join("") || `<span class="soft sm">0</span>`;
  }

  function renderLife(s) {
    const el = $("#life");
    if (!s.setup) { el.hidden = true; return; }
    el.hidden = false;
    const host = G.P(s, s.hostId);
    const next = s.setup.milestones.filter(m => m.y >= s.year && s.phase !== "end");
    el.innerHTML = `
      <div class="dir"><span class="soft">${esc(host ? host.name : "Host")}'s Life Direction</span><b>${esc(s.setup.dir)}</b></div>
      <div class="vals">${VK.map(k => `<div class="val"><span>${VNAME[k]} <b>${s.progress[k]}/${s.setup.coins[k]}</b></span><div class="sq">${squares(s.setup.coins[k], s.progress[k])}</div></div>`).join("")}</div>
      <div class="mss"><span class="soft">Milestones</span>${s.setup.milestones.map(m => `<span class="ms ${s.phase === "end" || m.y < s.year - (s.phase === "shift" ? 1 : 0) ? "done" : ""}">Y${m.y}→${m.y + 1} ${esc(m.t)}</span>`).join("") || `<span class="soft">none</span>`}${next.length ? "" : ""}</div>`;
  }

  function renderStatus(s, r, host) {
    const el = $("#status");
    let t = "";
    if (s.phase === "write") {
      const cs = G.coaches(s);
      t = `<div class="who">${cs.map(p => `<span class="${s.subs[p.id] ? "ok" : ""}">${esc(p.name)} ${s.subs[p.id] ? "✓" : "…"}</span>`).join("")}</div>`;
    }
    if (s.timer && s.timer.ends > Date.now() - 1500) t += `<div class="timer" id="timer" data-ends="${s.timer.ends}" data-label="${esc(s.timer.label)}"></div>`;
    el.innerHTML = t;
    tick();
  }
  function tick() {
    const el = $("#timer"); if (!el) return;
    const left = Math.max(0, Math.round((+el.dataset.ends - Date.now()) / 1000));
    el.textContent = `${el.dataset.label} ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
    el.classList.toggle("over", left === 0);
  }
  setInterval(tick, 250);

  // ---------------------------------------------------------------- pieces
  function cone(n) {
    const pts = { 3: "16,120 392,8 392,232", 2: "16,120 392,48 392,192", 1: "16,120 392,88 392,152" };
    return `<svg class="cone" viewBox="0 0 400 240" aria-hidden="true">${[3, 2, 1].map(l => `<polygon points="${pts[l]}" class="${l === n ? "on" : ""}"/>`).join("")}<circle cx="16" cy="120" r="12"/></svg>`;
  }
  function chip(code, extra = "") {
    const c = G.card(code);
    return `<span class="chip l${c.n} ${extra}"><b>${c.code}</b> ${c.v.name} · ${c.l.name}</span>`;
  }
  function proposal(id, sub, opts = {}) {
    const p = G.P(state, id);
    return `<article class="prop">
      <header><b>${esc(p ? p.name : "Coach")}</b>${chip(sub.card)}</header>
      <p><span class="soft">Cause</span>${esc(sub.cause)}</p>
      <p><span class="soft">Effect</span>${esc(sub.effect)}</p>
      ${opts.pick ? `<button class="btn" data-act="pick" data-id="${esc(id)}">${confirmPick === id ? "Tap again to choose this future" : "Choose this future"}</button>` : ""}
    </article>`;
  }
  function handGrid(hand, sel) {
    const counts = {};
    hand.forEach(c => { counts[c] = (counts[c] || 0) + 1; });
    return `<div class="hand">${G.CODES.filter(c => counts[c]).map(c => {
      const k = G.card(c);
      return `<button class="mini l${k.n} ${sel === c ? "sel" : ""}" data-act="card" data-card="${c}" aria-pressed="${sel === c}">
        <b>${c}</b><span>${k.v.name}</span><small>${k.l.name.split(" ")[0]}</small>${counts[c] > 1 ? `<em>×${counts[c]}</em>` : ""}</button>`;
    }).join("")}</div>`;
  }
  function milestoneRows(ms, minYear, prefix) {
    const opts = y => Array.from({ length: C.YEARS - minYear }, (_, i) => i + minYear).map(v => `<option value="${v}" ${v === +y ? "selected" : ""}>Year ${v} → ${v + 1}</option>`).join("");
    return ms.map((m, i) => `<div class="msrow">
      <select data-f="${prefix}.${i}.y" aria-label="When">${opts(m.y)}</select>
      <input data-f="${prefix}.${i}.t" maxlength="140" value="${esc(m.t)}" placeholder="e.g. Move to Berlin" aria-label="Milestone">
      <button class="x" data-act="msdel" data-p="${prefix}" data-i="${i}" aria-label="Remove milestone">×</button>
    </div>`).join("");
  }

  // ---------------------------------------------------------------- stages
  function renderStage() {
    const s = state, r = role(), el = $("#stage");
    const host = G.P(s, s.hostId), me = G.P(s, myId);
    const hostName = host ? esc(host.name) : "The Host";
    let h = "";

    if (s.phase === "lobby") {
      const link = location.origin + location.pathname + "#" + code;
      h = `<div class="panel">
        <h2>Room <span class="big">${esc(code)}</span></h2>
        <p class="soft">Share the code or the link. 2 to 6 players: one Host and up to 5 Life Coaches.</p>
        <button class="btn ghost sm" data-act="copy" data-v="${esc(link)}">Copy invite link</button>
        <ul class="players">${s.players.map(p => `<li>
          <span>${esc(p.name)}${p.id === myId ? ` <em class="soft">(you)</em>` : ""}</span>
          ${p.id === s.hostId ? `<span class="tag">Host</span>` : `<button class="btn ghost sm" data-act="host" data-id="${esc(p.id)}">Make Host</button>`}
          ${p.id !== myId ? `<button class="x" data-act="remove" data-id="${esc(p.id)}" aria-label="Remove ${esc(p.name)}">×</button>` : ""}
        </li>`).join("")}</ul>
        <p class="soft">The Host is the person whose future you play. Pick them, then start.</p>
        <button class="btn" data-act="start" ${r === "watch" ? "disabled" : ""}>Start the game</button>
      </div>`;
    }

    else if (s.phase === "setup" && r === "host") {
      if (!draft.setup) draft.setup = { dir: "", why: "", coins: { T: 3, M: 3, H: 4 }, ms: [{ y: 2, t: "" }, { y: 5, t: "" }] };
      const d = draft.setup, sum = d.coins.T + d.coins.M + d.coins.H;
      h = `<div class="panel">
        <h2>Set up your future</h2>
        <label for="s-dir">1. Life Direction</label>
        <p class="soft sm">One sentence about the life you're heading toward. A job can be part of it, but doesn't have to be.</p>
        <textarea id="s-dir" data-f="setup.dir" maxlength="160" rows="2" placeholder="e.g. Live abroad and start a family by 30">${esc(d.dir)}</textarea>
        <label>2. Split 10 coins</label>
        <p class="soft sm">What do you want your life to be made of?</p>
        <div class="coins">${VK.map(k => `<div class="coin"><span>${VNAME[k]}</span>
          <button class="step" data-act="coin" data-k="${k}" data-d="-1" aria-label="Less ${VNAME[k]}">−</button>
          <b>${d.coins[k]}</b>
          <button class="step" data-act="coin" data-k="${k}" data-d="1" aria-label="More ${VNAME[k]}">+</button></div>`).join("")}</div>
        <p class="sum ${sum === 10 ? "" : "bad"}">${sum} of 10 coins used</p>
        <label for="s-why">Why this split?</label>
        <textarea id="s-why" data-f="setup.why" maxlength="400" rows="3" placeholder="Tell the coaches the story behind your coins">${esc(d.why)}</textarea>
        <label>3. Milestones (${C.MIN_MILESTONES}–${C.MAX_MILESTONES}, one per year)</label>
        <p class="soft sm">Big moments you plan. They happen between two years, and you can move them later.</p>
        ${milestoneRows(d.ms, 1, "setup.ms")}
        ${d.ms.length < C.MAX_MILESTONES ? `<button class="btn ghost sm" data-act="msadd" data-p="setup.ms">Add milestone</button>` : ""}
        <button class="btn" data-act="setup">Share with the coaches</button>
      </div>`;
    }

    else if (s.phase === "setup") {
      h = `<div class="panel"><h2>${hostName} is setting up their future</h2>
        <p>They're choosing a Life Direction, splitting 10 coins across Time, Money and Health, and planning milestones.</p>
        ${me && me.hand && me.hand.length ? `<h3>Your hand</h3>${handGrid(me.hand)}<p class="soft sm">You play one card each year. A card is used up once played, winner or not.</p>` : ""}
      </div>`;
    }

    else if (s.phase === "qa") {
      const st = s.setup;
      h = `<div class="panel">
        <h2>Get to know ${hostName}'s future</h2>
        <p class="quote">${esc(st.dir)}</p>
        <div class="coinsum">${VK.map(k => `<div><b>${st.coins[k]}</b><span>${VNAME[k]}</span></div>`).join("")}</div>
        ${st.why ? `<p><span class="soft">Why: </span>${esc(st.why)}</p>` : ""}
        <h3>Milestones</h3><ul class="plain">${st.milestones.map(m => `<li>Between Year ${m.y} and ${m.y + 1}: ${esc(m.t)}</li>`).join("")}</ul>
        <p class="note">${r === "host" ? "Answer the coaches' questions. When everyone understands what you want, start Year 1." : "Ask about the coins, the fears and the hopes behind them. The better you understand them, the better your pitches."}</p>
        ${r === "host" || s.creator === myId ? `<button class="btn" data-act="begin">Start Year 1</button>` : ""}
      </div>`;
    }

    else if (s.phase === "write" && r === "coach" && !s.subs[myId]) {
      if (!draft.w || draft.w.year !== s.year) draft.w = { year: s.year, card: "", cause: "", effect: "" };
      const d = draft.w, c = d.card && me.hand.includes(d.card) ? G.card(d.card) : null;
      h = `<div class="panel">
        <h2>Year ${s.year}: propose a future</h2>
        <p class="soft">Pick one card, then write what happens to ${hostName} this year.</p>
        ${handGrid(me.hand, d.card)}
        ${c ? `<div class="picked l${c.n}"><div>${cone(c.n)}</div><div><b>${c.v.name} · ${c.l.name}</b><p>${esc(c.prompt)}</p><p class="sm">${esc(c.l.rule)}</p></div></div>` : `<p class="note">Choose a card above.</p>`}
        <label for="w-cause">Cause: what happens</label>
        <textarea id="w-cause" data-f="w.cause" maxlength="280" rows="2" placeholder="e.g. Take a second job to save for a flat">${esc(d.cause)}</textarea>
        <label for="w-effect">Effect: what it does to their life</label>
        <textarea id="w-effect" data-f="w.effect" maxlength="280" rows="2" placeholder="e.g. Savings go up, they barely see their partner">${esc(d.effect)}</textarea>
        <button class="btn" data-act="submit">Send proposal</button>
        <p class="soft sm">Proposals stay hidden until everyone has sent one.</p>
      </div>`;
    }

    else if (s.phase === "write" && r === "coach") {
      h = `<div class="panel"><h2>Your proposal is in</h2>${proposal(myId, s.subs[myId])}
        <button class="btn ghost sm" data-act="unsubmit">Edit it</button>
        <p class="soft">Waiting for the others. Everyone's proposal is revealed together.</p></div>`;
    }

    else if (s.phase === "write") {
      h = `<div class="panel"><h2>Year ${s.year}: the coaches are writing</h2>
        <p>Each coach is picking a card and writing a future for ${r === "host" ? "you" : hostName}. They all appear at once.</p>
        ${r === "host" || s.creator === myId ? `<button class="btn ghost" data-act="reveal">Reveal now</button><p class="soft sm">Use this if someone is stuck. Coaches who haven't sent skip this year.</p>` : ""}
      </div>`;
    }

    else if (s.phase === "pitch") {
      const ids = G.coaches(s).map(p => p.id).filter(id => s.subs[id]);
      h = `<div class="panel">
        <h2>Year ${s.year}: pitch and debate</h2>
        <p class="soft">Each coach pitches for 1 minute. Then debate: poke holes, defend, ask questions.${r === "host" ? " Then choose one future." : ""}</p>
        <div class="timers"><button class="btn ghost sm" data-act="timer" data-l="Pitch" data-s="${C.PITCH_SECONDS}">Pitch ${C.PITCH_SECONDS / 60} min</button>
        <button class="btn ghost sm" data-act="timer" data-l="Debate" data-s="${C.DEBATE_SECONDS}">Debate ${C.DEBATE_SECONDS / 60} min</button>
        <button class="btn ghost sm" data-act="timer" data-s="0">Stop timer</button></div>
        ${r === "host" ? `<p class="note">You still need: ${VK.map(k => `${VNAME[k]} <b>${Math.max(0, s.setup.coins[k] - s.progress[k])}</b>`).join(" · ")}</p>` : ""}
        <div class="props">${ids.map(id => proposal(id, s.subs[id], { pick: r === "host" })).join("")}</div>
      </div>`;
    }

    else if (s.phase === "shift") {
      const sh = s.shift;
      if (!draft.sh || draft.sh.year !== s.year) draft.sh = { year: s.year, ms: s.setup.milestones.filter(m => m.y >= s.year - 1).map(m => ({ ...m })) };
      h = `<div class="panel">
        <h2>The world shifts</h2>
        <div class="wcard"><div class="wtop"><span>World Shift</span><b>${sh.n}</b></div><p class="wt">${esc(sh.title)}</p><p>${esc(sh.text)}</p></div>
        <p class="note">Talk it through: what does this change for ${hostName}'s life?</p>
        ${r === "host" ? `<h3>Your milestones</h3><p class="soft sm">Keep, move, delay or change any that haven't happened yet.</p>
          ${milestoneRows(draft.sh.ms, Math.max(1, s.year - 1), "sh.ms")}
          ${draft.sh.ms.length + s.setup.milestones.filter(m => m.y < s.year - 1).length < C.MAX_MILESTONES ? `<button class="btn ghost sm" data-act="msadd" data-p="sh.ms">Add milestone</button>` : ""}
          <button class="btn" data-act="shiftDone">Start Year ${s.year}</button>`
          : `<p class="soft">${hostName} may change their milestones, then starts Year ${s.year}.</p>`}
      </div>`;
    }

    else if (s.phase === "end") {
      const win = G.hostWins(s, C);
      const ranked = G.coaches(s).slice().sort((a, b) => b.score - a.score);
      const top = ranked.length ? ranked[0].score : 0;
      h = `<div class="panel">
        <h2>${C.YEARS} years later</h2>
        <div class="pvl">${VK.map(k => `<div><span>${VNAME[k]}</span><div class="bars"><i class="plan" style="width:${s.setup.coins[k] * 10}%"></i><i class="lived" style="width:${Math.min(100, s.progress[k] * 10)}%"></i></div><b>${s.progress[k]} / ${s.setup.coins[k]}</b></div>`).join("")}
          <p class="soft sm"><i class="key plan"></i> plan &nbsp; <i class="key lived"></i> lived</p></div>
        <p class="verdict">${win ? `${hostName} lived the life they planned.` : `${hostName}'s life drifted from the plan.`}</p>
        <h3>Life Coaches</h3>
        <ol class="rank">${ranked.map(p => `<li class="${p.score === top && top > 0 ? "top" : ""}"><span>${esc(p.name)}</span><b>${p.score}</b></li>`).join("")}</ol>
        <h3>The ${C.YEARS} years</h3>
        <ol class="story">${s.history.map(x => `<li><b>Y${x.year}</b> ${chip(x.card)}<span class="tx">${esc(x.cause)} → ${esc(x.effect)}</span></li>`).join("")}</ol>
        <h3>Reflect together</h3>
        <ol class="reflect">
          <li><b>The story.</b> Tell the ${C.YEARS} years in three sentences.</li>
          <li><b>Reality check.</b> Is this a life you want? Which moments would you keep, and which would you avoid? Which risks could you prepare for now?</li>
          <li><b>From speculation to action.</b> Prepare: what skill or foundation could you start today? Adjust: what would you change to fit your real life? Try: what small test can you run in the next 1–3 months?</li>
        </ol>
        <p class="soft sm">Answer in the chat so the group keeps a record.</p>
        ${r === "host" || s.creator === myId ? `<button class="btn ghost" data-act="again">Play again</button>` : ""}
      </div>`;
    }

    if (r === "watch" && s.phase !== "lobby") {
      const seats = s.players.filter(p => !p.spectator);
      h = `<div class="panel claim">
        <h2>You're watching</h2>
        <p>The game had already started when you joined. Were you already playing on another phone or browser? Tap your name to get your seat back.</p>
        <div class="seats">${seats.map(p => `<button class="btn ghost sm" data-act="claim" data-id="${esc(p.id)}">${confirmClaim === p.id ? `Tap again: I'm ${esc(p.name)}` : `I'm ${esc(p.name)}`}${p.id === s.hostId ? " (Host)" : ""}</button>`).join("")}</div>
      </div>` + h;
    }
    el.innerHTML = h;
  }

  // ---------------------------------------------------------------- feed
  function renderFeed(s) {
    const sig = s.feed.length + ":" + (s.feed.length ? s.feed[s.feed.length - 1].ts : 0);
    if (sig === lastFeed) return;
    lastFeed = sig;
    const f = $("#feed");
    const near = f.scrollHeight - f.scrollTop - f.clientHeight < 80;
    f.innerHTML = s.feed.map(e => {
      if (e.k === "chat") return `<li class="msg ${e.who === myId ? "me" : ""}"><b>${esc(e.name)}</b><p>${esc(e.text)}</p></li>`;
      if (e.k === "prop") return `<li class="msg card ${e.who === myId ? "me" : ""}"><b>${esc(e.name)}</b>${chip(e.card)}<p><span class="soft">Cause</span> ${esc(e.cause)}</p><p><span class="soft">Effect</span> ${esc(e.effect)}</p></li>`;
      if (e.k === "win") return `<li class="win"><b>Year ${e.year} → ${esc(e.name)}'s future</b>${chip(e.card)}<p>${esc(e.cause)} → ${esc(e.effect)}</p></li>`;
      if (e.k === "shift") return `<li class="shiftmsg"><b>World Shift: ${esc(e.title)}</b><p>${esc(e.text)}</p></li>`;
      if (e.k === "mile") return `<li class="mile"><b>Milestone</b><p>${esc(e.text)}</p></li>`;
      if (e.k === "year") return `<li class="yearmsg">${esc(e.text)}</li>`;
      if (e.k === "setup") return `<li class="setupmsg"><b>Life Direction</b><p>${esc(e.dir)}</p><p>${VK.map(k => `${VNAME[k]} ${e.coins[k]}`).join(" · ")}</p>${e.why ? `<p class="soft">${esc(e.why)}</p>` : ""}<p class="soft">${e.milestones.map(m => `Y${m.y}→${m.y + 1} ${esc(m.t)}`).join(" · ")}</p></li>`;
      return `<li class="sys">${esc(e.text)}</li>`;
    }).join("");
    if (near || f.dataset.first !== "1") { f.scrollTop = f.scrollHeight; f.dataset.first = "1"; }
  }

  // ---------------------------------------------------------------- input
  function setPath(path, val) {
    const parts = path.split("."); let o = draft;
    for (let i = 0; i < parts.length - 1; i++) o = o[parts[i]];
    const last = parts[parts.length - 1];
    o[last] = last === "y" ? +val : val;
  }
  function getPath(path) { return path.split(".").reduce((o, k) => o[k], draft); }
  function onStageInput(e) { const f = e.target.dataset.f; if (f) setPath(f, e.target.value); }

  async function onStageClick(e) {
    const b = e.target.closest("[data-act]"); if (!b) return;
    const a = b.dataset.act;
    if (a === "copy") { try { await navigator.clipboard.writeText(b.dataset.v); toast("Invite link copied."); } catch { toast(b.dataset.v); } return; }
    if (a === "host") return act({ type: "setHost", target: b.dataset.id });
    if (a === "remove") return act({ type: "remove", target: b.dataset.id });
    if (a === "start") return act({ type: "start" });
    if (a === "coin") {
      const c = draft.setup.coins, k = b.dataset.k, d = +b.dataset.d;
      const sum = c.T + c.M + c.H;
      if (d > 0 && sum >= 10) { toast("All 10 coins are used. Take one from another value first."); return; }
      c[k] = Math.max(0, Math.min(10, c[k] + d));
      return renderStage();
    }
    if (a === "msadd") {
      const list = getPath(b.dataset.p), used = list.map(m => m.y);
      const min = b.dataset.p === "sh.ms" ? Math.max(1, state.year - 1) : 1;
      let y = min; while (used.includes(y) && y < C.YEARS - 1) y++;
      list.push({ y, t: "" }); return renderStage();
    }
    if (a === "msdel") { getPath(b.dataset.p).splice(+b.dataset.i, 1); return renderStage(); }
    if (a === "setup") {
      const d = draft.setup;
      if (await act({ type: "setup", dir: d.dir, why: d.why, coins: d.coins, ms: d.ms })) draft.setup = null;
      return;
    }
    if (a === "begin") return act({ type: "begin" });
    if (a === "card") { draft.w.card = b.dataset.card; return renderStage(); }
    if (a === "submit") {
      const d = draft.w;
      if (!d.card) { toast("Pick a card first."); return; }
      return act({ type: "submit", card: d.card, cause: d.cause, effect: d.effect });
    }
    if (a === "unsubmit") {
      const sub = state.subs[myId];
      if (sub) draft.w = { year: state.year, card: sub.card, cause: sub.cause, effect: sub.effect };
      return act({ type: "unsubmit" });
    }
    if (a === "reveal") return act({ type: "reveal" });
    if (a === "timer") return act({ type: "timer", label: b.dataset.l || "", secs: +b.dataset.s });
    if (a === "pick") {
      if (confirmPick !== b.dataset.id) { confirmPick = b.dataset.id; return renderStage(); }
      confirmPick = null;
      return act({ type: "pick", target: b.dataset.id });
    }
    if (a === "shiftDone") { if (await act({ type: "shiftDone", ms: draft.sh.ms })) draft.sh = null; return; }
    if (a === "again") return act({ type: "again" });
    if (a === "claim") {
      if (confirmClaim !== b.dataset.id) { confirmClaim = b.dataset.id; return renderStage(); }
      confirmClaim = null;
      const t = G.P(state, b.dataset.id);
      if (await act({ type: "claim", target: b.dataset.id }) && t) { myName = t.name; store.set(K("name"), myName); toast(`Welcome back, ${t.name}.`); }
      return;
    }
  }

  // ---------------------------------------------------------------- rules
  function openRules() { const d = $("#rules"); if (d.showModal) d.showModal(); else d.setAttribute("open", ""); }
  const closeRules = () => { const d = $("#rules"); if (d.close) d.close(); else d.removeAttribute("open"); };
  $("#rulesClose").onclick = closeRules;
  if ($("#rulesX")) $("#rulesX").onclick = closeRules;
  $("#rules").addEventListener("click", e => { if (e.target.id === "rules") closeRules(); });

  window.addEventListener("hashchange", () => {
    const c = location.hash.slice(1).toUpperCase();
    if (!c || c === code) return;
    if (myName) enter(c); else if (!code) renderHome();
  });

  // boot
  const start = location.hash.slice(1).toUpperCase();
  if (start.length === 4 && myName) enter(start); else renderHome();
})();
