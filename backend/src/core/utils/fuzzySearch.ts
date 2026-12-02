/**
 * @file fuzzySearch.ts
 * @description Fast, high-accuracy Levenshtein typo tolerance and fuzzy query resolution
 * for motorcycle riding gear, accessories, and brands.
 * Enables typo-tolerant search (e.g., 'helmt' -> 'helmet', 'jaket' -> 'jacket')
 * directly in Node.js and MongoDB Atlas without requiring Meilisearch.
 */

import {
  CATEGORY_DOMAIN_GROUPS,
  resolveSearchTermCategorySlugs,
} from "../../modules/product/product.category-constants";

export function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;

  const matrix: number[][] = [];
  for (let i = 0; i <= b.length; i++) matrix[i] = [i];
  for (let j = 0; j <= a.length; j++) matrix[0][j] = j;

  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      if (b.charAt(i - 1) === a.charAt(j - 1)) {
        matrix[i][j] = matrix[i - 1][j - 1];
      } else {
        matrix[i][j] = Math.min(
          matrix[i - 1][j - 1] + 1,
          matrix[i][j - 1] + 1,
          matrix[i - 1][j] + 1
        );
      }
    }
  }
  return matrix[b.length][a.length];
}

export const MOTORCYCLE_VOCABULARY = [
  // Core Categories & Gear
  "helmet", "helmets", "headgear", "jacket", "jackets", "glove", "gloves", 
  "boot", "boots", "shoe", "shoes", "visor", "visors", "pinlock", "shield", "shields",
  "luggage", "bag", "bags", "tankbag", "saddlebag", "tailbag", "backpack", "pouch",
  "pannier", "panniers", "duffel", "drybag", "topbox", "topcase", "tank", "tail", "saddle",
  "pant", "pants", "trouser", "trousers", "jeans", "jean", "denim", "suit", "onepiece",
  "armour", "armor", "protector", "protectors", "guard", "guards", "chest", "back", "knee", "elbow", "shoulder", "hip",
  "balaclava", "balaclavas", "bandana", "bandanas", "mask", "buff", "neckwarmer",
  "rainwear", "raincoat", "waterproof", "raincover", "rain", "sock", "socks", "insole", "insoles", "lace", "laces", "slider", "sliders",
  "intercom", "intercoms", "bluetooth", "communicator", "communicators", "headset", "headsets",
  "earphone", "earphones", "speaker", "speakers", "camera", "cameras", "gopro",
  "mount", "mounts", "holder", "holders", "mobile", "charger", "usb", "cable", "battery",
  "cleaner", "cleaners", "spray", "sprays", "chain", "clean", "lube", "lubricant", "brush", "oil",
  "lock", "locks", "disc", "alarm", "stand", "cover", "covers", "strap", "straps", "bungee", "bungees",
  "hanger", "hangers", "liner", "liners", "goggle", "goggles", "wash", "deodorizer",
  "fog", "light", "lights", "led", "indicator", "indicators", "horn", "mirror", "mirrors",
  "exhaust", "filter", "filters", "spark", "plug", "spares", "spare", "part", "parts",
  "puncture", "kit", "tool", "tools", "tube", "tubeless", "tyre", "tire",
  "thermal", "baselayer", "windcheater", "innerwear", "airbag", "vest",
  "biker", "biking", "rider", "riders", "riding", "motorcycle", "motorbike", "bike", "scooter",

  // Riding Styles & Common Motorcycle Descriptors
  "touring", "racing", "urban", "street", "cruiser", "adventure", "adv", "offroad", "motocross", "mx", "enduro", "sport", "sports",
  "retro", "classic", "vintage", "track", "trail", "leather", "mesh", "textile", "cordura", "carbon", "fiber", "fibre",
  "solid", "graphic", "matte", "gloss", "neon", "hi-vis", "hivis", "camo", "air",
  "black", "white", "red", "blue", "yellow", "grey", "gray", "green", "orange", "smoke", "clear", "tinted",
  "full", "face", "modular", "open", "flip", "gauntlet", "short",

  // Major Motorcycle Gear Brands in Store4Riders & Global
  "rynox", "axor", "smk", "raida", "viaterra", "alpinestars",
  "ls2", "forma", "falco", "tcx", "sidi", "dainese",
  "korda", "scoyco", "bbg", "sol", "vega", "studds", "steelbird",
  "motul", "putoline", "wd40", "carbonado", "shoei", "arai", "agv",
  "shark", "hjc", "bell", "mt", "scorpion", "airoh", "revit", "spidi",
  "held", "macna", "ixon", "kyt", "scala", "maddog", "grandpitstop",
  "solace", "cramster", "tarmac", "zeus", "aspida", "boblbee", "ogio",
  "shoerella", "rynoxgears", "senabluetooth", "cardo",

  // Popular Models & Series
  "apex", "typhoon", "stellar", "gullwing", "hummer", "blade", "stealth", "dominator",
  "breeze", "storm", "thunder", "revenge", "targo", "rapide", "airflite", "qualifier",
  "vortex", "recon", "hyper", "pro", "elite", "prime", "tech", "plus", "max", "mini"
];

