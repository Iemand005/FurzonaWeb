
import fs from 'node:fs';
let s = fs.readFileSync('scripts/ui/FurzonaUI.js', 'utf8');
const start = s.indexOf("/**\n * @typedef {(");
const end = s.indexOf("class FurzonaUIBuilder {");
if (start < 0 || end < 0) throw new Error('not found ' + start + ' ' + end);
const block = `/** @type {Record<FurzonaIconName, string>} */
const FURZONA_ICONS = /** @type {Record<FurzonaIconName, string>} */ ({

});
`;
s = s.slice(0, start) + block + s.slice(end);
s = s.replace(
`	static icon(name, options = {}) {
		const icons = /** @type {Record<string, string> | undefined} */ (globalThis.FURZONA_ICONS);
		const svgSource = icons?.[name];`,
`	static icon(name, options = {}) {
		const svgSource = FURZONA_ICONS[name];`
);
s = s.replace(
`		svg.classList.add("ui-icon");
		svg.dataset.icon = name;`,
`		svg.classList.add("ui-icon");
		svg.dataset.icon = String(name);`
);
fs.writeFileSync('scripts/ui/FurzonaUI.js', s);
console.log('ok');
