/* =====================================================================
   NEOSKILLER 2.0 — GAME DATA & RULES CONFIG
   =====================================================================
   Everything tunable lives in this file. The engine (app.js) reads it.
   Hand this file to the dev team; no code changes needed for:
     - rule constants (CONFIG)
     - class definitions, base stats, multipliers
     - the stat tree
     - slot layouts per equipment category
     - the item database
   ===================================================================== */

/* ---------------------------------------------------------------------
   RULES — flagged assumptions are marked [ASSUMPTION], verify with devs
   --------------------------------------------------------------------- */
const CONFIG = {
  maxLevel: 60,
  mainPointsPerLevel: 5,        // 60 * 5 = 300 main points at cap
  mainStatCap: 100,             // base + allocated may not exceed this, any class

  // [ASSUMPTION] Sub-skill points granted per main point placed in a stat.
  // Original NC granted 5 per stat level. Set to 1 if the new game is 1:1.
  subPointsPerMainPoint: 5,

  // CONFIRMED: progressive sub-skill costs. Tiers key off the skill's
  // allocated value (pre-multiplier). from = value at which the cost
  // applies to each ADDITIONAL point. Reaching 50 costs 50 pool,
  // 75 costs 100, 100 costs 175, beyond that 5 pool per point.
  subCostTiers: [
    { from: 0,   cost: 1 },
    { from: 50,  cost: 2 },
    { from: 75,  cost: 3 },
    { from: 100, cost: 5 },
  ],

  // CONFIRMED (in-game measurements, June 2026): the class multiplier
  // applies to (allocated points + implant/item bonuses). Evidence:
  // monk POR (50 sub + 15 heart) × 0.8 = 52 pts → measured 52.55%, which
  // matches the resist curve at 52 exactly; the unmultiplied alternative
  // (55 pts → 54.3%) does not. ARMOR values are added AFTER the
  // multiplier: fire 50×0.8 + 8 helmet = 48 → measured exactly 50.00%.
  // [ASSUMPTION] drugs/PSI buffs follow implants (multiplied) — only
  // implants were measured.
  multiplierIncludesItemBonuses: true,

  // CONFIRMED: requirements check RAW points — the class multiplier does
  // NOT apply to requirement checks.
  requirementsUseMultiplier: false,

  // [ASSUMPTION] Equipped item/implant/drug bonuses DO count toward
  // requirements (original NC behavior: chipping/drugging into gear).
  // Set false if the new game checks pure invested points only.
  requirementsIncludeItemBonuses: true,

  // Resist conversion: points -> displayed %.
  // CONFIRMED (fitted to 16 in-game measurements, June 2026):
  // single diminishing-returns curve over TOTAL points per damage type —
  // skill, implant, and armor points all pool together, no separate
  // armor scale. Hill / log-logistic form, 50% at exactly 48 points:
  //     R(P) = 100 / (1 + (48/P)^1.22)
  // The data also re-derives the class multiplier with no assumptions:
  // 50m+8 = 35m+20 (two independent exact-50.00% setups) → m = 0.8.
  // Fit (effective pts → measured): 8→10.51 · 10.4→13.08 · 12→15.60 ·
  // 28→33.62 · 37→41.81 · 40→44.23 · 48→50.00 ×2 · 52→52.55 · 58→55.99
  // · 74→63.37 · 98→71.01 · 109.6→73.59 · 121.6→75.96. Max error ±0.5%.
  // Residuals show mild structure (true curve slightly steeper midrange,
  // shallower tails) — exact dev formula may not be pure Hill; this is
  // a planning-grade approximation, not the source equation.
  // Reference: 100 pts ≈ 71% · 150 ≈ 80% · 200 ≈ 85% · 90% needs ~291.
  resistMidpoint: 48,
  resistExponent: 1.22,
  resistFormula: p => p <= 0 ? 0
    : Math.round(1000 / (1 + Math.pow(CONFIG.resistMidpoint / p, CONFIG.resistExponent))) / 10,

  resistSoftCap: 80,            // dashed reference line on the chart
  drugSlots: 8,
};

/* ---------------------------------------------------------------------
   CLASSES
   CONFIRMED: all classes start at level 0 with all attributes at 0.
   base/bonusPool kept as fields (all zero) in case the game adds
   starting spreads later — the engine honors them if set.
   mult       : sub-skill outcome multiplier per parent attribute
   capPriority: order "Cap Character" fills attributes to the cap
   --------------------------------------------------------------------- */