export const MOTORCYCLE_VOCABULARY_SET = new Set(MOTORCYCLE_VOCABULARY);
const DYNAMIC_VOCABULARY_SET = new Set<string>();

/**
 * Registers live catalog words (brands, product title tokens, category names) into the
 * in-memory fuzzy matcher so typo tolerance adapts automatically as new products are added.
 */
export function registerDynamicSearchVocabulary(words: string[]): void {
  for (const raw of words) {
    const clean = (raw || "").toLowerCase().trim();
    if (clean.length >= 4 && /^[a-z0-9]+$/.test(clean) && !MOTORCYCLE_VOCABULARY_SET.has(clean)) {
      DYNAMIC_VOCABULARY_SET.add(clean);
    }
  }
}

export const COMMON_TYPO_MAP: Record<string, string> = {
  helmt: "helmet",
  helmts: "helmets",
  helemt: "helmet",
  helemts: "helmets",
  helment: "helmet",
  helments: "helmets",
  hemlet: "helmet",
  module: "modular",
  jaket: "jacket",
  jakets: "jackets",
  jackt: "jacket",
  jackts: "jackets",
  jacet: "jacket",
  gloevs: "gloves",
  gloev: "glove",
  golves: "gloves",
  glovs: "gloves",
  botos: "boots",
  bot: "boots",
  bootes: "boots",
  pnts: "pants",
  luggag: "luggage",
  lugage: "luggage",
  tankbag: "tank bag",
  sadelbag: "saddle bag",
  viatera: "viaterra",
  viateraa: "viaterra",
  alpinestar: "alpinestars",
  alpinstar: "alpinestars",
  dainse: "dainese",
  dianese: "dainese",
  rynoxe: "rynox",
  rinox: "rynox",
  axer: "axor",
  axo: "axor",
};

const JACKET_CATEGORY_SLUGS = [
  "riding-jackets",
  "riding-jacket",
  "riding-jackets-bike-jackets",
  "riding-jackets-motorcycle-jackets",
  "racing-suits",
] as const;

const PANT_CATEGORY_SLUGS = [
  "riding-pants",
  "riding-pant",
  "motorcycle-riding-pants",
  "biker-pants",
  "touring-pants",
  "motorcycle-riding-jeans",
  "riding-jeans",
] as const;

interface CrossDomainDescriptor {
  id: string;
  queryMatch: RegExp;
  foreignNamePatterns: string[];
  categorySlugs: readonly string[];
}

const CROSS_DOMAIN_DESCRIPTORS: CrossDomainDescriptor[] = [
  {
    id: "helmet",
    queryMatch: /\b(helmet|helmets|headgear)\b/i,
    foreignNamePatterns: [
      "^(?!.*\\b(?:visor|visors|pinlock|intercom|intercoms|communicator|communicators|headset|headsets|bluetooth|bag|bags|mount|mounts|lock|locks|liner|liners|pad|pads|cleaner|cleaners|cover|covers)\\b).*\\bhelmets?\\b",
    ],
    categorySlugs: CATEGORY_DOMAIN_GROUPS.HELMETS,
  },
  {
    id: "jacket",
    queryMatch: /\b(jacket|jackets|suit|suits)\b/i,
    foreignNamePatterns: ["\\bjackets?\\b", "\\bracing\\s*suits?\\b"],
    categorySlugs: JACKET_CATEGORY_SLUGS,
  },
  {
    id: "pant",
    queryMatch: /\b(pant|pants|trouser|trousers|jeans?)\b/i,
    foreignNamePatterns: ["\\bpants?\\b", "\\btrousers?\\b", "\\bjeans?\\b"],
    categorySlugs: PANT_CATEGORY_SLUGS,
  },
  {
    id: "glove",
    queryMatch: /\b(glove|gloves)\b/i,
    foreignNamePatterns: ["\\bgloves?\\b"],
    categorySlugs: CATEGORY_DOMAIN_GROUPS.GLOVES,
  },
  {
    id: "boot",
    queryMatch: /\b(boot|boots|shoe|shoes|footwear)\b/i,
    foreignNamePatterns: ["\\bboots?\\b", "\\bshoes?\\b"],
    categorySlugs: CATEGORY_DOMAIN_GROUPS.FOOTWEAR,
  },
  {
    id: "bag",
    queryMatch: /\b(bag|bags|luggage|tankbag|saddlebag|tailbag|backpack|panniers?|top\s*box|top\s*case)\b/i,
    foreignNamePatterns: [
      "\\b(?:tank|saddle|tail|helmet|hydration|duffel|dry)\\s*bags?\\b",
      "\\bbackpacks?\\b",
      "\\bpanniers?\\b",
      "\\btop\\s*box(?:es)?\\b",
      "\\btop\\s*cases?\\b",
      "\\bluggage\\b",
    ],
    categorySlugs: CATEGORY_DOMAIN_GROUPS.LUGGAGE,
  },
  {
    id: "exhaust",
    queryMatch: /\b(exhaust|exhausts|silencer|muffler)\b/i,
    foreignNamePatterns: ["\\bexhausts?\\b", "\\bsilencers?\\b", "\\bmufflers?\\b"],
    categorySlugs: CATEGORY_DOMAIN_GROUPS.EXHAUSTS,
  },
];

