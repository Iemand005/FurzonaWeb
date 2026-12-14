import fs from "node:fs";
import path from "node:path";

/** @type {"filled" | "outlined" | "round" | "sharp" | "two-tone"} */
const style = "filled";
const outFile = "scripts/ui/furzona-icons.js";
const icons = [
  "arrow_back",
  "arrow_forward",
  "search",
  "settings",
  "home",
  "comment",
  "thumb_up",
  "menu",
  "text_snippet",
  "person",
  "delete",
  "emoji_emotions",
  "notifications",
  "notifications_active",
  "add",
];

const srcDir = path.join("node_modules/@material-design-icons/svg", style);
fs.mkdirSync(path.dirname(outFile), { recursive: true });

/** @type {Record<string, string>} */
const map = {};
let missing = 0;
for (const name of icons) {
  const src = path.join(srcDir, name + ".svg");
  if (!fs.existsSync(src)) {
    console.error(`Missing icon: ${name} (${style})`);
    missing++;
    continue;
  }
  let svg = fs.readFileSync(src, "utf8").trim();
  svg = svg.replace("<svg ", '<svg fill="currentColor" ');
  map[name] = svg;
}

function cleanCustomSvg(file) {
  let svg = fs.readFileSync(file, "utf8").trim();
  svg = svg
    .replace(/<\?xml[^?]*\?>\s*/g, "")
    .replace(/<!--[\s\S]*?-->\s*/g, "")
    .replace(/fill="[^"]+"/g, 'fill="currentColor"');
  if (!/fill="currentColor"/.test(svg)) svg = svg.replace("<svg ", '<svg fill="currentColor" ');
  svg = svg.replace(/(<svg[^>]*?)\sfill="currentColor"([^>]*?)\sfill="currentColor"/, '$1 fill="currentColor"$2');
  return svg.trim();
}

// Custom app icons (not from Material package).
map["heart"] = cleanCustomSvg("assets/heart.svg");
map["heart-liked"] = cleanCustomSvg("assets/heart-liked.svg");

const names = Object.keys(map);
const typeUnion = names.map((n) => JSON.stringify(n)).join(" | ");
const lines = [];
lines.push("/** @typedef {" + typeUnion + "} FurzonaIconName */");
lines.push("/** @type {Record<FurzonaIconName, string>} */");
lines.push("const FURZONA_ICONS = {");
for (const name of names) {
  lines.push("  " + JSON.stringify(name) + ": " + JSON.stringify(map[name]) + ",");
}
lines.push("};");
lines.push('if (typeof window !== "undefined") window.FURZONA_ICONS = FURZONA_ICONS;');
lines.push("");

fs.writeFileSync(outFile, lines.join("\n"));
console.log(`Wrote ${names.length} icons to ${outFile}`);
if (missing) process.exit(1);
