const profileParams = new URLSearchParams(window.location.search);
const profileId = profileParams.get("id");
const bannerEl = document.getElementById("profile-banner");
const profileTopEl = document.querySelector(".profile-top");
const avatarEl = document.getElementById("profile-avatar");
const nameEl = document.getElementById("profile-name");
const metaEl = document.getElementById("profile-meta");
const bioEl = document.getElementById("profile-bio");
const statsEl = document.getElementById("profile-stats");
const followEl = document.getElementById("profile-follow");
const badgeEl = document.getElementById("profile-badge");
const tabForm = document.getElementById("tab-form");

if (profileId) window.registerVT({ avatar: [avatarEl, profileId], name: [nameEl, profileId] });

const setBannerVisible = (visible) => {
	if (bannerEl) bannerEl.style.display = visible ? "" : "none";
	if (profileTopEl && profileTopEl.classList) profileTopEl.classList.toggle("banner", visible);
};

if (profileParams.get("banner") === "0") {
	setBannerVisible(false);
} else {
	setBannerVisible(true);
}

if (tabForm instanceof HTMLFormElement) tabForm.addEventListener("submit", ev => ev.preventDefault());

/**
 * @param {string} name
 * @param {string | number} value
 * @param {()=>void} [onCtick]
 */
function createStatDisplay(name, value, onCtick) {
	if (!statsEl) return;
	const statDisplay = document.createElement("div");
	statDisplay.className = "stat";
	if (onCtick) {
		statDisplay.classList.add("clickable");

		statDisplay.onclick = onCtick;
	}
	const valueEl = document.createElement("strong");
	const labelEl = document.createElement("span");
	valueEl.textContent = value.toString();
	labelEl.textContent = name;
	statDisplay.appendChild(valueEl);
	statDisplay.appendChild(labelEl);
	statsEl.appendChild(statDisplay);
};