const NON_CORE_APPAREL_AND_PARTS: Array<{ queryMatch: RegExp; namePatterns: string[]; categorySlugs?: readonly string[] }> = [
  {
    queryMatch: /\b(t[-_\s]?shirts?|tees?|hoodies?|sweatshirts?)\b/i,
    namePatterns: ["\\bt[-_\\s]?shirts?\\b", "\\btees?\\b", "\\bhoodies?\\b", "\\bsweatshirts?\\b"],
  },
  {
    queryMatch: /\b(chain|lube|lubricant|sprocket|mobile|phone|holder|mount|paddock|stand|tyre|tire|spark|plug|brake|pad|pads|filter|aux|auxiliary|fog|light|lights)\b/i,
    namePatterns: [
      "\\bchain\\s*(?:lube|clean|cleaner|paste|wax|sprocket)\\b",
      "\\bmobile\\s*holders?\\b",
      "\\bphone\\s*mounts?\\b",
      "\\bpaddock\\s*stands?\\b",
      "\\btyre\\s*repair\\b",
      "\\bspark\\s*plugs?\\b",
      "\\bbrake\\s*pads?\\b",
      "\\bair\\s*filters?\\b",
      "\\b(?:aux|auxiliary|fog)\\s*lights?\\b",
    ],
    categorySlugs: [...CATEGORY_DOMAIN_GROUPS.ACCESSORIES, ...CATEGORY_DOMAIN_GROUPS.SPARES],
  },
];

export interface GearAccessoryRule {
  id: string;
  core: RegExp;
  allowedAccessories: RegExp;
  excludedNames: RegExp;
  coreCategorySlugs?: readonly string[];
  excludedCategorySlugs?: readonly string[];
}

