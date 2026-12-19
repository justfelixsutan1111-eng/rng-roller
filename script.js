"use strict";

(() => {
  const $ = id => document.getElementById(id);
  const SUPABASE_URL = "https://kmfkxqmlqgzkliwvymqt.supabase.co";
  const SUPABASE_KEY = "sb_publishable_86GvLS4RCfnTDElX6Am8_g_uqNGV5U9";
  const sb = window.supabase?.createClient(SUPABASE_URL, SUPABASE_KEY) || null;

  const LIMIT = Number.MAX_SAFE_INTEGER;
  const AUTO_COST = 350;
  const CINEMATIC_MIN = 4;
  const FOCUS_WIDTH = 0.10;
  const USER_RE = /^[A-Za-z0-9_]{3,20}$/;
  const toAuthEmail = name => name.trim().toLowerCase() + "@rngroller.local";


  const rarities = [
    ["Common",       680000,     3, "#c4cede"],
    ["Uncommon",     210000,     6, "#78e8be"],
    ["Rare",          75000,    15, "#7bbdff"],
    ["Epic",          24000,    45, "#be9cff"],
    ["Legendary",      7500,   140, "#ffd48a"],
    ["Mythic",         2400,   450, "#ff98c8"],
    ["Exotic",          750,  1200, "#ff6b8b"],
    ["Divine",          240,  3500, "#7af0ff"],
    ["Celestial",        90, 10000, "#a38bff"],
    ["Transcendent",     20, 35000, "#fff099"]
  ];

  // Hidden difficulty curve
  const stages = [[0,1], [5,2], [14,4], [28,8], [48,18]];

  // Focus Width removed
  const shop = {
    luck:     ["Luck",           30, 20, Infinity],
    speed:    ["Auto Speed",     80, 95, 10],
    reserve:  ["Focus Reserve",  70, 70, 5],
    recovery: ["Focus Recovery", 65, 65, 6]
  };
  const keys = Object.keys(shop);
  const boolPrefs = ["rollAnimation", "reducedMotion", "confirmReset", "pauseOutsideGame", "sfxEnabled", "globalToasts"];
  const tabs = Array.from(document.querySelectorAll("nav [data-page]"));
  const deviceMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const focusHelp = "Stop the needle in green. Aim for the pale center for a perfect hit.";

  const int = v => Number.isSafeInteger(v) && v >= 0;
  const num = n => Number(n || 0).toLocaleString();
  const cash = n => "$" + num(n);
  const times = n => Number(n.toFixed(2)) + "×";
  const sum = a => a.reduce((x, y) => x + y, 0);
  const percent = p => (100 * p).toFixed(p < .001 ? 4 : 2) + "%";
  const buffer = new Uint32Array(1);
  const random = () => crypto.getRandomValues(buffer)[0] / 4294967296;
  const notice = text => { $("notice").textContent = text; };

  function fresh() {
    return {
      version: 7,
      coins: 0, earned: 0, spent: 0, manual: 0, automatic: 0,
      attempts: 0, focusHits: 0, perfects: 0,
      charges: 0, multiplier: 1, focusReady: 0, autoOwned: false,
      settings: {
        rollAnimation: true, reducedMotion: false, confirmReset: true,
        pauseOutsideGame: false, autoStopMinRarity: 5,
        sfxEnabled: true, sfxVolume: 60, globalToasts: true
      },
      levels: { luck: 0, speed: 0, reserve: 0, recovery: 0 },
      collection: Array(10).fill(0)
    };
  }

  function valid(data) {
    if (!data || data.version !== 7 || !data.settings || !data.levels) return false;
    const counts = ["coins","earned","spent","manual","automatic","attempts","focusHits","perfects","charges","focusReady"];
    if (!counts.every(k => int(data[k]))) return false;
    if (typeof data.autoOwned !== "boolean") return false;
    if (!boolPrefs.every(k => typeof data.settings[k] === "boolean")) return false;
    if (!int(data.settings.sfxVolume) || data.settings.sfxVolume > 100) return false;
    const stop = data.settings.autoStopMinRarity;
    if (!int(stop) || stop >= rarities.length) return false;
    if (!keys.every(k => int(data.levels[k]) && data.levels[k] <= shop[k][3])) return false;
    if (data.levels.luck > 1e8 || (!data.autoOwned && data.levels.speed)) return false;
    const c = data.collection;
    if (!Array.isArray(c) || c.length !== 10 || !c.every(int)) return false;
    if (!int(data.manual + data.automatic) || sum(c) !== data.manual + data.automatic) return false;
    if (sum(c.map((n, i) => n * rarities[i][2])) !== data.earned) return false;
    if (data.focusHits > data.attempts || data.perfects > data.focusHits) return false;
    if (data.charges > 5 + data.levels.reserve) return false;
    if (data.charges ? ![2, 3.5].includes(data.multiplier) : data.multiplier !== 1) return false;
    return data.earned - data.spent === data.coins;
  }

  // ---------- Web Audio SFX ----------
  let audioCtx = null;
  let lastAutoSfx = 0;
  function tone(freq, dur, type = "sine", vol = 0.25, delay = 0, slideTo = null) {
    if (!s.settings.sfxEnabled || s.settings.sfxVolume <= 0) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === "suspended") audioCtx.resume();
      const t = audioCtx.currentTime + delay;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      const peak = Math.max(0.001, vol * (s.settings.sfxVolume / 100) * 0.35);
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t);
      if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(peak, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(t);
      osc.stop(t + dur + 0.02);
    } catch {}
  }

  const sfx = {
    roll(tier, isAuto) {
      const now = performance.now();
      if (isAuto && now - lastAutoSfx < 95) return;
      if (isAuto) lastAutoSfx = now;
      tone(290 + tier * 75, isAuto ? 0.045 : 0.085, "triangle", isAuto ? 0.14 : 0.26, 0, 220 + tier * 95);
    },
    rare(tier) {
      const notes = tier >= 7 ? [392, 523, 659, 784, 1046] : [330, 440, 554, 659];
      notes.forEach((f, idx) => tone(f, 0.36, "triangle", 0.35, idx * 0.085));
    },
    buy() { tone(440, 0.07, "sine", 0.25); tone(660, 0.11, "sine", 0.25, 0.055); },
    hit() { tone(523, 0.09, "sine", 0.28); tone(784, 0.14, "sine", 0.28, 0.07); },
    perfect() { tone(587, 0.09, "triangle", 0.32); tone(880, 0.11, "triangle", 0.32, 0.06); tone(1174, 0.22, "triangle", 0.32, 0.12); },
    miss() { tone(230, 0.16, "sawtooth", 0.16, 0, 145); },
    tab() { tone(480, 0.04, "sine", 0.12, 0, 560); }
  };

  // ---------- Game State ----------
  let s = fresh();
  let page = "game", auto = false, stopped = false;
  let selected = null, challenge = null, film = null, pulse = null;
  let credit = 0, last = performance.now(), lastNeedle = last, paint = 0, cooldown = 0;

  // Cloud & Global state
  let cloudUser = null, username = "", authMode = "login";
  let lastCloudJson = "", cloudBusy = false, syncTimer = 0;
  let globalSort = "earned", worldCounts = Array(10).fill(0), feedItems = [];
  let feedChannel = null, toastTimer = 0, checkTimer = 0, lastCheckSeq = 0;
  let signupNameOk = false, claimNameOk = false;
  let statView = "share", statSort = "rarity";

  const cps = () => 2 + s.levels.speed;
  const charges = () => 5 + s.levels.reserve;
  const recovery = () => 12000 - 1000 * s.levels.recovery;
  const baseLuck = () => 1 + .1 * s.levels.luck;
  const luck = () => baseLuck() * s.multiplier;
  const weights = () => rarities.map((r, i) => r[1] * (i ? luck() : 1));
  const still = () => s.settings.reducedMotion || deviceMotion.matches;
  const moving = () => s.settings.rollAnimation && !still();
  const ready = () => Boolean(cloudUser && username);
  const locked = () => document.hidden || !!film || !ready() || $("cloudModal").open;
  const playable = () => !locked() && page === "game";
  const autoActive = () => auto && !locked() && !challenge && (!s.settings.pauseOutsideGame || page === "game");

  function resetClock() { credit = 0; last = performance.now(); }
  const owned = () => sum(keys.map(k => s.levels[k]));
  const stageAt = n => stages.reduce((ix, st, i) => n >= st[0] ? i : ix, 0);
  const price = k => (shop[k][1] + shop[k][2] * s.levels[k]) * stages[stageAt(owned())][1];

  function luckCost(count) {
    let n = owned(), level = s.levels.luck, cost = 0;
    while (count > 0) {
      const i = stageAt(n), next = stages[i + 1]?.[0] ?? Infinity;
      const take = Math.min(count, next - n);
      cost += take * (30 + 20 * level + 10 * (take - 1)) * stages[i][1];
      if (!int(cost)) return Infinity;
      n += take; level += take; count -= take;
    }
    return cost;
  }
  function maxLuck() {
    let lo = 0, hi = 1;
    while (luckCost(hi) <= s.coins) hi *= 2;
    while (hi - lo > 1) {
      const mid = Math.floor((lo + hi) / 2);
      if (luckCost(mid) <= s.coins) lo = mid; else hi = mid;
    }
    return lo;
  }

  function make(tag, text, cls) {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    if (cls) el.className = cls;
    return el;
  }
  function rows(el, items) {
    el.replaceChildren(...items.map(([k, v]) => {
      const row = make("div"); row.append(make("dt", k), make("dd", v)); return row;
    }));
  }

  function showToast(text, color = "#a8ddff") {
    const t = $("liveToast");
    t.textContent = text;
    t.style.borderColor = color;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 3800);
  }

  // ---------- Cloud Modal & Auth ----------
  function openModal(mandatory = false) {
    const m = $("cloudModal");
    $("closeCloudModal").hidden = mandatory;
    updateCloudUI();
    if (!m.open) {
      if (typeof m.showModal === "function") m.showModal();
      else m.setAttribute("open", "");
    }
  }
  function closeModal() {
    if (!ready()) return;
    const m = $("cloudModal");
    if (m.open) {
      if (typeof m.close === "function") m.close();
      else m.removeAttribute("open");
    }
    resetClock();
    render();
  }
  $("cloudModal").addEventListener("cancel", e => { if (!ready()) e.preventDefault(); });
  $("closeCloudModal").onclick = closeModal;
  $("accountPill").onclick = () => openModal(!ready());
  $("openCloudModal").onclick = () => openModal(!ready());

  function setAuthMode(mode) {
    authMode = mode;
    $("modeLogin").setAttribute("aria-pressed", String(mode === "login"));
    $("modeSignup").setAttribute("aria-pressed", String(mode === "signup"));
    $("userCheck").textContent = "";
    $("userCheck").className = "check";
    $("cloudSubmit").textContent = mode === "signup" ? "Create account" : "Log in";
  }
  $("modeLogin").onclick = () => setAuthMode("login");
  $("modeSignup").onclick = () => setAuthMode("signup");

  function setCloudStatus(msg) {
    if (msg) $("cloudStatus").textContent = msg;
    updateCloudUI();
  }

  function updateCloudUI() {
    const signedIn = Boolean(cloudUser);
    const complete = ready();
    $("accountPill").textContent = complete ? "@" + username : "Sign in";
    $("settingsCloudBadge").textContent = complete ? "@" + username : "Signed out";
    $("settingsCloudSummary").textContent = complete
      ? "Signed in as @" + username + "."
      : "Account required to play and sync progress.";
    $("cloudAuth").hidden = signedIn;
    $("cloudClaim").hidden = !signedIn || complete;
    $("cloudConnected").hidden = !complete;
    if (complete) {
      rows($("cloudInfo"), [
        ["Username", "@" + username],
        ["Lifetime money", cash(s.earned)],
        ["Total rolls", num(s.manual + s.automatic)]
      ]);
    }
  }

  function bindUsernameCheck(inputEl, labelEl, onResult, onlySignup = false) {
    inputEl.addEventListener("input", () => {
      const val = inputEl.value.trim();
      onResult(false);
      clearTimeout(checkTimer);
      if (onlySignup && authMode !== "signup") return;
      if (!val) { labelEl.textContent = ""; labelEl.className = "check"; return; }
      if (!USER_RE.test(val)) {
        labelEl.textContent = "Use 3–20 letters, numbers, or underscores.";
        labelEl.className = "check bad";
        return;
      }
      labelEl.textContent = "Checking availability...";
      labelEl.className = "check";
      const seq = ++lastCheckSeq;
      checkTimer = setTimeout(async () => {
        if (!sb) return;
        if (onlySignup && authMode !== "signup") return;
        const { data, error } = await sb.rpc("is_username_available", { check_name: val });
        if (seq !== lastCheckSeq || (onlySignup && authMode !== "signup")) return;
        if (error) { labelEl.textContent = "Could not check username."; labelEl.className = "check bad"; return; }
        onResult(Boolean(data));
        labelEl.textContent = data ? "Available" : "Taken";
        labelEl.className = "check " + (data ? "ok" : "bad");
      }, 320);
    });
  }
  bindUsernameCheck($("cloudUser"), $("userCheck"), ok => {
    if (authMode !== "signup") {
      $("userCheck").textContent = "";
      $("userCheck").className = "check";
      signupNameOk = false;
      return;
    }
    signupNameOk = ok;
  }, true);
  bindUsernameCheck($("claimUser"), $("claimCheck"), ok => { claimNameOk = ok; });

  function scheduleSync() {
    if (!sb || !ready()) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => pushCloud(false), 3000);
  }

  async function forceSignOut(msg) {
    try { await sb.auth.signOut({ scope: "local" }); } catch {}
    cloudUser = null;
    username = "";
    lastCloudJson = "";
    resetViewToFresh(false);
    setAuthMode("signup");
    setCloudStatus(msg);
    openModal(true);
  }

  async function pushCloud(force = false) {
    if (!sb || !ready()) return false;
    if (cloudBusy && !force) return false;
    clearTimeout(syncTimer); syncTimer = 0;
    const json = JSON.stringify(s);
    if (!force && json === lastCloudJson) return true;

    cloudBusy = true;
    try {
      const bestRarity = Math.max(0, s.collection.map(Boolean).lastIndexOf(true));
      const { error } = await sb.from("player_saves").upsert({
        user_id: cloudUser.id,
        username,
        save_data: s,
        best_rarity: bestRarity,
        lifetime_earned: s.earned,
        total_rolls: s.manual + s.automatic,
        updated_at: new Date().toISOString()
      });
      if (error) throw error;
      lastCloudJson = json;
      setCloudStatus("Synced @" + username + " · " + new Date().toLocaleTimeString());
      return true;
    } catch (err) {
      if ((err.message || "").includes("player_saves_user_id_fkey")) {
        await forceSignOut("Your old account was removed. Please create a new account.");
        return false;
      }
      setCloudStatus("Sync failed: " + (err.message || "check connection"));
      return false;
    } finally {
      cloudBusy = false;
    }
  }

  async function postRareDrop(rarityIndex) {
    if (!sb || !ready() || rarityIndex < CINEMATIC_MIN) return;
    try {
      await sb.from("rare_drops").insert({
        user_id: cloudUser.id,
        username,
        rarity_index: rarityIndex
      });
    } catch {}
  }

  function resetViewToFresh(keepSettings = true) {
    const settings = keepSettings ? { ...s.settings } : null;
    s = fresh();
    if (settings) s.settings = settings;
    auto = false; stopped = false; challenge = null; selected = null; cooldown = 0;
    resetClock();
    if (pulse) pulse.cancel();
    $("card").style.removeProperty("--drop-tone");
    $("rarity").textContent = "Ready?";
    $("rarity").style.color = "";
    $("dropLabel").textContent = "Your drop";
    $("reward").textContent = "Roll to discover your first rarity.";
    $("focusMsg").textContent = focusHelp;
    $("zone").style.width = $("perfect").style.width = $("needle").style.left = "0%";
    render();
  }

  async function pullCloud() {
    if (!sb || !cloudUser) return;
    setCloudStatus("Loading your cloud save...");
    try {
      const { data: authCheck, error: authErr } = await sb.auth.getUser();
      if (authErr || !authCheck?.user) {
        await forceSignOut("Your old account was removed. Please create a new account.");
        return;
      }

      const { data, error } = await sb
        .from("player_saves")
        .select("username, save_data")
        .eq("user_id", cloudUser.id)
        .maybeSingle();
      if (error) throw error;

      if (data?.username) {
        username = data.username;
        if (valid(data.save_data)) s = data.save_data;
        else s = fresh();
        auto = false; stopped = false; challenge = null; selected = null;
        cooldown = performance.now() + Math.min(12000, Math.max(0, s.focusReady - Date.now()));
        resetClock();
        lastCloudJson = JSON.stringify(s);
        setCloudStatus("Signed in as @" + username + ".");
        closeModal();
        startGlobalFeatures();
        render();
        return;
      }

      const pending = cloudUser.user_metadata?.username;
      if (pending && USER_RE.test(pending)) {
        const { data: avail } = await sb.rpc("is_username_available", { check_name: pending });
        if (avail) {
          username = pending;
          s = fresh();
          if (await pushCloud(true)) {
            closeModal();
            startGlobalFeatures();
            render();
            return;
          }
        }
      }
      username = "";
      setCloudStatus("Pick a unique username to start playing.");
      openModal(true);
    } catch (err) {
      setCloudStatus("Could not load cloud save: " + (err.message || "check connection"));
      openModal(true);
    }
  }

  // ---------- Global Leaderboard, Worldwide Counter, Live Feed ----------
  async function loadLeaderboard() {
    if (!sb || !ready()) return;
    const { data, error } = await sb.rpc("get_leaderboard", { sort_by: globalSort });
    const box = $("leaderboard");
    if (error || !data) {
      box.replaceChildren(make("p", "Could not load leaderboard."));
      return;
    }
    if (!data.length) {
      box.replaceChildren(make("p", "No players ranked yet."));
      return;
    }
    box.replaceChildren(...data.map((row, idx) => {
      const el = make("div", undefined, "lb-row" + (row.username.toLowerCase() === username.toLowerCase() ? " me" : ""));
      const left = make("div", undefined, "lb-left");
      left.append(make("span", "#" + (idx + 1), "rank"), make("span", "@" + row.username, "uname"));
      const val = make("span", "", "lb-val");
      if (globalSort === "rarity") {
        const r = rarities[row.best_rarity] || rarities[0];
        val.textContent = r[0];
        val.style.color = r[3];
      } else if (globalSort === "rolls") {
        val.textContent = num(row.total_rolls) + " rolls";
      } else {
        val.textContent = cash(row.lifetime_earned);
        val.style.color = "var(--gold)";
      }
      el.append(left, val);
      return el;
    }));
  }

  async function loadWorldCounts() {
    if (!sb || !ready()) return;
    const { data, error } = await sb.rpc("get_worldwide_rarity_counts");
    if (error || !Array.isArray(data)) return;
    worldCounts = data.map(n => Number(n) || 0);
    $("worldTotal").textContent = num(sum(worldCounts)) + " rolls";
    $("worldCounts").replaceChildren(...rarities.map((r, i) => {
      const cell = make("div", undefined, "world-cell");
      cell.style.setProperty("--tier", r[3]);
      const label = make("span", r[0]);
      label.style.color = r[3];
      cell.append(label, make("strong", num(worldCounts[i])));
      return cell;
    }));
    if (page === "game" && selected !== null) renderCollection();
  }

  function ago(iso) {
    const sec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
    if (sec < 60) return sec + "s ago";
    if (sec < 3600) return Math.floor(sec / 60) + "m ago";
    if (sec < 86400) return Math.floor(sec / 3600) + "h ago";
    return Math.floor(sec / 86400) + "d ago";
  }

  const FEED_LIMIT = 10, FEED_WINDOW_MS = 24 * 60 * 60 * 1000;
  const recentFeed = () => feedItems
    .filter(item => Date.now() - new Date(item.created_at).getTime() < FEED_WINDOW_MS)
    .slice(0, FEED_LIMIT);

  function renderFeed() {
    const box = $("rareFeed");
    const recent = recentFeed();
    if (!recent.length) {
      box.replaceChildren(make("p", "No Legendary+ drops in the last 24 hours. Be the first!"));
      return;
    }
    box.replaceChildren(...recent.map(item => {
      const r = rarities[item.rarity_index] || rarities[4];
      const row = make("div", undefined, "feed-row");
      row.style.setProperty("--tier", r[3]);
      const text = make("span");
      const name = make("strong", "@" + item.username);
      const tier = make("strong", " " + r[0]);
      tier.style.color = r[3];
      text.append(name, " pulled", tier);
      row.append(text, make("small", ago(item.created_at)));
      return row;
    }));
  }

  async function loadFeed() {
    if (!sb || !ready()) return;
    const since = new Date(Date.now() - FEED_WINDOW_MS).toISOString();
    const { data } = await sb
      .from("rare_drops")
      .select("username, rarity_index, created_at")
      .gte("created_at", since)
      .order("created_at", { ascending: false })
      .limit(FEED_LIMIT);
    if (data) { feedItems = data; renderFeed(); }
  }

  function startGlobalFeatures() {
    if (!sb || !ready()) return;
    loadLeaderboard();
    loadWorldCounts();
    loadFeed();
    if (feedChannel) { sb.removeChannel(feedChannel); feedChannel = null; }
    feedChannel = sb.channel("rare-drops-live")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "rare_drops" }, payload => {
        const drop = payload.new;
        if (!drop) return;
        feedItems.unshift(drop);
        if (feedItems.length > FEED_LIMIT) feedItems.length = FEED_LIMIT;
        renderFeed();
        const r = rarities[drop.rarity_index] || rarities[4];
        if (s.settings.globalToasts && drop.username.toLowerCase() !== username.toLowerCase()) {
          showToast("@" + drop.username + " pulled " + r[0] + "!", r[3]);
        }
      })
      .subscribe();
  }

  $("refreshGlobal").onclick = () => { loadLeaderboard(); loadWorldCounts(); loadFeed(); };
  document.querySelectorAll("[data-sort]").forEach(btn => {
    btn.onclick = () => {
      globalSort = btn.dataset.sort;
      document.querySelectorAll("[data-sort]").forEach(b => b.setAttribute("aria-pressed", String(b === btn)));
      loadLeaderboard();
    };
  });

  // ---------- Shop & Collection ----------
  function buy(k, bulk = false) {
    if (!playable() || challenge || s.levels[k] >= shop[k][3]) return;
    if (k === "speed" && !s.autoOwned) return;
    const count = bulk ? maxLuck() : 1;
    const cost = bulk ? luckCost(count) : price(k);
    if (!count || !int(cost) || cost > s.coins) return;
    s.coins -= cost; s.spent += cost; s.levels[k] += count;
    if (k === "speed") resetClock();
    sfx.buy();
    scheduleSync();
    render();
  }

  const buyViews = {};
  for (const k of keys) {
    const row = make("div", undefined, "shopRow");
    const info = make("div"), desc = make("small");
    const actions = make("div", undefined, "actions");
    const button = make("button");
    info.append(make("strong", shop[k][0]), desc);
    button.onclick = () => buy(k);
    actions.append(button);
    let max = null;
    if (k === "luck") {
      max = make("button", "Max");
      max.onclick = () => buy(k, true);
      actions.append(max);
    }
    row.append(info, actions);
    $("shop").append(row);
    buyViews[k] = { desc, button, max };
  }

  const cards = rarities.map((r, i) => {
    const b = make("button");
    b.onclick = () => { if (!locked()) { selected = selected === i ? null : i; renderCollection(); } };
    $("collection").append(b);
    return b;
  });
  $("close").onclick = () => {
    const old = selected; selected = null; renderCollection();
    if (old !== null) cards[old].focus();
  };

  function renderCollection() {
    $("found").textContent = s.collection.filter(Boolean).length + " / 10";
    cards.forEach((b, i) => {
      const found = s.collection[i] > 0;
      b.textContent = found ? rarities[i][0] : "???";
      b.style.setProperty("--tier", found ? rarities[i][3] : "#a1a8bb");
      b.setAttribute("aria-expanded", String(i === selected));
    });
    $("detail").hidden = selected === null;
    if (selected === null) return;
    const i = selected, r = rarities[i], n = s.collection[i], w = weights(), p = w[i] / sum(w);
    $("detailName").textContent = "Tier " + (i + 1) + " · " + (n ? r[0] : "Undiscovered");
    rows($("detailRows"), [
      ["Payout", n ? cash(r[2]) : "???"],
      ["Current odds", percent(p) + " · 1 in " + num(Math.round(1 / p))],
      ["Times found", num(n)],
      ["Found worldwide", num(worldCounts[i])],
      ["Total earned", n ? cash(n * r[2]) : "Undiscovered"]
    ]);
  }

  function meter(label, valueText, ratio, color) {
    const box = make("div", undefined, "meter");
    const top = make("div", undefined, "barTop");
    top.append(make("span", label), make("small", valueText));
    const bar = make("div", undefined, "bar"), fill = make("i");
    fill.style.width = (Math.max(0, Math.min(1, ratio)) * 100) + "%";
    fill.style.background = color;
    bar.append(fill); box.append(top, bar); return box;
  }

  function renderStats() {
    const total = s.manual + s.automatic;
    const best = s.collection.map(Boolean).lastIndexOf(true);
    const foundCount = s.collection.filter(Boolean).length;
    const w = weights(), wSum = sum(w);

    $("statRolls").textContent = num(total);
    $("statEarned").textContent = cash(s.earned);
    $("statAvg").textContent = cash(total ? +(s.earned / total).toFixed(2) : 0);
    $("statBest").textContent = best < 0 ? "—" : rarities[best][0];
    $("statBest").style.color = best < 0 ? "" : rarities[best][3];
    $("statBestCard").style.setProperty("--tier", best < 0 ? "transparent" : rarities[best][3]);
    $("statProgressLabel").textContent = foundCount + " / 10";
    $("statProgressFill").style.width = (foundCount * 10) + "%";

    rows($("numbers"), [
      ["Manual / auto", num(s.manual) + " / " + num(s.automatic)],
      ["Wallet / spent", cash(s.coins) + " / " + cash(s.spent)],
      ["Luck (base / now)", times(baseLuck()) + " / " + times(luck())],
      ["Auto speed", cps() + "/s"]
    ]);

    const hitRate = s.attempts ? s.focusHits / s.attempts : 0;
    const perfectOfHits = s.focusHits ? s.perfects / s.focusHits : 0;
    $("focusAttemptsTag").textContent = num(s.attempts);
    $("focusMeters").replaceChildren(
      meter("Hit", percent(hitRate), hitRate, "#78e8be"),
      meter("Perfect", percent(perfectOfHits), perfectOfHits, "#ffd48a"),
      meter("Boosted ready", num(s.charges), s.charges ? 1 : 0, "#b5a1ff")
    );

    // Money stack
    $("moneyTotalTag").textContent = cash(s.earned);
    const stack = $("moneyStack"), legend = $("moneyLegend");
    if (!s.earned) {
      stack.replaceChildren(make("div", "—", "money-empty"));
      stack.setAttribute("aria-label", "No earnings yet");
      legend.replaceChildren();
    } else {
      const segs = rarities.map((r, i) => ({ r, i, n: s.collection[i], amt: s.collection[i] * r[2] })).filter(x => x.amt > 0);
      stack.setAttribute("aria-label", segs.map(x => x.r[0] + " " + cash(x.amt)).join(", "));
      stack.replaceChildren(...segs.map(x => {
        const seg = make("div", undefined, "money-seg");
        seg.style.width = (x.amt / s.earned * 100) + "%";
        seg.style.background = x.r[3];
        seg.title = x.r[0] + " · " + cash(x.amt) + " (" + percent(x.amt / s.earned) + ")";
        return seg;
      }));
      legend.replaceChildren(...segs.map(x => {
        const row = make("div", undefined, "money-row");
        const dot = make("i"); dot.style.background = x.r[3];
        row.append(dot, make("span", x.r[0] + " ×" + num(x.n)), make("strong", cash(x.amt) + " · " + percent(x.amt / s.earned)));
        return row;
      }));
    }

    document.querySelectorAll("[data-stat-view]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.statView === statView)));
    $("statSort").title = statSort === "rarity" ? "Rarity order" : "Most pulled";

    const maxCount = Math.max(1, ...s.collection);
    const order = rarities.map((r, i) => i);
    if (statSort === "count") order.sort((a, b) => s.collection[b] - s.collection[a]);
    $("bars").replaceChildren(...order.map(i => {
      const r = rarities[i], n = s.collection[i], pShare = total ? n / total : 0;
      const pOdds = w[i] / wSum, exp = total ? total * pOdds : 0;
      const box = make("div", undefined, "stat-bar-row" + (n ? "" : " undiscovered"));
      const top = make("div", undefined, "barTop");
      const name = make("span", n ? r[0] : "???");
      name.style.color = n ? r[3] : "";
      const right = make("small", num(n) + " · " + percent(pShare));
      top.append(name, right);
      const bar = make("div", undefined, "bar stat-bar"), fill = make("i");
      const pct = statView === "share" ? pShare * 100 : (n / maxCount * 100);
      fill.style.width = pct + "%"; fill.style.background = r[3]; fill.style.minWidth = n ? "2px" : "0";
      bar.append(fill);
      if (statView === "share" && total) {
        const tick = make("i", undefined, "exp-tick");
        tick.style.left = (pOdds * 100) + "%";
        tick.title = "~" + num(Math.round(exp)) + " expected";
        bar.append(tick);
      }
      box.append(top, bar); return box;
    }));
  }
  document.querySelectorAll("[data-stat-view]").forEach(b => {
    b.onclick = () => { statView = b.dataset.statView; renderStats(); };
  });
  $("statSort").onclick = () => { statSort = statSort === "rarity" ? "count" : "rarity"; renderStats(); };
  $("copyStats").onclick = async () => {
    const total = s.manual + s.automatic;
    const best = s.collection.map(Boolean).lastIndexOf(true);
    const text = [
      "RNG Roller stats" + (username ? " · @" + username : ""),
      "Rolls: " + num(total) + " (" + num(s.manual) + " manual / " + num(s.automatic) + " auto)",
      "Best rarity: " + (best < 0 ? "None yet" : rarities[best][0]),
      "Lifetime earned: " + cash(s.earned) + " · Wallet: " + cash(s.coins) + " · Spent: " + cash(s.spent),
      "Average per roll: " + cash(total ? +(s.earned / total).toFixed(2) : 0),
      "Luck: " + times(luck()) + " · Auto speed: " + cps() + "/s",
      "Focus: " + num(s.focusHits) + " hits / " + num(s.attempts) + " attempts · " + num(s.perfects) + " perfects",
      "Collection: " + s.collection.map((n, i) => rarities[i][0] + " ×" + num(n)).join(", ")
    ].join("\n");
    try { await navigator.clipboard.writeText(text); notice("Statistics summary copied to clipboard."); }
    catch { notice("Clipboard unavailable in this browser."); }
  };

  function focusButton() {
    const b = $("focus"), left = Math.max(0, cooldown - performance.now());
    b.disabled = !playable() || (!challenge && (s.charges > 0 || left > 0));
    b.textContent = challenge ? "Stop needle" : s.charges ? s.charges + " boosted rolls left" :
      left ? "Ready in " + Math.ceil(left / 1000) + "s" : "Start focus";
  }

  function render() {
    document.documentElement.classList.toggle("still", still());
    $("money").textContent = cash(s.coins);
    $("luck").textContent = times(luck());
    $("boost").textContent = s.charges ? times(s.multiplier) + " · " + s.charges + " left" : "Inactive";
    $("mode").textContent = film ? "Revealing" : auto ? (autoActive() ? "Auto" : "Auto paused") : stopped ? "Auto stopped" : "Manual";

    $("roll").disabled = !playable() || auto || !!challenge;
    $("auto").disabled = !playable() || !!challenge || (!s.autoOwned && s.coins < AUTO_COST);
    $("auto").textContent = s.autoOwned ? "Auto: " + (auto ? "On" : "Off") : "Unlock auto · " + cash(AUTO_COST);
    $("auto").setAttribute("aria-pressed", String(auto));
    $("autoInfo").textContent = cps() + " rolls/sec · Full payout · No manual cooldown";

    $("focusTerms").textContent = "Hit: 2× luck · Perfect: 3.5× · " + charges() + " boosted rolls";
    $("focusTime").textContent = recovery() / 1000 + "s cooldown";
    focusButton();

    const descriptions = {
      luck: times(baseLuck()) + " base · +0.1×",
      speed: cps() + " rolls/sec · +1",
      reserve: charges() + " rolls/hit · +1",
      recovery: recovery() / 1000 + "s cooldown · −1s"
    };
    for (const k of keys) {
      const { desc, button, max } = buyViews[k];
      const level = s.levels[k], cap = shop[k][3];
      const capped = level >= cap, needs = k === "speed" && !s.autoOwned;
      desc.textContent = "Lv. " + num(level) + (Number.isFinite(cap) ? "/" + cap : "") + " · " + descriptions[k];
      button.disabled = !playable() || !!challenge || capped || needs || s.coins < price(k);
      button.textContent = capped ? "Maxed" : needs ? "Unlock auto first" : cash(price(k));
      if (max) {
        const count = maxLuck();
        max.disabled = button.disabled || !count;
        max.textContent = count ? "Max +" + num(count) : "Max";
      }
    }
    if (page === "game") renderCollection();
    if (page === "stats") renderStats();
    for (const k of boolPrefs) $(k).checked = s.settings[k];
    $("sfxVolume").value = String(s.settings.sfxVolume);
    $("sfxVolLabel").textContent = s.settings.sfxVolume + "%";
    $("threshold").value = String(s.settings.autoStopMinRarity);
    updateCloudUI();
  }

  // ---------- Rolling & Rare Reveals ----------
  function rollPulse(color, isAuto) {
    const name = $("rarity");
    if (pulse) pulse.cancel();
    pulse = null;
    if (!moving() || page !== "game" || typeof name.animate !== "function") return;
    pulse = name.animate([
      { transform: isAuto ? "translateY(1px)" : "translateY(3px) scale(.98)", textShadow: `0 0 ${isAuto ? 6 : 12}px ${color}88` },
      { transform: "translateY(0) scale(1)", textShadow: `0 0 0px ${color}00` }
    ], { duration: isAuto ? Math.min(160, 900 / cps()) : 300, easing: "ease-out" });
  }

  function startFilm(i, stop) {
    const r = rarities[i], animate = moving(), d = $("cinema");
    film = { remaining: animate ? 2200 : 850, stop };
    resetClock();
    sfx.rare(i);
    $("filmTier").textContent = "Tier " + (i + 1) + " of 10";
    $("filmName").textContent = r[0];
    $("filmReward").textContent = "+" + cash(r[2]) + (stop ? " · Auto-stop threshold reached" : auto ? " · Auto resumes after reveal" : "");
    d.style.setProperty("--tone", r[3]);
    d.classList.toggle("moving", animate);
    if (typeof d.showModal === "function") d.showModal();
    else { d.classList.add("fallback"); d.setAttribute("open", ""); }
  }
  function endFilm() {
    const d = $("cinema");
    if (film.stop) { auto = false; stopped = true; }
    if (typeof d.close === "function") d.close();
    else d.removeAttribute("open");
    d.classList.remove("fallback", "moving");
    film = null; resetClock(); render();
  }
  $("cinema").addEventListener("cancel", e => e.preventDefault());

  function roll(isAuto = false) {
    if (locked() || challenge || (isAuto ? !autoActive() : auto || page !== "game")) return;
    const w = weights();
    let pick = random() * sum(w), i = 0;
    while (i < w.length - 1 && (pick -= w[i]) >= 0) i++;
    const r = rarities[i], reward = r[2];
    if (s.earned > LIMIT - reward) {
      auto = false; resetClock(); notice("Numeric limit reached."); return;
    }

    const boosted = s.charges > 0;
    s[isAuto ? "automatic" : "manual"]++;
    s.collection[i]++;
    s.coins += reward;
    s.earned += reward;
    if (boosted && --s.charges === 0) s.multiplier = 1;

    const threshold = s.settings.autoStopMinRarity;
    const stop = isAuto && threshold > 0 && i >= threshold;
    stopped = false;
    $("rarity").textContent = r[0];
    $("rarity").style.color = r[3];
    $("card").style.setProperty("--drop-tone", r[3]);
    $("reward").textContent = "+" + cash(reward) + (boosted ? " · Focus boosted" : "");
    $("dropLabel").textContent = stop ? "Auto-stop drop" : "Your drop";

    if (i >= CINEMATIC_MIN) {
      startFilm(i, stop);
      postRareDrop(i);
      scheduleSync();
    } else {
      sfx.roll(i, isAuto);
      rollPulse(r[3], isAuto);
      if (stop) { auto = false; stopped = true; resetClock(); scheduleSync(); }
    }
  }

  $("roll").onclick = () => { roll(); render(); };
  $("auto").onclick = () => {
    if (!playable() || challenge) return;
    if (!s.autoOwned) {
      if (s.coins < AUTO_COST) return;
      s.coins -= AUTO_COST; s.spent += AUTO_COST; s.autoOwned = true;
      sfx.buy(); scheduleSync();
    }
    auto = !auto; stopped = false; resetClock(); render();
  };

  // ---------- Focus Minigame ----------
  function position(c, now) {
    const p = Math.min(1, Math.max(0, (now - c.start) / c.duration));
    return c.reverse ? 1 - p : p;
  }
  function startFocus() {
    const now = performance.now();
    if (!playable() || challenge || s.charges || now < cooldown || s.attempts >= LIMIT) return;
    const c = challenge = { start: now, duration: 1000 + random() * 260, center: .25 + random() * .5, width: FOCUS_WIDTH, reverse: random() < .5 };
    lastNeedle = now; s.attempts++;
    cooldown = now + recovery(); s.focusReady = Date.now() + recovery();
    for (const [id, factor] of [["zone", 1], ["perfect", .2]]) {
      $(id).style.left = 100 * (c.center - c.width * factor / 2) + "%";
      $(id).style.width = 100 * c.width * factor + "%";
    }
    $("needle").style.left = 100 * position(c, now) + "%";
    $("focusMsg").textContent = "Stop inside the green zone.";
    resetClock(); render();
  }
  function finishFocus(forceMiss = false) {
    if (!challenge) return;
    const c = challenge, now = performance.now(), p = position(c, now), dist = Math.abs(p - c.center);
    const hit = !forceMiss && now - lastNeedle <= 250 && now - c.start < c.duration && dist <= c.width / 2;
    challenge = null;
    $("needle").style.left = 100 * p + "%";
    if (hit) {
      const perfect = dist <= c.width * .1;
      s.focusHits++; if (perfect) s.perfects++;
      s.multiplier = perfect ? 3.5 : 2; s.charges = charges();
      if (perfect) sfx.perfect(); else sfx.hit();
      $("focusMsg").textContent = (perfect ? "Perfect! " : "Hit! ") + times(s.multiplier) + " luck for " + s.charges + " rolls.";
    } else {
      sfx.miss();
      $("focusMsg").textContent = "Miss. No charges spent.";
    }
    resetClock(); scheduleSync(); render();
  }
  $("focus").onclick = () => { if (playable()) { if (challenge) finishFocus(); else startFocus(); } };
  document.addEventListener("keydown", e => {
    if (e.code !== "Space" || !playable()) return;
    if (e.target.closest?.("button,input,select,textarea,a,[contenteditable]")) return;
    e.preventDefault(); if (e.repeat) return;
    if (challenge) finishFocus(); else { roll(); render(); }
  });

  // ---------- Sliding Nav ----------
  const navEl = document.querySelector('nav[aria-label="Game pages"]');
  const slider = make("span", undefined, "tab-slider");
  slider.setAttribute("aria-hidden", "true");
  navEl.prepend(slider);
  function alignSlider() {
    const active = navEl.querySelector('[data-page][aria-current="page"]');
    if (!active) return;
    slider.style.width = active.offsetWidth + "px";
    slider.style.transform = `translate3d(${active.offsetLeft}px, 0, 0)`;
  }
  alignSlider(); slider.getBoundingClientRect(); navEl.classList.add("slider-ready");
  window.addEventListener("resize", alignSlider);

  tabs.forEach(b => {
    b.onclick = () => {
      if (locked()) return;
      if (challenge && b.dataset.page !== "game") finishFocus(true);
      const wasActive = autoActive();
      page = b.dataset.page;
      for (const el of document.querySelectorAll(".page")) el.hidden = el.id !== page;
      for (const tab of tabs) tab.removeAttribute("aria-current");
      b.setAttribute("aria-current", "page");
      alignSlider();
      if (navEl.scrollWidth > navEl.clientWidth) {
        navEl.scrollTo({ left: b.offsetLeft + b.offsetWidth / 2 - navEl.clientWidth / 2, behavior: still() ? "auto" : "smooth" });
      }
      sfx.tab();
      if (page === "global") { loadLeaderboard(); loadWorldCounts(); loadFeed(); }
      if (wasActive !== autoActive()) resetClock();
      render();
      $(page).focus({ preventScroll: true });
    };
  });

  // ---------- Settings & Auth Handlers ----------
  rarities.forEach((r, i) => $("threshold").add(new Option(i ? r[0] + (i === 9 ? "" : "+") : "Off", String(i))));
  $("threshold").onchange = () => { if (!locked()) { s.settings.autoStopMinRarity = Number($("threshold").value); scheduleSync(); render(); } };
  for (const k of boolPrefs) {
    $(k).onchange = () => {
      if (locked()) return;
      s.settings[k] = $(k).checked;
      if (k === "pauseOutsideGame") resetClock();
      if (!moving() && pulse) pulse.cancel();
      scheduleSync(); render();
    };
  }
  $("sfxVolume").oninput = () => {
    s.settings.sfxVolume = Number($("sfxVolume").value);
    $("sfxVolLabel").textContent = s.settings.sfxVolume + "%";
  };
  $("sfxVolume").onchange = () => { sfx.tab(); scheduleSync(); };

  $("reset").onclick = async () => {
    if (locked()) return;
    if (s.settings.confirmReset && !confirm("Reset all progress for @" + username + "? This overwrites your cloud save.")) return;
    resetViewToFresh(true);
    const ok = await pushCloud(true);
    notice(ok ? "Cloud save reset." : "Reset locally, but cloud sync failed.");
  };

  if (sb) {
    $("cloudSubmit").onclick = async () => {
      const uname = $("cloudUser").value.trim();
      const password = $("cloudPass").value;
      if (!USER_RE.test(uname)) return setCloudStatus("Username must be 3–20 letters, numbers, or underscores.");
      if (password.length < 6) return setCloudStatus("Password must be at least 6 characters.");

      const email = toAuthEmail(uname);
      if (authMode === "signup") {
        if (!signupNameOk) {
          const { data: avail } = await sb.rpc("is_username_available", { check_name: uname });
          if (!avail) return setCloudStatus("That username is already taken.");
        }
        setCloudStatus("Creating account...");
        const { data, error } = await sb.auth.signUp({ email, password, options: { data: { username: uname } } });
        if (error) return setCloudStatus(error.message);
        if (!data.session) setCloudStatus("Turn off Confirm Email in Supabase Auth settings, then try again.");
      } else {
        setCloudStatus("Logging in...");
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) setCloudStatus("Wrong username or password.");
      }
    };

    $("claimSubmit").onclick = async () => {
      const uname = $("claimUser").value.trim();
      if (!USER_RE.test(uname)) return setCloudStatus("Username must be 3–20 letters, numbers, or underscores.");
      if (!claimNameOk) {
        const { data: avail } = await sb.rpc("is_username_available", { check_name: uname });
        if (!avail) return setCloudStatus("That username is already taken.");
      }
      username = uname;
      s = fresh();
      if (await pushCloud(true)) {
        closeModal();
        startGlobalFeatures();
        render();
      } else {
        username = "";
      }
    };

    $("cloudSync").onclick = () => pushCloud(true);
    $("cloudLogout").onclick = async () => {
      await pushCloud(false);
      if (feedChannel) { sb.removeChannel(feedChannel); feedChannel = null; }
      await sb.auth.signOut();
      cloudUser = null; username = ""; lastCloudJson = "";
      resetViewToFresh(false);
      setCloudStatus("Signed out. Sign in to play RNG Roller.");
      openModal(true);
    };

    sb.auth.onAuthStateChange((_event, session) => {
      const nextUser = session?.user || null;
      const switched = nextUser?.id !== cloudUser?.id;
      cloudUser = nextUser;
      if (cloudUser) {
        if (switched) pullCloud();
      } else {
        username = "";
        setCloudStatus("Sign in or create an account to play RNG Roller.");
        openModal(true);
      }
    });

    setInterval(() => pushCloud(false), 25000);
  } else {
    setCloudStatus("Offline — Supabase is required to play.");
    openModal(true);
  }

  document.addEventListener("visibilitychange", () => {
    resetClock();
    if (document.hidden) { if (challenge) finishFocus(true); pushCloud(false); }
    render();
  });
  window.addEventListener("pagehide", () => { if (challenge) finishFocus(true); resetClock(); pushCloud(false); });
  window.addEventListener("pageshow", resetClock);

  function frame(now) {
    const elapsed = Math.max(0, now - last);
    last = now;
    if (!document.hidden) {
      if (film) {
        credit = 0; film.remaining -= elapsed;
        if (film.remaining <= 0) endFilm();
      } else if (challenge) {
        if (now - lastNeedle > 250 || now - challenge.start >= challenge.duration) finishFocus(true);
        else { $("needle").style.left = 100 * position(challenge, now) + "%"; lastNeedle = now; }
      } else if (autoActive()) {
        credit += Math.min(elapsed, 250) * cps() / 1000;
        let rolled = false;
        while (credit >= 1 && autoActive()) { credit -= 1; roll(true); rolled = true; }
        if (rolled) render();
      } else credit = 0;
      if (now - paint >= 100) { focusButton(); paint = now; }
    }
    requestAnimationFrame(frame);
  }

  render();
  openModal(true);
  requestAnimationFrame(frame);
})();
