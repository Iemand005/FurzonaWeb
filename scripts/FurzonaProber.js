
class FurzonaProber extends Furzona {

	static STORAGE_KEY = "furzona-prober-endpoints";

	constructor() {
		super();
		/** @type {Map<string, ProbeResult>} */
		this.foundEndpoints = new Map();
		this.load();
	}
	/**
	 * @param {string[]} endpoints
	 */
	async collect(endpoints) {
		const results = await this.probeAll(endpoints);
		let addedCount = 0;
		for (const result of results) {
			const { endpoint, methods } = result;
			if (this.foundEndpoints.has(endpoint)) {
				const existing = this.foundEndpoints.get(endpoint);
				if (existing) {
					const mergedMethods = [...new Set([...existing.methods, ...methods])];
					this.foundEndpoints.set(endpoint, { endpoint, methods: mergedMethods });
				}
			} else {
				this.foundEndpoints.set(endpoint, { endpoint, methods: [...methods] });
				addedCount++;
			}
		}
		this.save();
		return addedCount;
	}

	/**
	 * @param {string[]} endpoints
	 */
	async collectNew(endpoints) {
		return this.collect(endpoints.filter(endpoint => !this.foundEndpoints.has(endpoint)));
	}

	/**
	 * @returns {ProbeResult[]}
	 */
	get endpointsArray() {
		return Array.from(this.foundEndpoints.values());
	}

	save() {
		try {
			localStorage.setItem(FurzonaProber.STORAGE_KEY, JSON.stringify(this.endpointsArray));
		} catch (err) {
			console.error("Failed to save endpoints:", err);
		}
	}

	load() {
		try {
			const raw = localStorage.getItem(FurzonaProber.STORAGE_KEY);
			if (!raw) return;

			/** @type {ProbeResult[]} */
			const parsed = JSON.parse(raw);
			this.foundEndpoints = new Map(parsed.map(result => [result.endpoint, result]));
		} catch (err) {
			console.error("Failed to load endpoints:", err);
			this.foundEndpoints = new Map();
		}
	}
}

const furzona = new Furzona;
const furzonaProber = new FurzonaProber;