export const GEAR_ACCESSORY_RULES: GearAccessoryRule[] = [
  {
    id: "helmet",
    core: /\b(helmet|helmets|headgear)\b/i,
    allowedAccessories: /\b(visor|visors|pinlock|cleaner|cleaners|spray|sprays|wash|deodorizer|balaclava|balaclavas|bandana|bandanas|buff|mask|masks|intercom|intercoms|bluetooth|headset|headsets|communicator|communicators|earphone|earphones|speaker|speakers|spoiler|spoilers|pad|pads|screw|screws|lock|locks|deflector|deflectors|shield|shields|lens|lenses|chin\s*curtain|ratchet|pivot|vent|vents|mount|mounts|camera|bag|bags|cover|covers|liner|liners|goggle|goggles|tear[-_\s]?off)\b/i,
    excludedNames: new RegExp(
      [
        "\\b(?:headsets?|intercoms?|communicators?|communication\\s*systems?|earphones?|speakers?|bluetooth(?!\\s*ready)|action\\s*cams?|action\\s*cameras?|chin\\s*mounts?|camera\\s*mounts?|gopro|insta360|balaclavas?|bandanas?|face\\s*masks?|neck\\s*warmers?|cleaners?|sprays?|deodorizers?|wash|tear[-_\\s]?offs?|cable\\s*locks?|replacement\\s+(?:visor|shield|lens|pad|liner|pinlock|spoiler|ratchet|screw|buckle|strap|vent))\\b",
        "\\bhelmets?\\s+(?:bags?|backpacks?|covers?|locks?|mounts?|holders?|straps?|hangers?|stands?|cleaners?|cheek\\s*pads?|inner\\s*liners?|rear\\s*spoilers?|deflectors?|ratchets?|pivots?|vents?|chin\\s*curtains?|visors?|shields?|lenses?|pinlock\\s*(?:insert|lens|\\d+))\\b",
        "\\bhelmets?\\s+(?:clear|smoke|tinted|dark|iridium|mercury|chrome|silver|gold|blue|red|replacement)\\s+visors?\\b",
        "\\b(?:visors?|pinlock(?:\\s*\\d+)?(?:\\s*(?:lens|insert|film))?|spoilers?|deflectors?|pads?|liners?|locks?|bags?|covers?|mounts?|cleaners?|sprays?|shields?|lenses?|straps?|buckles?|ratchets?|pivots?|vents?|curtains?|goggles?|headsets?|intercoms?|communicators?)\\b.*\\bfor\\b.*\\bhelmets?\\b",
        "^(?!.*\\b(?:helmet|helmets)\\b).*\\b(?:visors?|pinlock|spoilers?|deflectors?|cheek\\s*pads?|chin\\s*curtains?|ratchets?|pivots?|air\\s*vents?|screws?|locks?|lenses?|shields?|anti[-_\\s]?fog|masks?|goggles?|liners?|pads?|bags?)\\b",
      ].join("|"),
      "i"
    ),
    coreCategorySlugs: CATEGORY_DOMAIN_GROUPS.HELMETS,
    excludedCategorySlugs: [
      ...CATEGORY_DOMAIN_GROUPS.HELMET_ACCESSORIES,
      ...CATEGORY_DOMAIN_GROUPS.GUARDS,
      "protectors-armour",
      "helmet-bags",
      "helmet-bag",
      "helmet-bags-for-bike-riders",
    ],
  },
  {
    id: "jacket",
    core: /\b(jacket|jackets)\b/i,
    allowedAccessories: /\b(armor|armour|protector|protectors|insert|inserts|pad|pads|liner|liners|layer|layers|cover|covers|hanger|hangers|cleaner|wash|patch|patches)\b/i,
    excludedNames: new RegExp(
      [
        "\\b(?:riding\\s*)?jackets?\\s+(?:thermal\\s+|rain\\s+)?(?:liners?|rain\\s*covers?|covers?|hangers?|cleaners?|wash|patch(?:es)?|armou?r\\s*inserts?|back\\s*protectors?)\\b",
        "\\b(?:armou?r|protectors?|inserts?|pads?|liners?|layers?|covers?|hangers?|cleaners?|wash)\\b.*\\bfor\\b.*\\bjackets?\\b",
        "^(?!.*\\b(?:jacket|jackets)\\b).*\\b(?:(?:hip|knee|elbow|back|shoulder|chest)\\s*(?:protector|armou?r|insert|pad|pads)|armou?r\\s*insert|base\\s*layer|liner|hanger|knee\\s*guards?|shin\\s*guards?)\\b",
      ].join("|"),
      "i"
    ),
    coreCategorySlugs: JACKET_CATEGORY_SLUGS,
    excludedCategorySlugs: ["protectors-armour", "protectors", "armour", "armor", ...CATEGORY_DOMAIN_GROUPS.GUARDS],
  },
  {
    id: "boot",
    core: /\b(boot|boots|shoe|shoes|footwear)\b/i,
    allowedAccessories: /\b(sock|socks|lace|laces|insole|insoles|slider|sliders|cover|covers|bag|bags|cleaner|polish|spray|guard|pad|pads|shifter)\b/i,
    excludedNames: new RegExp(
      [
        "\\b(?:boots?|shoes?)\\s+(?:socks?|laces?|insoles?|covers?|rain\\s*covers?|bags?|cleaners?|polish|spray)\\b",
        "\\b(?:rain\\s*(?:boot|shoe)\\s*covers?|gear\\s*shift(?:er)?\\s*(?:shoe\\s*)?(?:guard|pad|protector|sock))\\b",
        "\\b(?:socks?|laces?|insoles?|covers?|bags?|sliders?|cleaners?|polish)\\b.*\\bfor\\b.*\\b(?:boots?|shoes?)\\b",
        "^(?!.*\\b(?:boot|boots|shoe|shoes)\\b).*\\b(?:socks?|laces?|insoles?|covers?|toe\\s*sliders?|sliders?|shifter\\s*pads?)\\b",
      ].join("|"),
      "i"
    ),
    coreCategorySlugs: CATEGORY_DOMAIN_GROUPS.FOOTWEAR,
  },
  {
    id: "glove",
    core: /\b(glove|gloves)\b/i,
    allowedAccessories: /\b(liner|liners|inner|inners|cover|covers|cleaner|wash|conditioner|clip|holder|strap)\b/i,
    excludedNames: new RegExp(
      [
        "\\b(?:inner\\s*gloves?|thermal\\s*inner\\s*gloves?|gloves?\\s*(?:thermal\\s*)?liners?|gloves?\\s*(?:rain\\s*)?covers?|rain\\s*glove\\s*covers?|gloves?\\s*(?:cleaner|wash|conditioner|clip|holder|strap))\\b",
        "\\b(?:liner|inner|cover|cleaner|wash|conditioner)\\b.*\\bfor\\b.*\\bgloves?\\b",
        "^(?!.*\\b(?:glove|gloves)\\b).*\\b(?:glove\\s*liner|rain\\s*cover)\\b",
      ].join("|"),
      "i"
    ),
    coreCategorySlugs: CATEGORY_DOMAIN_GROUPS.GLOVES,
  },
  {
    id: "pant",
    core: /\b(pant|pants|trouser|trousers|jeans?)\b/i,
    allowedAccessories: /\b(armor|armour|protector|protectors|insert|inserts|pad|pads|liner|liners|layer|knee\s*guard|shin\s*guard|suspenders?|belt)\b/i,
    excludedNames: new RegExp(
      [
        "\\b(?:riding\\s*)?(?:pants?|trousers?|jeans?)\\s+(?:thermal\\s+|rain\\s+)?(?:liners?|rain\\s*covers?|suspenders?|belts?)\\b",
        "\\b(?:liner|protector|armou?r|pad|guard|suspenders?)\\b.*\\bfor\\b.*\\b(?:pants?|trousers?|jeans?)\\b",
        "^(?!.*\\b(?:pant|pants|trouser|trousers|jeans?)\\b).*\\b(?:(?:hip|knee|shin|tailbone)\\s*(?:protector|armou?r|insert|pad|pads)|knee\\s*guards?|shin\\s*guards?|kneepads?|armou?r\\s*insert|base\\s*layer|liner|suspenders?)\\b",
      ].join("|"),
      "i"
    ),
    coreCategorySlugs: PANT_CATEGORY_SLUGS,
    excludedCategorySlugs: [
      ...CATEGORY_DOMAIN_GROUPS.GUARDS,
      "protectors-armour",
      "protectors",
      "armour",
      "armor",
    ],
  },
  {
    id: "bag",
    core: /\b(bag|bags|luggage|tankbag|saddlebag|tailbag|backpack)\b/i,
    allowedAccessories: /\b(rain\s*cover|cover|covers|strap|straps|bungee|mount|mounts|harness|stay|stays|rack|liner|liners|lock|locks|net|nets)\b/i,
    excludedNames: new RegExp(
      [
        "\\b(?:(?:tank|saddle|tail|luggage|bag)\\s*rain\\s*covers?|(?:tank|saddle|tail|luggage)\\s*bag\\s*(?:covers?|liners?|straps?|harnesses?|mounts?|locks?)|bungee\\s*cords?|cargo\\s*nets?|saddle\\s*stays?|pannier\\s*racks?)\\b",
        "\\b(?:rain\\s*cover|cover|strap|harness|liner|lock|mount)\\b.*\\bfor\\b.*\\b(?:bags?|luggage|panniers?)\\b",
      ].join("|"),
      "i"
    ),
    coreCategorySlugs: CATEGORY_DOMAIN_GROUPS.LUGGAGE,
  },
  {
    id: "light",
    core: /\b(light|lights)\b/i,
    allowedAccessories: /\b(clamp|clamps|mount|mounts|bracket|brackets|harness|wiring|switch|switches|filter|filters|cover|covers|guard|guards|grill|grills)\b/i,
    excludedNames: new RegExp(
      [
        "\\b(?:(?:aux|auxiliary|fog|head)?\\s*lights?\\s*(?:clamps?|mounts?|brackets?|wiring|harness|switch(?:es)?|filters?|covers?|guards?|grills?)|wiring\\s*harness)\\b",
        "\\b(?:clamp|mount|bracket|harness|switch|filter|cover|guard|grill)\\b.*\\bfor\\b.*\\b(?:aux|auxiliary|fog|head)?\\s*lights?\\b",
      ].join("|"),
      "i"
    ),
  },
  {
    id: "exhaust",
    core: /\b(exhaust|exhausts|silencer|muffler)\b/i,
    allowedAccessories: /\b(guard|guards|protector|protectors|slider|sliders|shield|shields|wrap|wraps|clamp|clamps|gasket|gaskets|db\s*killer|baffle|baffles|mount|bracket)\b/i,
    excludedNames: new RegExp(
      [
        "\\b(?:exhaust\\s*(?:guards?|protectors?|sliders?|heat\\s*shields?|shields?|wraps?|clamps?|gaskets?|brackets?|mounts?)|db\\s*killers?)\\b",
        "\\b(?:guard|protector|slider|shield|wrap|clamp|gasket|db\\s*killer|baffle)\\b.*\\bfor\\b.*\\b(?:exhausts?|silencers?|mufflers?)\\b",
      ].join("|"),
      "i"
    ),
    coreCategorySlugs: CATEGORY_DOMAIN_GROUPS.EXHAUSTS,
  },
  {
    id: "visor",
    core: /\b(visor|visors|pinlock)\b/i,
    allowedAccessories: /\b(helmet|helmets|dual|double|cleaner|spray)\b/i,
    excludedNames: new RegExp(
      [
        "\\b(?:(?:dual|double)\\s+visor\\b.*\\bhelmets?|helmets?\\b.*\\b(?:dual|double)\\s+visor|(?:full\\s*face|modular|open\\s*face|off\\s*road|half\\s*face|carbon\\s*fibr?e?)\\s+helmets?|helmets?\\s+with\\s+(?:anti[-_\\s]?fog\\s+)?pinlock)\\b",
        "\\b(?:headsets?|intercoms?|communicators?|bluetooth)\\b",
      ].join("|"),
      "i"
    ),
    coreCategorySlugs: ["helmet-visors", "helmet-accessories-helmet-visors", "helmet-accessories"],
    excludedCategorySlugs: [...CATEGORY_DOMAIN_GROUPS.HELMETS, "bluetooth-intercoms", "communicators"],
  },
  {
    id: "intercom",
    core: /\b(intercom|intercoms|communicator|communicators|headset|headsets)\b/i,
    allowedAccessories: /\b(helmet|helmets|mount|mounts|clamp|clamps|cable|cables|wire|wiring|battery|batteries|pad|pads|mic|microphone|speaker|speakers)\b/i,
    excludedNames: new RegExp(
      [
        "\\b(?:(?:clamp|cable|wire|battery|mount|ear\\s*pad)\\b.*\\bfor\\b|replacement\\s+(?:clamp|mount|cable|mic|speaker|battery|pad))\\b",
      ].join("|"),
      "i"
    ),
    coreCategorySlugs: ["bluetooth-intercoms", "communicators"],
    excludedCategorySlugs: [...CATEGORY_DOMAIN_GROUPS.HELMETS, "helmet-visors", "helmet-accessories-helmet-visors"],
  },
];

