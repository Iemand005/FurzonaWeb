function UI() {}

/** @param {{label: string, onToggle: (checked: boolean) => void}[]} items  */
UI.toggleList = function(items) {

	const list = document.createElement("ul");
	items.forEach(item => {
		const listItem = document.createElement("li");
		const label = document.createElement('label');
		const checkbox = document.createElement("input");
		checkbox.type = "checkbox";
		label.textContent = item.label;
		checkbox.ontoggle = () => item.onToggle(checkbox.checked);
		listItem.appendChild(label);
		label.appendChild(checkbox);
	});

	return list;
};

/**
 * @param {string} title
 * @param {HTMLElement} content
 */
UI.section = function(title, content) {
	const section = document.createElement("section");
	const header = document.createElement("h2");
	header.textContent = title;
	section.appendChild(header);
	section.appendChild(content);
	return section;
}

/** @param {{title: string, content: HTMLElement}[]} sections */
UI.sections = function(sections) {
	const article = document.createElement("article");
	sections.forEach(function (section) {
		article.appendChild(UI.section(section.title, section.content));
	});
	return article;
};