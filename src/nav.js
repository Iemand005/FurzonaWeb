// FurzonaUI nav bar mounting code for build-time rendering
// This script defines the mount() function used by the build script
// to bake the navigation bar into generated HTML files.

/**
 * Go home to the index page.
 */
function goHome() {
	window.location.href = "index.html";
}

/**
 * Mount the Furzona navigation bar into the current JSDOM document.
 * This is called during the build process to pre-render the UI.
 * @param {string} [urlPath] - Optional URL path for the current page
 */
function mount(urlPath) {
	// Ensure furzona globals are available
	if (typeof window.furzona === "undefined") {
		window.furzona = {};
	}
	if (typeof window.furzonaNavigator === "undefined") {
		window.furzonaNavigator = { openProfile: () => {}, openPost: () => {} };
	}
	if (typeof window.ui === "undefined") {
		window.ui = { getListState: () => ({ renderedIds: new Set(), posts: [] }), resetListState: () => {}, getMediaUrl: (id) => "#" };
	}

	// Find or create the navigation section
	let navSection = document.querySelector("header nav");
	if (!navSection) {
		navSection = document.createElement("nav");
		const header = document.querySelector("header");
		if (header) header.appendChild(navSection);
		else document.body.prepend(navSection);
	}

	// Create home button if missing
	if (!document.getElementById("nav-home-button")) {
		const homeBtn = document.createElement("button");
		homeBtn.type = "button";
		homeBtn.id = "nav-home-button";
		homeBtn.title = "Home";
		const homeImg = document.createElement("img");
		homeImg.src = "assets/icons/home.svg";
		homeImg.alt = "Home";
		homeBtn.appendChild(homeImg);
		homeBtn.onclick = () => { window.location.href = "index.html"; };
		homeBtn.addEventListener("click", goHome);
		navSection.appendChild(homeBtn);
	}

	// Create settings button if missing
	if (!document.getElementById("nav-settings")) {
		const settingsBtn = document.createElement("button");
		settingsBtn.type = "button";
		settingsBtn.id = "nav-settings";
		settingsBtn.title = "Settings";
		settingsBtn.setAttribute("aria-label", "Settings");
		const settingsImg = document.createElement("img");
		settingsImg.src = "assets/menu.svg";
		settingsImg.alt = "Settings";
		settingsBtn.appendChild(settingsImg);
		settingsBtn.addEventListener("click", () => { window.location.href = "settings.html"; });
		navSection.appendChild(settingsBtn);
	}

	// Create new post button if missing (excluding create-post page)
	if (!window.location.pathname.endsWith("create-post.html") && !document.getElementById("nav-new-post")) {
		const newPostBtn = document.createElement("button");
		newPostBtn.type = "button";
		newPostBtn.id = "nav-new-post";
		newPostBtn.title = "New post";
		const plus = document.createElement("span");
		plus.textContent = "+";
		plus.style.fontSize = "18px";
		plus.style.lineHeight = "1";
		newPostBtn.appendChild(plus);
		newPostBtn.addEventListener("click", () => { window.location.href = "create-post.html"; });
		navSection.appendChild(newPostBtn);
	}

	// Create login/logout link if missing
	const isLoginPage = window.location.pathname.endsWith("login.html");
	if (!isLoginPage) {
		let navSection2 = document.querySelector("header nav");
		if (!navSection2) {
			navSection2 = document.querySelector("header section:nth-child(2)") || document.createElement("nav");
			const header = document.querySelector("header");
			if (header) header.appendChild(navSection2);
			else document.body.prepend(navSection2);
		}
		const existingLoginLink = document.querySelector('a.login-link');
		if (!existingLoginLink) {
			const loginLink = document.createElement("a");
			loginLink.className = "login-link";
			loginLink.href = "login.html";
			loginLink.textContent = "Log in";
			navSection2.appendChild(loginLink);
		}
	}

	// Sync forward/back button states
	const forwardButton = document.getElementById("nav-forward");
	if (forwardButton) {
		const syncForwardState = () => {
			if (!(forwardButton instanceof HTMLButtonElement)) return;
			const canGoForward = window.navigation ? window.navigation.canGoForward : true;
			forwardButton.disabled = !canGoForward;
		};
		window.addEventListener("pageshow", syncForwardState);
		window.addEventListener("popstate", syncForwardState);
		window.navigation?.addEventListener("navigate", syncForwardState);
		syncForwardState();
	}

	// Initialize home button handler
	const homeImg = document.getElementById("nav-home");
	if (homeImg) {
		homeImg.addEventListener("click", () => {
			window.location.href = "index.html";
		});
		homeImg.style.cursor = "pointer";
	}

	// Initialize search button
	const searchButton = document.getElementById("nav-search");
	if (searchButton) {
		searchButton.addEventListener("click", () => {
			window.location.href = "search.html";
		});
	}

	// Initialize profile button (if user info available)
	const addProfileButton = () => {
		const me = window.furzona?.user;
		if (!me || !window.furzona?.isLoggedIn) return;
		const navSection3 = document.querySelector("header nav");
		if (!navSection3) return;
		const existingButton = navSection3.querySelector('button.profile-btn');
		if (existingButton) return;
		const button = document.createElement("button");
		button.type = "button";
		button.className = "profile-btn";
		button.title = me.username || "My profile";
		const img = document.createElement("img");
		img.alt = me.username || "My profile";
		img.src = window.furzona.getProfilePictureUrl(me);
		button.appendChild(img);
		button.addEventListener("click", () => {
			window.furzonaNavigator.openProfile(me);
		});
		navSection3.appendChild(button);
	};
	addProfileButton();

	// Initialize back button
	const backButton = document.getElementById("nav-back");
	if (backButton) {
		backButton.addEventListener("click", () => {
			if (history.length > 1 || window.navigation?.canGoBack) {
				history.back();
			} else {
				location.replace("index.html");
			}
		});
	}

	// Expose mount globally so the build script can call it via eval
} // end of mount function
window.mount = mount;