const CORE_GEAR_PREFIX_ALIASES: Record<string, string> = {
  hel: "helmet",
  helm: "helmet",
  helme: "helmet",
  jac: "jacket",
  jack: "jacket",
  jacke: "jacket",
  glov: "glove",
};

function expandCoreGearPrefixTerms(queryTerms: string[]): string[] {
  return queryTerms.map((t) => CORE_GEAR_PREFIX_ALIASES[t.toLowerCase()] || t);
}

function findMatchingGearAccessoryRule(queryTerms: string[], requestedCategory?: string): GearAccessoryRule | null {
  const queryStr = expandCoreGearPrefixTerms(queryTerms).join(" ");
  const cleanCategory = (requestedCategory || "").toLowerCase().trim();

  for (const rule of GEAR_ACCESSORY_RULES) {
    if (rule.core.test(queryStr) && !rule.allowedAccessories.test(queryStr)) {
      // Do not exclude accessories if the caller already scoped the search to an accessory category
      if (cleanCategory) {
        const leafSlug = cleanCategory.includes("/") ? cleanCategory.split("/").pop() || cleanCategory : cleanCategory;
        if (
          rule.excludedCategorySlugs?.includes(leafSlug) ||
          rule.allowedAccessories.test(leafSlug.replace(/-/g, " "))
        ) {
          continue;
        }
      }
      return rule;
    }
  }
  return null;
}

