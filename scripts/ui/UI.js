function UI() {}

/** @param {{label: string, onClick: (checked: boolean) => void}[]} items  */
UI.toggleList = function(items) {

	const list = document.createElement("ul");
	items.forEach(item => {
		const listItem = document.createElement("li");
		const label = document.createElement('label');
		const checkbox = document.createElement("input");
		checkbox.type = "checkbox";
		label.textContent = item.label;
		checkbox.ontoggle = () => item.onClick(checkbox.checked);
		listItem.appendChild(label);
		label.appendChild(checkbox);
	});

	this.t

	return list;
}