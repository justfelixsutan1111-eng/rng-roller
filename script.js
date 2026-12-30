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
  const FREE_ROLLS = 25;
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
  // Signed net Focus cost: negative means Focus made a profit (perfect bonuses).
  const netFee = () => { const v = (s.focusFees || 0) - (s.focusRefunds || 0) - (s.focusBonuses || 0); return v >= 0 ? cash(v) : "−" + cash(-v); };

  function fresh() {
    return {
      version: 8,
      coins: 0, earned: 0, spent: 0, manual: 0, automatic: 0,
      rollFees: 0, focusFees: 0, focusRefunds: 0, focusBonuses: 0,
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
    if (!data || ![7, 8].includes(data.version) || !data.settings || !data.levels) return false;
    const counts = ["coins","earned","spent","manual","automatic","attempts","focusHits","perfects","charges","focusReady"];
    if (!counts.every(k => int(data[k]))) return false;
    if (data.version === 8) {
      const fees = ["rollFees","focusFees","focusRefunds","focusBonuses"];
      if (!fees.every(k => int(data[k]))) return false;
      if (data.focusRefunds > data.focusFees || data.focusBonuses > data.focusRefunds) return false;
    }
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
    // Focus bonuses are cash paid out on top of roll earnings, so they settle the ledger.
    return data.earned - data.spent + (data.focusBonuses || 0) === data.coins;
  }

  function migrateSave(data) {
    if (!data || data.version === 8) return data;
    return { ...data, version: 8, rollFees: 0, focusFees: 0, focusRefunds: 0, focusBonuses: 0 };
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
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.01);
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
  let cycling = false, cycleToken = 0;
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
  const still = () => s.settings.reducedMotion;
  const moving = () => s.settings.rollAnimation && !still();
  const ready = () => Boolean(cloudUser && username);
  const locked = () => document.hidden || !!film || !!cycling || !ready() || $("cloudModal").open;
  const playable = () => !locked() && page === "game";
  const autoActive = () => auto && !locked() && !challenge && (!s.settings.pauseOutsideGame || page === "game");

  function resetClock() { credit = 0; last = performance.now(); }
  const owned = () => sum(keys.map(k => s.levels[k]));
  const stageAt = n => stages.reduce((ix, st, i) => n >= st[0] ? i : ix, 0);
  const totalRolls = () => s.manual + s.automatic;
  const bestTier = () => s.collection.map(Boolean).lastIndexOf(true);
  const expectedPayout = () => {
    const w = rarities.map((r, i) => r[1] * (i ? baseLuck() : 1));
    return sum(w.map((x, i) => x * rarities[i][2])) / sum(w);
  };
  // 0.6 loss mechanics: progressive roll fee + paid Focus activation.
  // Fees settle through `spent`; only Perfect bonuses create new cash (focusBonuses).
  function rollFee() {
    if (s.charges > 0 || totalRolls() < FREE_ROLLS || s.coins <= 0) return 0;
    const progress = Math.min(4, owned() / 12) + Math.max(0, bestTier()) * 0.35 + Math.min(1.5, s.earned / 1e6) + Math.min(1.5, totalRolls() / 5000);
    const raw = 1 + progress * progress * 3;
    const cap = Math.max(1, Math.floor(expectedPayout() * 0.35));
    return Math.max(1, Math.min(Math.floor(raw), cap, s.coins));
  }
  function focusFee() {
    if (s.coins <= 0) return 0;
    const raw = 10 + owned() * 4 + Math.max(0, bestTier()) * 15;
    return Math.min(raw, Math.max(1, Math.floor(s.coins * 0.25)));
  }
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