/**
 * Returns regex of accessories and foreign-category gear to exclude when searching a core gear type
 * without explicitly asking for accessories or other categories.
 */
export function getGearAccessoryExclusion(queryTerms: string[], requestedCategory?: string): RegExp | null {
  const rule = findMatchingGearAccessoryRule(queryTerms, requestedCategory);
  if (!rule) return null;

  const queryStr = expandCoreGearPrefixTerms(queryTerms).join(" ");
  const patterns: string[] = [rule.excludedNames.source];

  // Exclude unrelated gear domains not requested in the query (e.g. searching "helmet" excludes pants, gloves, jackets, boots, bags)
  for (const domain of CROSS_DOMAIN_DESCRIPTORS) {
    if (domain.id === rule.id) continue;
    if (domain.queryMatch.test(queryStr)) continue;
    patterns.push(...domain.foreignNamePatterns);
  }

  for (const extra of NON_CORE_APPAREL_AND_PARTS) {
    if (extra.queryMatch.test(queryStr)) continue;
    patterns.push(...extra.namePatterns);
  }

  return new RegExp(patterns.join("|"), "i");
}

/**
 * Returns accessory and foreign-domain category slugs to exclude when searching for a core gear type
 * so mis-tagged products or parent-category text matches never leak cross-category items.
 */
