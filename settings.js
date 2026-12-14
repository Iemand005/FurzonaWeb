const IMAGE_CACHE_SETTING_KEY = "furzona.cacheCdnImages";
const imageCacheToggle = document.getElementById("cache-cdn-images");
const settingsStatus = document.getElementById("settings-status");
const settings = document.getElementById("settings");

if (settings) {
	settings.appendChild(UI.sections([
		{
			title: "Personaliation",
			content: UI.toggleList([
				{
					label: "Position menu to the left",
					onToggle: checked => {

					}
				},
				{
					label: "Use simple search",
					onToggle: checked => {
						
					}
				}
			])
		}
	]))
}

if (imageCacheToggle instanceof HTMLInputElement && settingsStatus instanceof HTMLElement) {
	imageCacheToggle.checked = localStorage.getItem(IMAGE_CACHE_SETTING_KEY) !== "false";

	if (!("serviceWorker" in navigator) || typeof MessageChannel !== "function") {
		imageCacheToggle.disabled = true;
		settingsStatus.textContent = "Service worker image caching is unavailable in this browser.";
	} else {
		let lastSavedValue = imageCacheToggle.checked;

		const getActiveWorker = async () => {
			let timeout;
			try {
				const registration = await Promise.race([
					navigator.serviceWorker.ready,
					new Promise((_, reject) => {
						timeout = window.setTimeout(() => reject(new Error("Service worker did not become ready.")), 10000);
					})
				]);
				if (!registration.active) throw new Error("No active service worker is available.");
				return registration.active;
			} finally {
				window.clearTimeout(timeout);
			}
		};

		const sendSetting = async (enabled) => {
			const worker = await getActiveWorker();
			const channel = new MessageChannel();
			return new Promise((resolve, reject) => {
				const timeout = window.setTimeout(() => {
					channel.port1.close();
					reject(new Error("The service worker did not confirm the setting."));
				}, 5000);
				channel.port1.onmessage = event => {
					window.clearTimeout(timeout);
					channel.port1.close();
					if (event.data?.ok) resolve();
					else reject(new Error("The service worker could not save the setting."));
				};
				try {
					worker.postMessage({ type: "SET_CDN_IMAGE_CACHE", enabled }, [channel.port2]);
				} catch (error) {
					window.clearTimeout(timeout);
					channel.port1.close();
					reject(error);
				}
			});
		};

		const saveSetting = async enabled => {
			const previousValue = localStorage.getItem(IMAGE_CACHE_SETTING_KEY);
			imageCacheToggle.disabled = true;
			settingsStatus.textContent = "Saving setting…";
			try {
				localStorage.setItem(IMAGE_CACHE_SETTING_KEY, String(enabled));
				await sendSetting(enabled);
				lastSavedValue = enabled;
				settingsStatus.textContent = enabled
					? "CDN image caching is on."
					: "CDN image caching is off.";
			} catch (error) {
				if (previousValue === null) localStorage.removeItem(IMAGE_CACHE_SETTING_KEY);
				else localStorage.setItem(IMAGE_CACHE_SETTING_KEY, previousValue);
				imageCacheToggle.checked = lastSavedValue;
				settingsStatus.textContent = "Could not update the image caching setting.";
				console.error("Failed to update CDN image caching setting:", error);
			} finally {
				imageCacheToggle.disabled = false;
			}
		};

		imageCacheToggle.addEventListener("change", () => {
			void saveSetting(imageCacheToggle.checked);
		});
		void saveSetting(imageCacheToggle.checked);
	}
}