/** @param {FurzonaProfile} profile */
function renderProfile(profile) {
	if (!((bannerEl instanceof HTMLImageElement) && (avatarEl instanceof HTMLImageElement) && (nameEl instanceof HTMLElement))) return;

	const user = profile.user;
	const stats = profile.stats || {};

	const bannerUrl = user.b ? furzona.getMediaUrl(user.b) : null;
	const avatarUrl = furzona.getProfilePictureUrl(user);

	if (bannerUrl) {
		bannerEl.src = bannerUrl;
		bannerEl.alt = `${user.username} banner`;
		setBannerVisible(true);
	} else {
		bannerEl.style.display = "none";
		if (profileTopEl && profileTopEl.classList) profileTopEl.classList.remove("banner");
	}

	avatarEl.src = avatarUrl;
	avatarEl.alt = user.username;

	nameEl.textContent = user.username;

	if (badgeEl) {
		switch (user.p) {
			case 1:
				badgeEl.className = "moderator-badge";
				badgeEl.textContent = "Moderator";
				break;
			case 2:
				badgeEl.className = "admin-badge";
				badgeEl.textContent = "Admin";
				break;
		}
		badgeEl.hidden = !!user.p;
	
		if (user.t) {
			const badge = furzona.parseBadge(user.t);
			badgeEl.textContent = badge.name;
			badgeEl.style.color = badge.foregroundColor;
			badgeEl.style.backgroundColor = badge.backgroundColor;
			badgeEl.hidden = false;
	
		}
	}


	
	const renderMeta = () => {
		if (!metaEl) return;
		metaEl.textContent = `ID: ${user.id} • ${profile.following ? "Following" : "Not following"} • ${profile.online ? "Online" : "Offline"}`;
	}
	renderMeta();

	if (bioEl) bioEl.textContent = user.d || "No bio yet.";

	createStatDisplay("Posts", stats.posts, () => {
		const profileParams = new URLSearchParams({ id: user.id });
		if (user.i) profileParams.set("avatar", furzona.getProfilePictureUrl(user));
		if (user.b) profileParams.set("banner", furzona.getMediaUrl(user.b));
		if (user.username) profileParams.set("username", user.username);
		window.location.href = "posts.html?" + profileParams.toString();
	});
	createStatDisplay("Liked", stats.liked);
	createStatDisplay("Likes", stats.likes);
	createStatDisplay("Comments", stats.comments);
	createStatDisplay("Followers", stats.followers);
	createStatDisplay("Following", stats.followed);

	if (followEl instanceof HTMLButtonElement) {
		followEl.textContent = profile.following ? "Unfollow" : "Follow";
		followEl.disabled = false;
		if (!furzona.isLoggedIn) {
			followEl.disabled = true;
			followEl.textContent = "Log in to follow";
		} else {
			followEl.onclick = async () => {
				try {
					if (profile.following) {
						await furzona.unfollow(user.id);
						profile.following = false;
					} else {
						await furzona.follow(user.id);
						profile.following = true;
					}
					followEl.textContent = profile.following ? "Unfollow" : "Follow";
					renderMeta();
				} catch (error) {
					console.error("Failed to update follow:", error);
				}
			};
		}
	}

	const main = document.querySelector("main");
	const tabs = new TabScroller(main, true);

	const createPostList = (category, emptyText) => {
		const list = document.createElement("ul");
		list.className = "profile-post-list";
		const feed = new FurzonaPostListView({
			list,
			loadPosts: date => furzona.getUserPosts(user.id, date, category),
			scrollTarget: window,
			emptyText,
			restoreOnBack: false,
			onError: error => {
				console.error(`Failed to load ${category} posts:`, error);
				list.replaceChildren();
				const message = document.createElement("li");
				message.className = "meta";
				message.textContent = `Could not load ${category} posts.`;
				list.appendChild(message);
			}
		});
		return { list, load: () => feed.start() };
	};

	const createUsersList = (getter, label) => {
		const list = document.createElement("ul");
		list.className = "profile-user-list";
		let loaded = false;

		const load = async () => {
			if (loaded) return;
			loaded = true;
			const showMessage = text => {
				const item = document.createElement("li");
				item.className = "meta";
				item.textContent = text;
				list.replaceChildren(item);
			};
			showMessage(`Loading ${label.toLowerCase()}...`);

			try {
				const users = await getter(user.id);
				if (!Array.isArray(users)) throw new TypeError(`Invalid ${label.toLowerCase()} response.`);
				if (users.length === 0) {
					showMessage(`No ${label.toLowerCase()} yet.`);
					return;
				}

				list.replaceChildren();
				users.forEach(user => {
					const item = document.createElement("li");
					item.className = "card profile-list-item";
					item.appendChild(window.ui.createProfileCard(user));
					list.appendChild(item);
				});
			} catch (error) {
				console.error(`Failed to load ${label.toLowerCase()}:`, error);
				showMessage(`Could not load ${label.toLowerCase()}.`);
			}
		};

		return { list, load };
	};

	const likedPosts = createPostList("liked", "No liked posts yet.");
	const archivedPosts = createPostList("archived", "No archived posts yet.");
	const followers = createUsersList(furzona.getFollowers.bind(furzona), "Followers");
	const following = createUsersList(furzona.getFollowing.bind(furzona), "Following");

	tabs.addTab(likedPosts.list, "Liked", likedPosts.load);
	tabs.addTab(archivedPosts.list, "Archived", archivedPosts.load);
	tabs.addTab(followers.list, "Followers", followers.load);
	tabs.addTab(following.list, "Following", following.load);
	
};

if (profileId) {
	furzona.getProfile(profileId)
		.then(profile => {
			console.log("Profile data:", profile);
			renderProfile(profile);
		})
		.catch(error => {
			console.error("Failed to load profile:", error);
			if (bioEl) bioEl.textContent = "Could not load profile.";
		});
} else {
	console.error("No profile id provided in the URL.");
	if (bioEl) bioEl.textContent = "No profile id provided.";
}


