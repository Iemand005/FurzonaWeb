import fs from "node:fs";
import path from "node:path";

/** @type {"filled" | "outlined" | "round" | "sharp" | "two-tone"} */
const style = "filled";
const outDir = "src/assets/icons"; // change to your assets dir
const icons = [
	"arrow_back",
	"search",
	"settings",
	"home",
  "message", "chat", "comment",
  "article", "text_snippet", "note", "insert_drive_file",
  "person",               // user
  "delete",               // trash can
  "emoji_emotions",       // emoji (smiley)
  "notifications",        // bell
  "notifications_active", // bell with the buzz lines
  "add",                  // plus
  "description",          // paper document with text lines
];

const srcDir = path.join("node_modules/@material-design-icons/svg", style);

fs.rmSync(outDir, { recursive: true, force: true }); // keeps the folder in sync with the list
fs.mkdirSync(outDir, { recursive: true });

let missing = 0;
for (const name of icons) {
  const src = path.join(srcDir, `${name}.svg`);
  if (!fs.existsSync(src)) {
    console.error(`Missing icon: ${name} (${style})`);
    missing++;
    continue;
  }
  fs.copyFileSync(src, path.join(outDir, `${name}.svg`));
}

console.log(`Copied ${icons.length - missing} icons to ${outDir}`);
if (missing) process.exit(1);