const ZERO = { INT: 0, STR: 0, CON: 0, DEX: 0, PSI: 0 };
const CLASSES = [
  { id: "pe",   name: "Private Eye", base: { ...ZERO }, bonusPool: 0,
    mult: { INT: 0.8, STR: 0.8, CON: 0.8, DEX: 0.8, PSI: 0.8 },
    capPriority: ["DEX", "CON", "STR", "INT", "PSI"] },
  { id: "spy",  name: "Spy", base: { ...ZERO }, bonusPool: 0,
    mult: { INT: 1.5, STR: 0.8, CON: 0.8, DEX: 1.5, PSI: 0.8 },
    capPriority: ["DEX", "INT", "CON", "STR", "PSI"] },
  { id: "tank", name: "Tank", base: { ...ZERO }, bonusPool: 0,
    mult: { INT: 0.8, STR: 1.5, CON: 1.5, DEX: 0.8, PSI: 0.8 },
    capPriority: ["STR", "CON", "DEX", "INT", "PSI"] },
  { id: "monk", name: "Monk", base: { ...ZERO }, bonusPool: 0,
    mult: { INT: 1.5, STR: 0.8, CON: 0.8, DEX: 0.8, PSI: 1.5 },
    capPriority: ["PSI", "INT", "CON", "DEX", "STR"] },
];

/* ---------------------------------------------------------------------
   STAT TREE — canonical NC1 attribute/sub-skill layout
   --------------------------------------------------------------------- */
const STAT_TREE = {
  INT: { label: "Intelligence", subskills: {
    hck: "Hacking",          brt: "Barter",        psu: "PSI Use",
    wep: "Weapon Lore",      cst: "Construction",  res: "Research",
    imp: "Implant",          wpw: "Willpower" } },
  STR: { label: "Strength", subskills: {
    "m-c": "Melee Combat",   "h-c": "Heavy Combat",
    tra: "Transport",        for: "Resist Force" } },
  CON: { label: "Constitution", subskills: {
    atl: "Athletics",        hlt: "Body Health",   end: "Endurance",
    fir: "Resist Fire",      enr: "Resist Energy",
    xrr: "Resist X-Ray",     por: "Resist Poison" } },
  DEX: { label: "Dexterity", subskills: {
    "p-c": "Pistol Combat",  "r-c": "Rifle Combat",
    "t-c": "High-Tech Combat", vhc: "Vehicle Use",
    agl: "Agility",          rep: "Repair",
    rec: "Recycle",          rcl: "Remote Control" } },
  PSI: { label: "PSI", subskills: {
    ppu: "Passive PSI Use",  apu: "Aggressive PSI Use",
    mst: "Mental Steadiness", ppw: "PSI Power",    psr: "Resist PSI" } },
};

/* ---------------------------------------------------------------------
   RESIST CHART — damage types and which sub-skill feeds each.
   Pierce (PCR) has no sub-skill; armor/buffs only. PSI resist is not on
   the chart (NC1 behavior) but PSR still computes as a sub-skill.
   --------------------------------------------------------------------- */
const RESISTS = [
  { id: "for", label: "FOR", name: "Force",  color: "#d6d6d6", sub: "for" },
  { id: "pcr", label: "PCR", name: "Pierce", color: "#8a8a8a", sub: null  },
  { id: "fir", label: "FIR", name: "Fire",   color: "#ff5d4d", sub: "fir" },
  { id: "enr", label: "ENR", name: "Energy", color: "#4d7dff", sub: "enr" },
  { id: "xrr", label: "XRR", name: "X-Ray",  color: "#b84dff", sub: "xrr" },
  { id: "por", label: "POR", name: "Poison", color: "#4dff6a", sub: "por" },
];

const REGIONS = ["Head", "Body", "Legs"];

/* ---------------------------------------------------------------------
   EQUIPMENT CATEGORIES — each tab has its own slot architecture.
   regions: which body zones an "armor"-typed modifier in that slot
   protects. Slots with regions:null apply resist mods to ALL regions.
   NOTE: no neck/choker slot — removed in the new game.
   --------------------------------------------------------------------- */
