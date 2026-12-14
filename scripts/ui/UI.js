class UIBuilder {

	/**
	 * @param {HTMLElement} container
	 */
	constructor(container) {

	}

	/** @param {{label: string, onClick: (checked: boolean) => void}[]} items  */
	static toggleList(items) {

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

		return this;
	}
}