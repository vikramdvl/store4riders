/**
 * Pure color swatch & variation string helpers shared across Catalog, Cards, QuickAdd, and PDP.
 * Kept in a lightweight, dependency-free module so catalog/homepage bundles never pull in the heavy PDP module.
 */

export const parseVariations = (
  variationsStr?: string,
  variationLabelsStr?: string
): { colors: string[]; sizes: string[]; sizeLabel: string } => {
  const colors = new Set<string>();
  const sizes = new Set<string>();
  let sizeLabel = "SIZE";

  if (variationLabelsStr) {
    // E.g. "eu_size_for_boots=EU Size for boots,color=Color"
    const labelPairs = variationLabelsStr.split(",");
    for (const pair of labelPairs) {
      const [k, lbl] = pair.split("=");
      if (k && lbl && !k.toLowerCase().includes("color") && !k.toLowerCase().includes("colour")) {
        sizeLabel = lbl.trim().toUpperCase();
        break;
      }
    }
  }

  if (!variationsStr) return { colors: [], sizes: [], sizeLabel };

  const variants = variationsStr.split("|");
  for (const variant of variants) {
    const attrs = variant.split(",");
    for (const attr of attrs) {
      const [key, value] = attr.split("=");
      if (!key || !value) continue;
      const k = key.trim().toLowerCase();
      const v = value.trim();

      if (k === "sku") continue;

      if (k.includes("color") || k.includes("colour")) {
        colors.add(v);
      } else {
        sizes.add(v);
        if (sizeLabel === "SIZE") {
          if (k === "eu_size_for_boots") {
            sizeLabel = "EU SIZE FOR BOOTS";
          } else if (!k.includes("size")) {
            sizeLabel = key.trim().replace(/_/g, " ").toUpperCase();
          }
        }
      }
    }
  }

  return {
    colors: Array.from(colors),
    sizes: Array.from(sizes),
    sizeLabel,
  };
};

/**
 * Rich color mapper for motorcycle gear:
 * Supports single colors (Black, Brown, Red) and dual/multi-tone variations
 * (e.g. "Black/Red", "Black/Grey", "Black/Orange", "Black/Blue") via diagonal CSS gradients.
 */
export const singleColorMap: Record<string, string> = {
  black: "#111111",
  noir: "#111111",
  brown: "#78350F",
  tan: "#D2B48C",
  white: "#FFFFFF",
  blanc: "#FFFFFF",
  red: "#DC2626",
  blue: "#2563EB",
  green: "#16A34A",
  grey: "#6B7280",
  gray: "#6B7280",
  "dark grey": "#374151",
  "dark gray": "#374151",
  "light grey": "#D1D5DB",
  "light gray": "#D1D5DB",
  charcoal: "#374151",
  orange: "#EA580C",
  yellow: "#EAB308",
  neon: "#CCFF00",
  "hi-vis": "#CCFF00",
  "hi-vis yellow": "#CCFF00",
  "flu green": "#CCFF00",
  "flu. green": "#CCFF00",
  "flu.green": "#CCFF00",
  "fluorescent green": "#CCFF00",
  "flu yellow": "#CCFF00",
  "flu. yellow": "#CCFF00",
  "flu.yellow": "#CCFF00",
  "fluo yellow": "#CCFF00",
  "fluo green": "#CCFF00",
  navy: "#1E3A8A",
  olive: "#556B2F",
  camo: "#4A5D4E",
  silver: "#C0C0C0",
  gold: "#D97706",
  golden: "#D4AF37",
  beige: "#E5D3B3",
  sand: "#E5D3B3",
  khaki: "#C3B091",
  maroon: "#800020",
  burgundy: "#800020",
  pink: "#EC4899",
  purple: "#7C3AED",
  teal: "#0D9488",
  cyan: "#06B6D4",
  "arctic blue": "#38BDF8",
  anthracite: "#292F36",
  "matte black": "#1A1A1A",
  "matt black": "#1A1A1A",
  "gloss black": "#111111",
  "glossy black": "#111111",
  "matte grey": "#4B5563",
  "matt grey": "#4B5563",
  "matte gray": "#4B5563",
  "matt gray": "#4B5563",
  "pearl white": "#F8FAFC",
  "gloss white": "#FFFFFF",
  "glossy white": "#FFFFFF",
  "hi-viz": "#CCFF00",
  "hi-viz green": "#CCFF00",
  fluro: "#CCFF00",
  copper: "#B87333",
  bronze: "#CD7F32",
  flu: "#CCFF00",
  clear: "#F1F5F9",
  smoke: "#4B5563",
  "dark smoke": "#1F2937",
  "light smoke": "#94A3B8",
  titanium: "#64748B",
  chrome: "#E2E8F0",
  "iridium silver": "#C0C0C0",
  "iridium blue": "#3B82F6",
  "iridium gold": "#F59E0B",
  "iridium red": "#EF4444",
  "iridium green": "#10B981",
  "iridium multi colour": "linear-gradient(135deg, #EF4444, #F59E0B, #10B981, #3B82F6, #8B5CF6)",
  "iridium rainbow": "linear-gradient(135deg, #EF4444, #F59E0B, #10B981, #3B82F6, #8B5CF6)",
  rainbow: "linear-gradient(135deg, #EF4444, #F59E0B, #10B981, #3B82F6, #8B5CF6)",
};