export function getGearAccessoryCategoryExclusion(
  queryTerms: string[],
  requestedCategory?: string
): { excludedSlugs: string[]; coreSlugs: string[] } | null {
  const rule = findMatchingGearAccessoryRule(queryTerms, requestedCategory);
  if (!rule) return null;

  const queryStr = expandCoreGearPrefixTerms(queryTerms).join(" ");
  const excludedSlugs = new Set<string>(rule.excludedCategorySlugs || []);

  for (const domain of CROSS_DOMAIN_DESCRIPTORS) {
    if (domain.id === rule.id) continue;
    if (domain.queryMatch.test(queryStr)) continue;
    for (const s of domain.categorySlugs) excludedSlugs.add(s);
  }

  for (const extra of NON_CORE_APPAREL_AND_PARTS) {
    if (extra.queryMatch.test(queryStr) || !extra.categorySlugs) continue;
    for (const s of extra.categorySlugs) excludedSlugs.add(s);
  }

  // Never exclude slugs belonging to the active domain itself
  const coreSlugs = [...(rule.coreCategorySlugs || [])];
  for (const s of coreSlugs) excludedSlugs.delete(s);

  if (excludedSlugs.size === 0) return null;
  return {
    excludedSlugs: [...excludedSlugs],
    coreSlugs,
  };
}

/**
 * Builds MongoDB exclusion conditions (title + category domain + legacy magentoCategories)
 * so core gear searches do not leak accessories or parts.
 */
export function buildSearchAccessoryExclusionConditions(
  queryTerms: string[],
  requestedCategory?: string
): Record<string, unknown>[] {
  const conditions: Record<string, unknown>[] = [];
  const exclusionRegex = getGearAccessoryExclusion(queryTerms, requestedCategory);
  if (exclusionRegex) {
    conditions.push({ name: { $not: exclusionRegex } });
  }

  const categoryExclusion = getGearAccessoryCategoryExclusion(queryTerms, requestedCategory);
  if (categoryExclusion) {
    const { excludedSlugs, coreSlugs } = categoryExclusion;
    conditions.push({
      $nor: [
        {
          $and: [
            {
              $or: [
                { categorySlugs: { $in: excludedSlugs } },
                { categoryId: { $in: excludedSlugs } },
              ],
            },
            ...(coreSlugs.length > 0
              ? [
                  { categorySlugs: { $nin: coreSlugs } },
                  { categoryId: { $nin: coreSlugs } },
                ]
              : []),
          ],
        },
      ],
    });

    const toMagentoPattern = (slugs: string[]) =>
      slugs
        .map((s) => s.replace(/s$/, "s?").replace(/-/g, "[\\s-]+"))
        .join("|");

    const excludedPattern = toMagentoPattern(excludedSlugs);
    const corePattern = toMagentoPattern(coreSlugs);
    const excludedMagentoRx = new RegExp(`\\b(?:${excludedPattern})\\b`, "i");

    if (corePattern) {
      const coreMagentoRx = new RegExp(`\\b(?:${corePattern})\\b`, "i");
      conditions.push({
        $or: [
          { magentoCategories: { $exists: false } },
          { magentoCategories: null },
          { magentoCategories: coreMagentoRx },
          { magentoCategories: { $not: excludedMagentoRx } },
        ],
      });
    } else {
      conditions.push({ magentoCategories: { $not: excludedMagentoRx } });
    }
  }

  return conditions;
}

const GENERIC_CATEGORY_STOPWORDS = /^(riding|gear|motorcycle|motorbike|bike|biker|default|category|online|accessories|accessory|store|shop|for|and|with|the|men|women|mens|womens|unisex)$/i;

/**
 * Builds a word-boundary-aware RegExp for search matching so short words like "oil", "led",
 * "red", "men", or "tan" never match inside unrelated words ("spoiler", "enabled", "armored", "replacement", "resistant").
 */
export function buildSearchTermRegex(term: string, exactShortWords: boolean): RegExp {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const startsWord = /^[a-z0-9]/i.test(term);
  const endsWord = /[a-z0-9]$/i.test(term);

  if (!startsWord) {
    return new RegExp(escaped, "i");
  }

  if (exactShortWords && term.length <= 3 && endsWord) {
    return new RegExp(`\\b${escaped}\\b`, "i");
  }

  return new RegExp(`\\b${escaped}`, "i");
}

/**
 * Shared MongoDB per-term search condition builder used by both ProductValidator and SearchService.
 */
