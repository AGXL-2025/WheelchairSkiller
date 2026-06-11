/* convert.js — items_source.json (dev data, verbatim) → items.js (engine format)
   Run: node convert.js
   Schema out: { tl, name, type, group, requirements:[{shortName,value,info?}],
                 modifiers:[{shortName,value,type?:"armor",unknown?}], notes? }
   Rules:
   - Stat keys map to engine keys (lowercase NC1 tree). Unknown keys (YPO,
     status, MOD — unresolved scraping artifacts) are kept, flagged
     unknown:true, shown in the UI with "?", and EXCLUDED from all math.
   - "armor" objects → modifiers with type:"armor" (localized to slot regions).
     bonuses / negatives / modifiers → global modifiers.
   - class "PSI Monk" → "Monk". faction / PSI_AMP reqs → informational
     (displayed, never gate).
   - Vehicles: driver_requirements gate; gunner reqs + passengers → notes.
   - PPU booster/shield modules additionally emit buff-slot entries with
     EMPTY modifiers — values pending dev data.
*/
const fs = require("fs");
const SRC = JSON.parse(fs.readFileSync(__dirname + "/items_source.json", "utf8"));

const KEY = {
  "M-C":"m-c","H-C":"h-c","P-C":"p-c","R-C":"r-c","T-C":"t-c",
  INT:"int",STR:"str",CON:"con",DEX:"dex",PSI:"psi",
  HCK:"hck",BRT:"brt",PSU:"psu",WEP:"wep",CST:"cst",RES:"res",IMP:"imp",WPW:"wpw",
  TRA:"tra",FOR:"for",ATL:"atl",HLT:"hlt",END:"end",
  FIR:"fir",ENR:"enr",XRR:"xrr",POR:"por",
  VHC:"vhc",AGL:"agl",REP:"rep",REC:"rec",RCL:"rcl",
  PPU:"ppu",APU:"apu",MST:"mst",PPW:"ppw",PSR:"psr",
  // armor-table spellings
  FRC:"for",FIRE:"fir",NRG:"enr",XRY:"xrr",PRC:"pcr",
};
const UNKNOWN_SEEN = new Set();
const mapKey = k => {
  if (KEY[k]) return { key: KEY[k] };
  UNKNOWN_SEEN.add(k);
  return { key: k.toLowerCase(), unknown: true };
};
const pretty = s => s.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase());

function reqList(obj) {
  const out = [];
  for (const [k, v] of Object.entries(obj || {})) {
    if (k === "class") out.push({ shortName: "class", value: v === "PSI Monk" ? "Monk" : v });
    else if (k === "faction") out.push({ shortName: "faction", value: v, info: true });
    else if (k === "PSI_AMP") out.push({ shortName: "psi amp", value: v, info: true });
    else {
      const m = mapKey(k);
      out.push(m.unknown ? { shortName: m.key, value: v, info: true } : { shortName: m.key, value: v });
    }
  }
  return out;
}
function modList(obj, armorType) {
  const out = [];
  for (const [k, v] of Object.entries(obj || {})) {
    if (k === "effect") continue; // handled as notes by caller
    const m = mapKey(k);
    const mod = { shortName: m.key, value: v };
    if (armorType) mod.type = "armor";
    if (m.unknown) mod.unknown = true;
    out.push(mod);
  }
  return out;
}
const mk = (e, type, group, extra = {}) => ({
  tl: e.tl, name: e.name, type, group,
  requirements: reqList(e.requirements),
  modifiers: [
    ...modList(e.bonuses), ...modList(e.negatives),
    ...modList(e.modifiers), ...modList(e.armor, true),
  ],
  ...(noteOf(e, extra.note) ? { notes: noteOf(e, extra.note) } : {}),
});
const noteOf = (e, extraNote) => {
  const bits = [];
  if (e.modifiers && e.modifiers.effect) bits.push(e.modifiers.effect);
  if (e.duration_sec != null) bits.push(`${e.duration_sec}s`);
  if (e.notes) bits.push(e.notes);
  if (e.source) bits.push(e.source);
  if (extraNote) bits.push(extraNote);
  return bits.join(" · ") || null;
};

const ITEMS = [];

/* ---- power armor ---- */
for (const [cls, list] of Object.entries(SRC.power_armor))
  list.forEach(e => ITEMS.push(mk(e, "powerarmor", `${pretty(cls)} Power Armor`)));

/* ---- armor pieces ---- */
const ARMOR_TYPES = { armor_helmets: "helmet", armor_vests: "vest", armor_belts: "belt",
                      armor_pants: "trousers", armor_boots: "boots" };
for (const [sec, type] of Object.entries(ARMOR_TYPES))
  SRC[sec].forEach(e => ITEMS.push(mk(e, type, pretty(type === "trousers" ? "pants" : type + "s"))));

