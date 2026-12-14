import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

/** @type {"filled" | "outlined" | "round" | "sharp" | "two-tone"} */
const style = "filled";
const uiFile = path.resolve("scripts/ui/FurzonaUI.js");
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

const heartSvg = `<svg width="16" height="16" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
  <path fill="currentColor" d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/>
</svg>`;

map["heart"] = heartSvg;
map["heart-liked"] = heartSvg;

const sourceText = fs.readFileSync(uiFile, "utf8");
const sourceFile = ts.createSourceFile(uiFile, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);

/** @type {{ start: number, end: number } | null} */
let target = null;
for (const stmt of sourceFile.statements) {
  if (!ts.isVariableStatement(stmt)) continue;
  for (const decl of stmt.declarationList.declarations) {
    if (!ts.isIdentifier(decl.name) || decl.name.text !== "FURZONA_ICONS") continue;
    if (!decl.initializer) continue;
    let expr = decl.initializer;
    if (ts.isParenthesizedExpression(expr)) expr = expr.expression;
    if (ts.isAsExpression(expr)) expr = expr.expression;
    if (ts.isParenthesizedExpression(expr)) expr = expr.expression;
    if (!ts.isObjectLiteralExpression(expr)) continue;
    target = { start: expr.getStart(sourceFile), end: expr.getEnd() };
  }
}
if (!target) throw new Error("Could not find FURZONA_ICONS object literal in " + uiFile);

const props = Object.keys(map).map((name) =>
  ts.factory.createPropertyAssignment(
    ts.factory.createStringLiteral(name),
    ts.factory.createStringLiteral(map[name]),
  ),
);
const objectLiteral = ts.factory.createObjectLiteralExpression(props, true);
const printer = ts.createPrinter({ newLine: ts.NewLineKind.LineFeed, removeComments: false });
const printed = printer.printNode(ts.EmitHint.Expression, objectLiteral, sourceFile);

const next = sourceText.slice(0, target.start) + printed + sourceText.slice(target.end);
fs.writeFileSync(uiFile, next);

console.log(`Updated ${uiFile} with ${Object.keys(map).length} icons`);
if (missing) process.exit(1);