const CATEGORIES = [
  { id: "implants", label: "Implants", slots: [
    { id: "brain1", label: "Brain 1",   types: ["brain"],   regions: null },
    { id: "brain2", label: "Brain 2",   types: ["brain"],   regions: null },
    { id: "brain3", label: "Brain 3",   types: ["brain"],   regions: null },
    { id: "brain4", label: "Brain 4",   types: ["brain"],   regions: null },
    { id: "eye",    label: "Eye",       types: ["eye"],     regions: null },
    { id: "heart",  label: "Heart",     types: ["heart"],   regions: null },
    { id: "glove",  label: "Glove",     types: ["glove"],   regions: null },
    { id: "back",   label: "Back",      types: ["spine"],   regions: null },
    /* Bone enforcements: dev data lists their resists as plain modifiers
       (skill-level bonuses), NOT regional armor — so regions:null. */
    { id: "headb",  label: "Head Bone", types: ["headbone"],  regions: null },
    { id: "chestb", label: "Chest Bone",types: ["chestbone"], regions: null },
    { id: "armb",   label: "Arm Bone",  types: ["armbone"],   regions: null },
    { id: "legb",   label: "Leg Bone",  types: ["legbone"],   regions: null },
    { id: "footb",  label: "Foot Bone", types: ["footbone"],  regions: null },
  ]},
  { id: "armor", label: "Armor", slots: [
    { id: "pa",      label: "Power Armor", types: ["powerarmor"], regions: ["Head","Body","Legs"] },
    { id: "helmet",  label: "Helmet",      types: ["helmet"],     regions: ["Head"] },
    { id: "vest",    label: "Vest",        types: ["vest"],       regions: ["Body"] },
    /* CONFIRMED: belts protect all three regions, like power armor. */
    { id: "belt",    label: "Belt",        types: ["belt"],       regions: ["Head","Body","Legs"] },
    { id: "trouser", label: "Trousers",    types: ["trousers"],   regions: ["Legs"] },
    { id: "boots",   label: "Boots",       types: ["boots"],      regions: ["Legs"] },
  ]},
  { id: "psi", label: "PSI", slots: [
    { id: "combatbuff", label: "Combat Buff",     types: ["combatbuff"],     regions: null },
    { id: "resistbuff", label: "Resist Buff",     types: ["resistbuff"],     regions: null },
    { id: "tradebuff",  label: "Tradeskill Buff", types: ["tradeskillbuff"], regions: null },
  ]},
  { id: "drugs", label: "Drugs", slots: [] /* generated: Drug 1..CONFIG.drugSlots */ },
  { id: "protection", label: "Protection", slots: [] /* manual configurator, see app.js */ },
  { id: "weapons", label: "Weapons", slots: [
    { id: "weapon", label: "Weapon", regions: null,
      types: ["pistol","rifle","heavy","melee","drone","apu module","ppu module"] },
  ]},
  { id: "gear", label: "Vehicles / Tools", slots: [
    { id: "vehicle", label: "Vehicle", types: ["vehicle"], regions: null },
    { id: "tool",    label: "Tool",    types: ["tool"],    regions: null },
  ]},
];

for (let i = 1; i <= CONFIG.drugSlots; i++)
  CATEGORIES.find(c => c.id === "drugs").slots
    .push({ id: "drug" + i, label: "Drug " + i, types: ["drug"], regions: null });

/* Protection configurator presets — values applied to the manual fields */
const PROTECTION_PRESETS = [
  { name: "Foreign-Cast Holy Shields", values: { prot: 50, for: 0, pcr: 0, fir: 0, enr: 0, xrr: 0, por: 0 } },
  { name: "Self-Cast Holy Shields",    values: { prot: 40, for: 0, pcr: 0, fir: 0, enr: 0, xrr: 0, por: 0 } },
  { name: "Self-Cast Blessed Shields", values: { prot: 30, for: 0, pcr: 0, fir: 0, enr: 0, xrr: 0, por: 0 } },
  //{ name: "Inject Nanites",            values: { prot: 10, for: 5, pcr: 5, fir: 5, enr: 5, xrr: 5, por: 5 } },
];

/* ---------------------------------------------------------------------
   ITEM DATABASE — moved to generated file items.js.
   Source of truth: items_source.json (dev data, verbatim).
   Regenerate with:  node convert.js
   --------------------------------------------------------------------- */