/* ---- vehicles ---- */
SRC.vehicles.forEach(e => {
  const gun = e.gunner_requirements
    ? "Gunner: " + Object.entries(e.gunner_requirements).map(([k, v]) => `${k} ${v}`).join(" ")
    : "no gunner seat";
  ITEMS.push({
    tl: e.tl, name: e.name, type: "vehicle", group: "Vehicles",
    requirements: reqList(e.driver_requirements),
    modifiers: [],
    notes: `${gun} · Passengers: ${e.passengers}`,
  });
});

/* ---- drugs ---- */
for (const [tier, list] of Object.entries(SRC.drugs))
  list.forEach(e => ITEMS.push(mk(e, "drug", "Drugs — " + pretty(tier))));

/* ---- tools ---- */
for (const [sub, list] of Object.entries(SRC.tools))
  list.forEach(e => ITEMS.push(mk(e, "tool", pretty(sub))));

/* ---- weapons ---- */
for (const [sub, list] of Object.entries(SRC.melee_weapons))
  list.forEach(e => ITEMS.push(mk(e, "melee", "Melee — " + pretty(sub))));
for (const [sub, list] of Object.entries(SRC.heavy_weapons))
  list.forEach(e => ITEMS.push(mk(e, "heavy", pretty(sub))));
for (const [sub, list] of Object.entries(SRC.pistols))
  list.forEach(e => ITEMS.push(mk(e, "pistol", pretty(sub))));
for (const [sub, list] of Object.entries(SRC.rifles))
  list.forEach(e => ITEMS.push(mk(e, "rifle", pretty(sub))));

/* ---- psi modules (weapon-slot castables) + derived buff entries ---- */
const BUFF_TYPE = name => {
  if (/Sanctum|Group/.test(name)) return null;           // cast-on-area/others
  if (/Combat Booster/.test(name)) return "combatbuff";
  if (/(Constructskill|Spy|Supporter) Booster/.test(name)) return "tradeskillbuff";
  if (/(Resist Booster|Shelter|Deflector|PSI Shield|Damageblocker)/.test(name)) return "resistbuff";
  return null;
};
for (const [sub, list] of Object.entries(SRC.psi_modules)) {
  const type = sub === "ppu_modules" ? "ppu module" : "apu module";
  list.forEach(e => {
    ITEMS.push(mk(e, type, sub === "ppu_modules" ? "PPU Modules" : "APU Modules"));
    if (sub === "ppu_modules") {
      const bt = BUFF_TYPE(e.name);
      if (bt) ITEMS.push({
        tl: e.tl, name: e.name, type: bt,
        group: { combatbuff: "Combat Buffs", resistbuff: "Resist Buffs",
                 tradeskillbuff: "Tradeskill Buffs" }[bt],
        requirements: reqList(e.requirements),
        modifiers: [], notes: "buff values pending dev data",
      });
    }
  });
}

/* ---- drones ---- */
SRC.drones.forEach(e => ITEMS.push(mk(e, "drone", "Drones")));

/* ---- bones: slot from name keyword; resists are GLOBAL modifiers ---- */
const BONE_TYPE = n =>
  /Headbone/.test(n) ? "headbone" :
  /Chest/.test(n) ? "chestbone" :
  /Armenforcement/.test(n) ? "armbone" :
  /Legenforcement/.test(n) ? "legbone" :
  /Footenforcement/.test(n) ? "footbone" : null;
for (const [sub, list] of Object.entries(SRC.bones))
  list.forEach(e => {
    const t = BONE_TYPE(e.name);
    if (!t) throw new Error("unclassifiable bone: " + e.name);
    ITEMS.push(mk(e, t, pretty(sub)));
  });

/* ---- other implants ---- */
SRC.brain_chips.forEach(e => ITEMS.push(mk(e, "brain", "Brain Chips")));
SRC.eyes.forEach(e => ITEMS.push(mk(e, "eye", "Eyes")));
SRC.backbones.forEach(e => ITEMS.push(mk(e, "spine", "Backbones")));
SRC.hearts.forEach(e => ITEMS.push(mk(e, "heart", "Hearts")));
SRC.gloves.forEach(e => ITEMS.push(mk(e, "glove", "Gloves")));

/* ---- emit ---- */
const banner = `/* GENERATED FILE — do not edit by hand.
   Built from items_source.json by convert.js (${new Date().toISOString().slice(0, 10)}).
   ${ITEMS.length} items. Unresolved source keys (shown with "?", excluded
   from math, pending dev clarification): ${[...UNKNOWN_SEEN].join(", ") || "none"}.
*/
`;
fs.writeFileSync(__dirname + "/items.js",
  banner + "const ITEMS = " + JSON.stringify(ITEMS, null, 1) + ";\n");
console.log(`items.js written: ${ITEMS.length} items`);
console.log("unresolved keys:", [...UNKNOWN_SEEN].join(", ") || "none");
