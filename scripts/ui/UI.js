class UIBuilder {

	/**
	 * @param {HTMLElement} container
	 */
	constructor(container) {

	}

	/** @param {{label: string, onClick: ()=>void}[]} items  */
	toggleList(items) {

		const list = document.createElement("ul");
		items.forEach(item => {
			const listItem = document.createElement("li");
			const label = document.createElement('label');
			const checkbox = document.createElement("input");
			checkbox.type = "checkbox";
			label.textContent = item.label;
			listItem.ontoggle = item.onClick;
			listItem.appendChild(label);
			listItem.appendChild(checkbox);
		});
	}
}