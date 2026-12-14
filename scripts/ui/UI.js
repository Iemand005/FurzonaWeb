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
			const toggle = document.createElement("input");
			toggle.type = "checkbox";
			label.textContent = item.label;
			listItem.appendChild(label);
			listItem.ontoggle = 
		})
	}
}