export const isValidCssSwatch = (val?: string): boolean => {
  if (!val || typeof val !== "string") return false;
  const trimmed = val.trim();
  if (
    trimmed.startsWith("http://") ||
    trimmed.startsWith("https://") ||
    trimmed.startsWith("/") ||
    trimmed.includes(".jpg") ||
    trimmed.includes(".png") ||
    trimmed.includes(".jpeg") ||
    trimmed.includes(".webp")
  ) {
    return false;
  }
  return true;
};

export const parseColorToBackground = (colorName: string): string => {
  if (!colorName) return "#111111";
  const clean = colorName.trim().toLowerCase();

  // standard placeholder check: return neutral medium grey instead of pitch black
  if (["standard", "default", "none", "n/a", "na", "-", "--"].includes(clean)) {
    return "#9CA3AF";
  }

  // Direct single color match
  if (singleColorMap[clean]) {
    return singleColorMap[clean];
  }

  // Extract all known colors from the string (handles "Black Orange", "Black/Orange", "Matte Black Red")
  // Sort by length descending to match "dark grey" before "grey"
  const knownKeys = Object.keys(singleColorMap).sort((a, b) => b.length - a.length);
  const foundColors: { color: string; index: number }[] = [];
  let tempStr = clean;

  for (const key of knownKeys) {
    // Ensure we match whole color words (e.g., don't match 'red' in 'colored')
    const regex = new RegExp(`(?:^|[^a-z])${key.replace(".", "\\.")}(?:$|[^a-z])`);
    const match = tempStr.match(regex);
    if (match && match.index !== undefined) {
      foundColors.push({ color: singleColorMap[key], index: match.index });
      tempStr = tempStr.replace(regex, " ".repeat(match[0].length)); // preserve string indices
    }
  }

  foundColors.sort((a, b) => a.index - b.index);
  const colors = foundColors.map((c) => c.color);

  if (colors.length > 1) {
    if (colors.length === 2) {
      return `linear-gradient(135deg, ${colors[0]} 0%, ${colors[0]} 49.5%, ${colors[1]} 50.5%, ${colors[1]} 100%)`;
    } else if (colors.length === 3) {
      return `linear-gradient(135deg, ${colors[0]} 0%, ${colors[0]} 32.8%, ${colors[1]} 33.3%, ${colors[1]} 66.1%, ${colors[2]} 66.6%, ${colors[2]} 100%)`;
    } else {
      const step = 100 / colors.length;
      const stops = colors
        .map((h, i) => {
          const start = (i * step).toFixed(1);
          const end = ((i + 1) * step).toFixed(1);
          return `${h} ${start}%, ${h} ${end}%`;
        })
        .join(", ");
      return `linear-gradient(135deg, ${stops})`;
    }
  }

  if (colors.length === 1) {
    return colors[0];
  }

  // Fallback: check substring match for any color word (without strict boundaries)
  for (const [key, hex] of Object.entries(singleColorMap)) {
    if (clean.includes(key)) {
      return hex;
    }
  }

  return "#4B5563";
};

export const inferRichColorFromUrl = (url: string, fallback: string): string => {
  if (!url) return fallback;
  if (!fallback) return fallback;

  const cleanFallback = fallback.trim().toLowerCase();
  // NEVER override existing multi-tone or finish-specific color names
  if (
    cleanFallback.includes("/") ||
    cleanFallback.includes("matt") ||
    cleanFallback.includes("matte") ||
    cleanFallback.includes("gloss") ||
    cleanFallback.split(/\s+/).length > 1
  ) {
    return fallback;
  }

  const parts = url.toLowerCase().split(/[-_/+.\s]/);
  const colors: string[] = [];
  let finish = "";

  const knownKeys = Object.keys(singleColorMap);
  for (const p of parts) {
    if (knownKeys.includes(p) && !colors.includes(p.charAt(0).toUpperCase() + p.slice(1))) {
      colors.push(p.charAt(0).toUpperCase() + p.slice(1));
    } else if (p === "gloss" || p === "matte" || p === "matt") {
      finish = p === "gloss" ? "Gloss" : "Matt";
    }
  }

  if (colors.length > 1 || (colors.length === 1 && finish && fallback.toLowerCase() !== colors[0].toLowerCase())) {
    const colorStr = colors.join("/");
    return finish ? `${colorStr} ${finish}` : colorStr;
  }

  return fallback;
};