export function buildSearchTermConditions(
  terms: string[],
  correctedTerms: string[],
  options: {
    exactShortWords?: boolean;
    includeVariationFields?: boolean;
  } = {}
): Record<string, unknown>[] {
  const { exactShortWords = false, includeVariationFields = false } = options;
  const hasSpecificTerm = terms.some((t) => !GENERIC_CATEGORY_STOPWORDS.test(t));

  return terms.map((term, idx) => {
    const corrected = correctedTerms[idx] || term;
    const prefixAlias = CORE_GEAR_PREFIX_ALIASES[term.toLowerCase()];
    const useExactShort = exactShortWords && !prefixAlias;
    const textRegexes = [buildSearchTermRegex(term, useExactShort)];
    const skuRegexes = [new RegExp(term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i")];

    if (corrected.toLowerCase() !== term.toLowerCase()) {
      textRegexes.push(buildSearchTermRegex(corrected, useExactShort));
      skuRegexes.push(new RegExp(corrected.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"));
    }

    const termCatSlugs = resolveSearchTermCategorySlugs(term);
    if (prefixAlias) {
      termCatSlugs.push(...resolveSearchTermCategorySlugs(prefixAlias));
    }
    if (corrected.toLowerCase() !== term.toLowerCase()) {
      termCatSlugs.push(...resolveSearchTermCategorySlugs(corrected));
    }
    const uniqueCatSlugs = [...new Set(termCatSlugs)];

    const skipCategoryTextForStopword = hasSpecificTerm && GENERIC_CATEGORY_STOPWORDS.test(term);

    const orConditions: Record<string, unknown>[] = textRegexes.flatMap((rx) => [
      { name: { $regex: rx } },
      { brand: { $regex: rx } },
      ...(!skipCategoryTextForStopword
        ? [
            { "categoryHierarchy.name": { $regex: rx } },
            { displayCategory: { $regex: rx } },
            { magentoCategories: { $regex: rx } },
          ]
        : []),
    ]);

    for (const skuRx of skuRegexes) {
      orConditions.push(
        { sku: { $regex: skuRx } },
        { "variants.sku": { $regex: skuRx } }
      );
      if (includeVariationFields) {
        orConditions.push(
          { "variants.attributes.motorcycle_model": { $regex: skuRx } },
          { configurableVariations: { $regex: skuRx } }
        );
      }
    }

    if (uniqueCatSlugs.length > 0) {
      orConditions.push(
        { categorySlugs: { $in: uniqueCatSlugs } },
        { categoryId: { $in: uniqueCatSlugs } },
        { "categoryHierarchy.slug": { $in: uniqueCatSlugs } }
      );
    }

    return { $or: orConditions };
  });
}

/**
 * Corrects a single token against the vocabulary if it has a typo.
 * - Words of length <= 3: never mutated (avoids bag -> bbg, kit -> kyt, adv -> agv, lock -> sock)
 * - Known typos: matched directly via COMMON_TYPO_MAP
 * - Valid words: kept as-is via MOTORCYCLE_VOCABULARY_SET
 * - Words of length 4: allows 1 typo
 * - Words of length >= 5: allows up to 2 typos
 */
export function correctTypo(token: string): string {
  const clean = token.toLowerCase().trim();
  if (clean.length <= 3 || CORE_GEAR_PREFIX_ALIASES[clean]) return clean;

  // Direct hit in curated typo map
  if (COMMON_TYPO_MAP[clean]) return COMMON_TYPO_MAP[clean];

  // Exact match in static or live catalog vocabulary
  if (MOTORCYCLE_VOCABULARY_SET.has(clean) || DYNAMIC_VOCABULARY_SET.has(clean)) return clean;

  let bestMatch = clean;
  let minDistance = Infinity;
  const maxAllowed = clean.length <= 4 ? 1 : 2;

  const checkCandidateList = (candidates: Iterable<string>) => {
    for (const word of candidates) {
      // Never mutate words into 1-3 letter short codes or brands
      if (word.length <= 3) continue;

      const dist = levenshteinDistance(clean, word);
      if (dist < minDistance && dist <= maxAllowed) {
        minDistance = dist;
        bestMatch = word;
        if (dist === 1) break;
      }
    }
  };

  checkCandidateList(MOTORCYCLE_VOCABULARY);
  if (minDistance > 1 && DYNAMIC_VOCABULARY_SET.size > 0) {
    checkCandidateList(DYNAMIC_VOCABULARY_SET);
  }

  return bestMatch;
}

/**
 * Resolves search terms with typo tolerance.
 */
export function resolveFuzzySearchTerms(rawQuery: string): {
  terms: string[];
  correctedTerms: string[];
  isCorrected: boolean;
  correctedQuery: string;
} {
  const clean = (rawQuery || "")
    .replace(/[\0\$\{\}\[\]\<\>\\]/g, "")
    .trim()
    .slice(0, 100);

  const rawTerms = clean
    .replace(/[-_]/g, " ")
    .split(/\s+/)
    .filter(Boolean);

  let isCorrected = false;
  const correctedTerms = rawTerms.map((term) => {
    const corrected = correctTypo(term);
    if (corrected !== term.toLowerCase()) {
      isCorrected = true;
    }
    return corrected;
  });

  return {
    terms: rawTerms,
    correctedTerms,
    isCorrected,
    correctedQuery: correctedTerms.join(" "),
  };
}
