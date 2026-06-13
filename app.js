/* =====================================================================
   NEOSKILLER 2.0 — ENGINE
   Reads everything from data.js. Game numbers do not live here.
   ===================================================================== */
const App = (function () {

  /* ------------------------------ STATE ------------------------------ */
  const blankProtection = () => ({ prot: 0, for: 0, pcr: 0, fir: 0, enr: 0, xrr: 0, por: 0 });

  const state = {
    name: "New Character",
    classId: CLASSES[0].id,
    level: 0,
    main: { INT: 0, STR: 0, CON: 0, DEX: 0, PSI: 0 },   // allocated points (excl. class base)
    sub: {},                                            // subKey -> allocated points
    equipped: {},                                       // slotId -> item index
    protection: blankProtection(),
    activeCat: "implants",
    activeSlot: null,
    search: "",
    collapsed: {},                                      // item group collapse map
  };
  Object.values(STAT_TREE).forEach(s => Object.keys(s.subskills).forEach(k => state.sub[k] = 0));

  const cls = () => CLASSES.find(c => c.id === state.classId);
  const allSlots = () => CATEGORIES.flatMap(c => c.slots);
  const slotById = id => allSlots().find(s => s.id === id);
  const statKeyOfSub = sub => Object.keys(STAT_TREE).find(sk => STAT_TREE[sk].subskills[sub]) || null;

  /* ------------------------------ POOLS ------------------------------ */
  const mainPointsTotal = () => state.level * CONFIG.mainPointsPerLevel + cls().bonusPool;
  const mainPointsUsed = () => Object.values(state.main).reduce((a, b) => a + b, 0);
  const mainRemaining = () => mainPointsTotal() - mainPointsUsed();
  const mainValue = sk => cls().base[sk] + state.main[sk];               // base + allocated, pre-items
  const mainCapRoom = sk => CONFIG.mainStatCap - mainValue(sk);

  const subPoolFor = sk => state.main[sk] * CONFIG.subPointsPerMainPoint;

  // Pool cost of holding a sub-skill at value v, under tiered costs.
  function subCost(v) {
    let total = 0;
    const tiers = CONFIG.subCostTiers;
    for (let i = 0; i < tiers.length; i++) {
      const start = tiers[i].from;
      const end = i + 1 < tiers.length ? tiers[i + 1].from : Infinity;
      if (v <= start) break;
      total += (Math.min(v, end) - start) * tiers[i].cost;
    }
    return total;
  }
  // Highest sub-skill value affordable with the given pool budget.
  function maxSubValue(budget) {
    let v = 0;
    while (subCost(v + 1) <= budget) v++;
    return v;
  }
  const nextPointCost = v => subCost(v + 1) - subCost(v);
  const subUsedFor = sk => Object.keys(STAT_TREE[sk].subskills)
    .reduce((a, k) => a + subCost(state.sub[k]), 0);

  /* --------------------------- ITEM SUMS ----------------------------- */
  // Global (non-armor) modifier totals keyed by shortName.
  function globalModSum() {
    const sums = {};
    for (const slotId in state.equipped) {
      const it = ITEMS[state.equipped[slotId]];
      if (!it) continue;
      it.modifiers.forEach(m => {
        if (m.type === "armor") return;                 // armor mods only feed the resist chart
        sums[m.shortName] = (sums[m.shortName] || 0) + m.value;
      });
    }
    return sums;
  }
  // Armor-typed modifier totals for one resist type in one body region.
  function armorSum(resistId, region) {
    let total = 0;
    for (const slotId in state.equipped) {
      const it = ITEMS[state.equipped[slotId]];
      if (!it) continue;
      const slot = slotById(slotId);
      const covers = slot && slot.regions && slot.regions.includes(region);
      if (!covers) continue;
      it.modifiers.forEach(m => {
        if (m.type === "armor" && m.shortName === resistId) total += m.value;
      });
    }
    return total;
  }

  /* ------------------------- EFFECTIVE VALUES ------------------------ */
  function effectiveMain(sk) {
    return mainValue(sk) + (globalModSum()[sk.toLowerCase()] || 0);
  }
  function effectiveSub(sub) {
    const sk = statKeyOfSub(sub);
    const mult = cls().mult[sk];
    const items = globalModSum()[sub] || 0;
    const v = CONFIG.multiplierIncludesItemBonuses
      ? (state.sub[sub] + items) * mult
      : state.sub[sub] * mult + items;
    return Math.round(v * 10) / 10;
  }
  function resistPercent(resistId, region) {
    const r = RESISTS.find(x => x.id === resistId);
    // Resists backed by a subskill route global mods through effectiveSub
    // (which now multiplies implant bonuses per confirmed in-game data).
    // Pierce has no subskill and no governing stat, so its global mods
    // (bones, chip penalties) are added UNMULTIPLIED — [ASSUMPTION],
    // needs a dev answer on whether any multiplier applies to pierce.
    const skill = r.sub ? effectiveSub(r.sub) : (globalModSum()[r.id] || 0);
    const pts = skill + armorSum(resistId, region)
      + (state.protection[resistId] || 0) + (state.protection.prot || 0);
    return CONFIG.resistFormula(pts);
  }

  /* -------------------------- REQUIREMENTS --------------------------- */
  // Confirmed rule: class multiplier never applies to requirement checks.
  // Item bonuses count toward them only if CONFIG says so.
  function reqValue(shortName) {
    const isMain = ["int", "str", "con", "dex", "psi"].includes(shortName);
    const items = CONFIG.requirementsIncludeItemBonuses
      ? (globalModSum()[shortName] || 0) : 0;
    if (isMain) return mainValue(shortName.toUpperCase()) + items;
    let pts = state.sub[shortName] || 0;
    if (CONFIG.requirementsUseMultiplier) pts *= cls().mult[statKeyOfSub(shortName)];
    return pts + items;
  }
  function meetsReq(it) {
    return it.requirements.every(req =>
      req.info ? true /* informational: faction, PSI amp, … */
      : req.shortName === "class" ? req.value === cls().name
      : reqValue(req.shortName) >= req.value);
  }

  /* ------------------------------ RENDER ----------------------------- */
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  function renderTop() {
    $("charName").value = state.name;
    $("charClass").innerHTML = CLASSES.map(c =>
      `<option value="${c.id}" ${c.id === state.classId ? "selected" : ""}>${c.name}</option>`).join("");
    $("charLevel").value = state.level;
  }

  function renderStats() {
    const rem = mainRemaining();
    let html = `<div class="pool-row"><span>Main points</span>
      <b class="${rem < 0 ? "over" : ""}">${mainPointsUsed()} / ${mainPointsTotal()}</b></div>`;
    for (const sk in STAT_TREE) {
      const pool = subPoolFor(sk), used = subUsedFor(sk), free = pool - used;
      const mv = mainValue(sk), em = effectiveMain(sk);
      html += `<div class="stat-block">
        <div class="stat-head">
          <span class="stat-name">${sk}<span class="mult-badge">×${cls().mult[sk]}</span></span>
          <span class="ctrl">
            <button class="mini" onclick="App.main('${sk}',-1, event)">−</button>
            <input type="number" value="${state.main[sk]}" min="0"
                   onchange="App.mainSet('${sk}',this.value)">
            <button class="mini" onclick="App.main('${sk}',1, event)">+</button>
            <span class="eff" title="base ${cls().base[sk]} + allocated${em !== mv ? " + items" : ""}">= ${em}</span>
          </span>
        </div>
        <div class="sub-pool">
          <span>Sub points ${used} / ${pool}</span>
          <span class="${free < 0 ? "over" : ""}">${free} free</span>
        </div>`;
      for (const sub in STAT_TREE[sk].subskills) {
        const eff = effectiveSub(sub);
        const npc = nextPointCost(state.sub[sub]);
        html += `<div class="sub">
          <span class="sub-name">${STAT_TREE[sk].subskills[sub]} <i>${sub.toUpperCase()}</i>${
            npc > 1 ? `<b class="tier" title="each additional point costs ${npc} pool">${npc}×</b>` : ""}</span>
          <span class="ctrl" title="pool spent: ${subCost(state.sub[sub])}">
            <button class="mini" onclick="App.sub('${sub}',-1, event)">−</button>
            <input type="number" value="${state.sub[sub]}" min="0"
                   onchange="App.subSet('${sub}',this.value)">
            <button class="mini" onclick="App.sub('${sub}',1, event)">+</button>
            <span class="eff">→ ${eff}</span>
          </span></div>`;
      }
      html += `</div>`;
    }
    $("statContainer").innerHTML = html;
  }

  /* Class avatar silhouettes (swap per class, per original behavior) */
  const AVATARS = {
    tank: `<path d="M50 8 a11 11 0 1 0 .1 0 M30 26 h40 l6 34 h-10 l-4 -18 v28 l8 50 h-14 l-6 -36 -6 36 h-14 l8 -50 v-28 l-4 18 h-10 z" />`,
    monk: `<path d="M50 8 a9 9 0 1 0 .1 0 M36 24 h28 l10 70 q-24 12 -48 0 z M40 96 l-2 24 h10 l2 -22 M60 96 l2 24 h-10" />`,
    spy:  `<path d="M50 8 a8 8 0 1 0 .1 0 M40 24 h20 l5 30 h-7 l-3 -14 v26 l6 52 h-9 l-4 -34 -4 34 h-9 l6 -52 v-26 l-3 14 h-7 z" />`,
    pe:   `<path d="M50 8 a8.5 8.5 0 1 0 .1 0 M38 24 h24 l6 32 h-8 l-4 -16 v26 l7 52 h-10 l-5 -36 -5 36 h-10 l7 -52 v-26 l-4 16 h-8 z" />`,
  };

  function renderEquip() {
    // category tabs
    $("catTabs").innerHTML = CATEGORIES.map(c =>
      `<button class="tab ${state.activeCat === c.id ? "active" : ""}"
        onclick="App.cat('${c.id}')">${c.label}</button>`).join("");

    const cat = CATEGORIES.find(c => c.id === state.activeCat);

    if (cat.id === "protection") { renderProtection(); return; }

    const slotHtml = s => {
      const it = state.equipped[s.id] != null ? ITEMS[state.equipped[s.id]] : null;
      return `<div class="slot ${it ? "filled" : ""} ${state.activeSlot === s.id ? "focus" : ""}"
        onclick="App.focusSlot('${s.id}')">
        ${it ? `<span class="clear" onclick="event.stopPropagation();App.unequip('${s.id}')">✕</span>` : ""}
        <span class="slabel">${s.label}</span>
        <span class="sitem">${it ? esc(it.name) : "—"}</span></div>`;
    };

    const half = Math.ceil(cat.slots.length / 2);
    $("equipBody").innerHTML = `
      <div class="dolly">
        <div class="slot-col">${cat.slots.slice(0, half).map(slotHtml).join("")}</div>
        <div class="avatar"><svg viewBox="0 0 100 130" preserveAspectRatio="xMidYMid meet">
          ${AVATARS[state.classId] || AVATARS.pe}</svg></div>
        <div class="slot-col">${cat.slots.slice(half).map(slotHtml).join("")}</div>
      </div>`;
  }

  function renderProtection() {
    const fields = [["prot", "Protection %"], ...RESISTS.map(r => [r.id, r.label + " %"])];
    $("equipBody").innerHTML = `
      <div class="prot">
        <div class="prot-presets">
          ${PROTECTION_PRESETS.map((p, i) =>
            `<button class="btn ghost" onclick="App.protPreset(${i})">${p.name}</button>`).join("")}
          <button class="btn ghost danger" onclick="App.protClear()">Remove Protection</button>
        </div>
        <div class="prot-grid">
          ${fields.map(([k, label]) => `
            <div class="prot-field">
              <label>${label}</label>
              <span class="ctrl">
                <button class="mini" onclick="App.prot('${k}',-1)">−</button>
                <input type="number" value="${state.protection[k]}"
                       onchange="App.protSet('${k}',this.value)">
                <button class="mini" onclick="App.prot('${k}',1)">+</button>
              </span>
            </div>`).join("")}
        </div>
        <p class="hint">Manual configurator: values feed the resist chart directly, on top of skills, armor and buffs.</p>
      </div>`;
  }

  function renderItems() {
    const cat = CATEGORIES.find(c => c.id === state.activeCat);
    const focus = state.activeSlot ? slotById(state.activeSlot) : null;
    const types = focus ? focus.types
      : [...new Set(cat.slots.flatMap(s => s.types || []))];
    $("itemContext").textContent = focus
      ? `Slot: ${focus.label}` : `Category: ${cat.label}`;

    if (cat.id === "protection") { $("results").innerHTML = ""; return; }

    const q = state.search.toLowerCase();
    const groups = new Map(); // keyed by display group, insertion order
    ITEMS.forEach((it, i) => {
      if (!types.includes(it.type)) return;
      if (q && !it.name.toLowerCase().includes(q)) return;
      const g = it.group || it.type;
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push({ it, i });
    });

    let html = "";
    for (const [g, list] of groups) {
      const open = !state.collapsed[g];
      html += `<div class="group">
        <div class="group-head" onclick="App.toggleGroup('${esc(g)}')">
          <span>${esc(g.toUpperCase())}</span><span>${open ? "▾" : "▸"} ${list.length}</span>
        </div>
        ${open ? list.map(({ it, i }) => {
          const ok = meetsReq(it);
          const reqs = it.requirements.map(r =>
            r.info ? `<span class="req-info" title="informational, not checked">${esc(String(r.shortName).toUpperCase())} ${esc(String(r.value))}</span>`
            : `<span class="${ok ? "" : "req-bad"}">${r.shortName === "class" ? esc(r.value) : esc(r.shortName.toUpperCase()) + " " + r.value}</span>`
          ).join(" · ");
          const mods = it.modifiers.map(m =>
            `<span class="${m.value < 0 ? "neg" : ""}${m.unknown ? " unk" : ""}" ${m.unknown ? 'title="unresolved stat key from dev data — excluded from calculations"' : ""}>${esc(m.shortName.toUpperCase())} ${m.value > 0 ? "+" : ""}${m.value}${m.type === "armor" ? "◈" : ""}${m.unknown ? "?" : ""}</span>`
          ).join("");
          return `<div class="result ${ok ? "" : "bad"}">
            <button class="addbtn" onclick="App.equip(${i})">+</button>
            <div class="rbody">
              <div class="rn">${esc(it.name)}</div>
              <div class="rmeta">TL ${it.tl} · ${reqs || "no requirements"}${it.notes ? " · " + esc(it.notes) : ""}</div>
              <div class="rmods">${mods}</div>
            </div></div>`;
        }).join("") : ""}
      </div>`;
    }
    $("results").innerHTML = html || `<div class="hint">No items match.</div>`;
  }

  function renderResists() {
    $("legend").innerHTML = RESISTS.map(r =>
      `<span><span class="dot" style="background:${r.color}"></span>${r.label}</span>`).join("");

    const W = 1000, rowH = 16, gap = 4, groupGap = 26, left = 70, right = 56;
    const plotW = W - left - right;
    const rows = REGIONS.length * RESISTS.length;
    const H = rows * (rowH + gap) + REGIONS.length * groupGap + 24;

    let svg = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" class="chart">`;
    // gridlines every 10
    for (let g = 0; g <= 100; g += 10) {
      const x = left + plotW * g / 100;
      svg += `<line x1="${x}" y1="0" x2="${x}" y2="${H - 18}" class="grid"/>
              <text x="${x}" y="${H - 4}" class="axis" text-anchor="middle">${g}</text>`;
    }
    // soft-cap reference
    const capX = left + plotW * CONFIG.resistSoftCap / 100;
    svg += `<line x1="${capX}" y1="0" x2="${capX}" y2="${H - 18}" class="softcap"/>`;

    let y = 8;
    REGIONS.forEach(region => {
      svg += `<text x="0" y="${y + 10}" class="region">${region.toUpperCase()}</text>`;
      RESISTS.forEach(r => {
        const pct = resistPercent(r.id, region);
        const w = plotW * Math.min(100, pct) / 100;
        svg += `<rect x="${left}" y="${y}" width="${plotW}" height="${rowH}" class="track"/>
          <rect x="${left}" y="${y}" width="${w}" height="${rowH}" fill="${r.color}" opacity="0.85"/>
          <text x="${left - 6}" y="${y + 12}" class="rlab" text-anchor="end">${r.label}</text>
          <text x="${left + plotW + 6}" y="${y + 12}" class="rval">${pct}%</text>`;
        y += rowH + gap;
      });
      y += groupGap;
    });
    svg += `</svg>`;
    $("resistChart").innerHTML = svg;
  }

  function renderAll() { renderStats(); renderEquip(); renderItems(); renderResists(); }

  /* --------------------------- PERSISTENCE --------------------------- */
  const snapshot = () => ({
    name: state.name, classId: state.classId, level: state.level,
    main: state.main, sub: state.sub, equipped: state.equipped,
    protection: state.protection,
  });
  function restore(s) {
    if (!s) return;
    state.name = s.name ?? state.name;
    state.classId = CLASSES.some(c => c.id === s.classId) ? s.classId : state.classId;
    state.level = Math.min(CONFIG.maxLevel, Math.max(0, s.level | 0));
    Object.keys(state.main).forEach(k => state.main[k] = Math.max(0, s.main?.[k] | 0));
    Object.keys(state.sub).forEach(k => state.sub[k] = Math.max(0, s.sub?.[k] | 0));
    state.equipped = {};
    for (const slotId in (s.equipped || {})) {
      const i = s.equipped[slotId];
      if (slotById(slotId) && ITEMS[i]) state.equipped[slotId] = i;
    }
    state.protection = { ...blankProtection(), ...(s.protection || {}) };
  }
  const encode = () => btoa(unescape(encodeURIComponent(JSON.stringify(snapshot()))));
  const decode = b => JSON.parse(decodeURIComponent(escape(atob(b))));

  function toast(msg) {
    const t = $("toast"); t.textContent = msg; t.classList.add("show");
    clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove("show"), 2200);
  }

  /* --------------------------- EXPORT IMAGE -------------------------- */
  function exportImage() {
    const c = document.createElement("canvas");
    c.width = 900; c.height = 1100;
    const x = c.getContext("2d");
    const G = "#39ff7a", M = "#5e8a72", T = "#cdeedd";
    x.fillStyle = "#04110a"; x.fillRect(0, 0, c.width, c.height);
    x.strokeStyle = "#1db954"; x.strokeRect(10, 10, c.width - 20, c.height - 20);
    x.fillStyle = G; x.font = "bold 30px Courier New";
    x.fillText("NEOSKILLER 2.0", 40, 60);
    x.font = "22px Courier New";
    x.fillText(`${state.name}  ·  ${cls().name}  ·  Level ${state.level}`, 40, 100);

    let y = 150;
    x.font = "bold 18px Courier New"; x.fillStyle = G; x.fillText("ATTRIBUTES", 40, y); y += 26;
    x.font = "16px Courier New"; x.fillStyle = T;
    for (const sk in STAT_TREE) { x.fillText(`${sk}  ${effectiveMain(sk)}  (×${cls().mult[sk]})`, 50, y); y += 22; }

    y += 16; x.font = "bold 18px Courier New"; x.fillStyle = G; x.fillText("SUB-SKILLS (allocated → effective)", 40, y); y += 24;
    x.font = "14px Courier New"; x.fillStyle = T;
    let col = 0;
    for (const sk in STAT_TREE) for (const sub in STAT_TREE[sk].subskills) {
      if (!state.sub[sub] && !effectiveSub(sub)) continue;
      x.fillText(`${sub.toUpperCase().padEnd(4)} ${String(state.sub[sub]).padStart(3)} → ${effectiveSub(sub)}`, 50 + col * 290, y);
      if (++col === 3) { col = 0; y += 20; }
    }
    if (col) y += 20;

    y += 16; x.font = "bold 18px Courier New"; x.fillStyle = G; x.fillText("EQUIPMENT", 40, y); y += 24;
    x.font = "14px Courier New"; x.fillStyle = T;
    for (const slotId in state.equipped) {
      const it = ITEMS[state.equipped[slotId]]; if (!it) continue;
      x.fillText(`${(slotById(slotId)?.label || slotId).padEnd(12)} ${it.name}`, 50, y); y += 20;
      if (y > 950) break;
    }

    y += 16; x.font = "bold 18px Courier New"; x.fillStyle = G; x.fillText("RESISTS  (Head / Body / Legs)", 40, y); y += 24;
    x.font = "14px Courier New"; x.fillStyle = T;
    RESISTS.forEach(r => {
      x.fillText(`${r.label}  ${REGIONS.map(rg => resistPercent(r.id, rg) + "%").join(" / ")}`, 50, y); y += 20;
    });
    x.fillStyle = M; x.font = "12px Courier New";
    x.fillText(new Date().toISOString().slice(0, 10), 40, c.height - 30);

    c.toBlob(b => {
      const url = URL.createObjectURL(b);
      const w = window.open(url, "_blank");
      if (!w) { // popup blocked: fall back to download
        const a = document.createElement("a");
        a.href = url; a.download = (state.name || "build") + ".png"; a.click();
      }
    });
  }

  /* ------------------------------ ACTIONS ---------------------------- */
  return {
    init() {
      renderTop();
      $("charName").oninput = e => state.name = e.target.value;
      $("charClass").onchange = e => { state.classId = e.target.value; renderAll(); };
      $("charLevel").onchange = e => {
        state.level = Math.min(CONFIG.maxLevel, Math.max(0, parseInt(e.target.value) || 0));
        e.target.value = state.level; renderAll();
      };
      $("itemSearch").oninput = e => { state.search = e.target.value; renderItems(); };
      const b = new URLSearchParams(location.search).get("b");
      if (b) { try { restore(decode(b)); renderTop(); toast("Shared build loaded"); } catch (e) { toast("Bad share link"); } }
      renderAll();
    },

    main(sk, d, e) {
      if(e.ctrlKey) { d *= 100; }
      else if(e.shiftKey) { d *= 10; }
      this.mainSet(sk, state.main[sk] + d); 
    },
    mainSet(sk, v) {
      v = Math.max(0, parseInt(v) || 0);
      v = Math.min(v, CONFIG.mainStatCap - cls().base[sk]);            // hard cap
      v = Math.min(v, state.main[sk] + mainRemaining());               // pool cap
      state.main[sk] = v; renderAll();
    },
    sub(k, d, e) {      
      if(e.ctrlKey) { d *= 165; }
      else if(e.shiftKey) { d *= 10; }
      this.subSet(k, state.sub[k] + d);
    },
    subSet(k, v) {
      v = Math.max(0, parseInt(v) || 0);
      const sk = statKeyOfSub(k);
      const budget = subPoolFor(sk) - subUsedFor(sk) + subCost(state.sub[k]);
      state.sub[k] = Math.min(v, maxSubValue(budget)); renderAll();
    },

    capCharacter() {
      state.level = CONFIG.maxLevel;
      Object.keys(state.main).forEach(k => state.main[k] = 0);
      let pool = mainPointsTotal();
      cls().capPriority.forEach(sk => {
        const take = Math.min(pool, CONFIG.mainStatCap - cls().base[sk]);
        state.main[sk] = take; pool -= take;
      });
      renderTop(); renderAll(); toast("Character capped");
    },

    cat(id) { state.activeCat = id; state.activeSlot = null; renderEquip(); renderItems(); },
    focusSlot(id) { state.activeSlot = state.activeSlot === id ? null : id; renderEquip(); renderItems(); },
    toggleGroup(t) { state.collapsed[t] = !state.collapsed[t]; renderItems(); },

    equip(i) {
      const it = ITEMS[i];
      const cat = CATEGORIES.find(c => c.id === state.activeCat);
      let slot = state.activeSlot ? slotById(state.activeSlot) : null;
      if (!slot || !slot.types.includes(it.type)) {
        slot = cat.slots.find(s => s.types.includes(it.type) && state.equipped[s.id] == null)
            || cat.slots.find(s => s.types.includes(it.type));
      }
      if (!slot) { toast("No slot accepts this item"); return; }
      state.equipped[slot.id] = i; renderAll();
    },
    unequip(slotId) { delete state.equipped[slotId]; renderAll(); },

    prot(k, d) { this.protSet(k, (state.protection[k] || 0) + d); },
    protSet(k, v) { state.protection[k] = Math.max(0, parseInt(v) || 0); renderEquip(); renderResists(); },
    protPreset(i) { Object.assign(state.protection, PROTECTION_PRESETS[i].values); renderEquip(); renderResists(); },
    protClear() { state.protection = blankProtection(); renderEquip(); renderResists(); },

    save() { localStorage.setItem("neoskiller2", JSON.stringify(snapshot())); toast("Build saved"); },
    load() {
      const s = localStorage.getItem("neoskiller2");
      if (!s) { toast("No saved build"); return; }
      restore(JSON.parse(s)); renderTop(); renderAll(); toast("Build loaded");
    },
    share() {
      const url = location.origin + location.pathname + "?b=" + encode();
      (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject())
        .then(() => toast("Share link copied"))
        .catch(() => prompt("Copy this link:", url));
    },
    exportImage,
    reset() {
      state.name = "New Character"; state.level = 0;
      Object.keys(state.main).forEach(k => state.main[k] = 0);
      Object.keys(state.sub).forEach(k => state.sub[k] = 0);
      state.equipped = {}; state.protection = blankProtection();
      history.replaceState(null, "", location.pathname);
      renderTop(); renderAll(); toast("Reset");
    },
  };
})();

window.addEventListener("DOMContentLoaded", () => App.init());
