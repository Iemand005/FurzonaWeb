
class FurzonaProber extends Furzona {

	static STORAGE_KEY = "furzona-prober-endpoints";

	constructor() {
		super();
		/** @type {Map<string, ProbeResult>} */
		this.foundEndpoints = new Map();
		this.load();
	}
	
	/**
	 * @param {string} endpoint
	 * @returns {Promise<Method[]>}
	 */
	async probeBlast(endpoint) {
		/** @type {Method[]} */
		const methods = ["GET", "POST", "PUT"];
		
		return Promise.all(methods.map(method => 
			this.requestWithCare(endpoint, method).then(() => ({ method, success: true })).catch((/**@type {FurzonaError}*/reason) => ({ method, success: reason.status !== 429 && reason.code !== -1 }))
		)).then(results => results.filter(r => r.success).map(v => v.method));
	}
	/**
	 * @param {string} endpoint
	 * @returns {Promise<Method[]>}
	 */
	async probe(endpoint) {
		/** @type {Method[]} */
		const methods = ["GET", "POST", "PUT"];
		/** @type {Method[]} */
		const successful = [];

		for (const method of methods) {
			try {
				await this.requestWithCare(endpoint, method);
				successful.push(method);
			} catch (reason) {
				if (!(reason instanceof FurzonaError)) throw reason;
				const success = reason.status !== 429 && reason.code !== -1;
				if (success) successful.push(method);
			}
		}

		return successful;
	}
	/**
	 * @param {string[]} endpoints
	 * @returns {Promise<ProbeResult[]>}
	 */
	async probeAllBlast(endpoints) { return (await Promise.all(endpoints.map(async endpoint => ({ endpoint, methods: await this.probe(endpoint) })))).filter(result => result.methods.length > 0); }
	/**
	 * @param {string[]} endpoints
	 * @param {number} timeout
	 * @returns {Promise<ProbeResult[]>}
	 */
	async probeAll(endpoints, timeout = 300) {

		const results = [];

		for (const endpoint of endpoints) {
			const methods = await this.probe(endpoint);
			if (methods.length > 0) results.push({ endpoint, methods });
			await this.delay(timeout);
		}

		return results;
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

const furzonaProber = new FurzonaProber;
