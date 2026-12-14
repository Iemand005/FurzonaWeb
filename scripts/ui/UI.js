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

}