
function goHome() {
	window.location.href = "index.html"
}

/**
 * @param {string} str 
 * @param {string} suffix 
 */
function endsWith(str, suffix) {
  return str.slice(-suffix.length) === suffix;
}

class FurzonaNavigator {

	/**
	 * Navigate to the profile page, deriving the URL params from a user object.
	 * Accepts either a user with raw `i`/`b` media ids, or pre-resolved
	 * `avatar`/`banner` values when those ids aren't available.
	 * @param {{ id?: string, i?: string, b?: string, username?: string, avatar?: string, banner?: string|number } | null | undefined} user
	 */
	openProfile = (user) => {
		if (!user || !user.id) return;
		const params = new URLSearchParams({ id: user.id });
		if (user.i) params.set("avatar", furzona.getProfilePictureUrl(user));
		else if (user.avatar) params.set("avatar", user.avatar);
		params.set("banner", user.b ? furzona.getMediaUrl(user.b) : user.banner || 0);
		if (user.username) params.set("username", user.username);
		window.location.href = "profile.html?" + params.toString();
	};

	/**
	 * Navigate to the post page, deriving the URL params from a post object.
	 * An optional pre-resolved `imageUrl` overrides the media derived from `post.m`.
	 * @param {{ id?: string, u?: { id?: string, i?: string, username?: string }, t?: string, m?: string[] } | null | undefined} post
	 * @param {string} [imageUrl]
	 */
	openPost = (post, imageUrl) => {
		if (!post || !post.id) return;
		const u = post.u || {};
		const params = new URLSearchParams({ id: post.id });
		if (u.id) params.set("author", u.id);
		if (u.i) params.set("avatar", furzona.getProfilePictureUrl(u));
		if (u.username) params.set("username", u.username);
		if (post.t) params.set("title", post.t);
		if (imageUrl) params.set("img", imageUrl);
		else if (post.m && post.m.length) params.set("img", furzona.getMediaUrl(post.m[0]));
		window.location.href = "post.html?" + params.toString();
	};

}

class FurzonaPostListView {

	/** @param {(date: number) => Promise<FurzonaPost[]>} postLoader */
	constructor(postLoader) {
		this.postLoader = postLoader;
	}

	const loadPosts = (date) => {
		if (isLoading || !hasMorePosts) return;
		isLoading = true;

		furzona.getPosts(date).then(posts => {
			if (!posts || posts.length === 0) {
				hasMorePosts = false;
				isLoading = false;
				return;
			}

			const lastPost = ui.appendPostsToList(posts, postList);
			persistFeed();

			const lastDate = lastPost?.createdAt || lastPost?.updatedAt || null;
			if (!lastDate) hasMorePosts = false;
			isLoading = false;
		}).catch(error => {
			console.error("Failed to load posts:", error);
			hasMorePosts = false;
			isLoading = false;
		});
	};

	window.addEventListener("scroll", () => {
		const reachedBottom = window.innerHeight + window.scrollY >= document.body.scrollHeight - 200;
		if (!reachedBottom) return;

		const lastPost = postList.lastElementChild;
		const lastDate = lastPost instanceof HTMLElement ? Number(lastPost.dataset.date) : null;
		if (lastDate) {
			loadPosts(lastDate);
		} else {
			loadPosts();
		}
	});
}

class FurzonaUI {

	/** @param {Furzona} furzona */
	constructor(furzona) {
		this.furzona = furzona;
	}

	HEART_UNLIKED = "Assets/heart.svg";
	HEART_LIKED = "Assets/heart-liked.svg";

	/** @param {unknown} result @returns {{ liked: boolean|null, likes: number|null }} */
	normalize = (result) => {
		if (result === null || result === undefined) return { liked: null, likes: null };
		if (typeof result === "boolean") return { liked: result, likes: null };
		if (typeof result === "number") return { liked: null, likes: result };
		if (typeof result !== "object") return { liked: null, likes: null };
		const liked = typeof result.liked === "boolean" ? result.liked
			: typeof result.d === "boolean" ? result.d
			: null;
		const likes = typeof result.likes === "number" ? result.likes
			: typeof result.l === "number" ? result.l
			: typeof result.count === "number" ? result.count
			: null;
		return { liked, likes };
	};

	createLikeButton = (post, { liked = false, onLike, onUnlike } = {}) => {
		const handleLike = onLike || (() => furzona.likePost(post.id));
		const handleUnlike = onUnlike || (() => furzona.unlikePost(post.id));

		const button = document.createElement("button");
		button.type = "button";
		button.className = "like-btn";

		const heart = document.createElement("img");
		heart.src = liked ? HEART_LIKED : HEART_UNLIKED;
		heart.alt = "";

		const count = document.createElement("span");
		count.className = "like-count";
		count.textContent = String(post.l ?? 0);

		button.appendChild(heart);
		button.appendChild(count);
		if (liked) button.classList.add("liked");

		let liking = false;
		button.addEventListener("click", async (event) => {
			event.stopPropagation();
			if (liking) return;
			liking = true;
			try {
				const result = liked ? await handleUnlike() : await handleLike();
				const { liked: newLiked, likes: newLikes } = normalize(result);
				if (newLiked !== null) {
					liked = newLiked;
					button.classList.toggle("liked", liked);
					heart.src = liked ? HEART_LIKED : HEART_UNLIKED;
				}
				if (newLikes !== null) count.textContent = String(newLikes);
			} catch (error) {
				console.error("Failed to like:", error);
			} finally {
				liking = false;
			}
		});

		return button;
	};

	createPostElement(/** @type {FurzonaPost} */post) {
		const listItem = document.createElement("li");
		listItem.className = "post card";
		listItem.dataset.postId = post.id;
		const timestamp = Date.parse(post.createdAt || post.updatedAt || "0");
		listItem.dataset.date = String(timestamp);

		const profileCard = document.createElement("section");
		profileCard.className = "profile";
		profileCard.style.cursor = "pointer";
		const pfp = document.createElement("img");
		pfp.classList.add("pfp");
		pfp.src = furzona.getProfilePictureUrl(post.u);
		pfp.alt = post.u.username;
		pfp.dataset.transitionId = post.u.id;
		profileCard.appendChild(pfp);

		profileCard.onclick = (event) => {
			event.stopPropagation();
			window.registerVT({ avatar: [pfp, post.u.id], name: [username, post.u.id] });
			window.openProfile(post.u);
		};

		const username = document.createElement("p");
		username.textContent = post.u.username;
		profileCard.appendChild(username);
		listItem.appendChild(profileCard);

		const title = document.createElement("h2");
		title.textContent = post.t || "";
		listItem.appendChild(title);

		const description = [post.c, post.d].filter(Boolean).join("\n\n");
		if (description) {
			const descEl = document.createElement("p");
			descEl.className = "post-desc";
			descEl.textContent = description;
			listItem.appendChild(descEl);
		}

		let image = null;
		if (post.m && post.m.length > 0) {
			image = document.createElement("img");
			image.src = furzona.getMediaUrl(post.m[0]);
			image.alt = post.t || post.u.username || "Post image";
			listItem.appendChild(image);
		}

		const likeButton = this.createLikeButton(post, { liked: !!post.z });
		listItem.appendChild(likeButton);

		listItem.onclick = () => {
			window.registerVT({
				avatar: [pfp, post.u.id],
				name: [username, post.u.id],
				title: [title, post.id],
				image: [image, post.id]
			});
			window.openPost(post, image?.src);
		};

		return listItem;
	};

	appendPostsToList = (posts, list) => {
		let last = null;
		for (const post of posts) {
			if (!post || !post.id || renderedIds.has(post.id)) continue;
			renderedIds.add(post.id);
			feedPosts.push(post);
			list.appendChild(createPostElement(post));
			last = post;
		}
		if (feedPosts.length > FEED_LIMIT) feedPosts.splice(0, feedPosts.length - FEED_LIMIT);
		return last;
	};
	
	/**
	 * Shared View-Transitions manager.
	 *
	 * Pages hand the element(s) that were just clicked to `registerVT()` as
	 * `{ role: [element, id] }` pairs (role: avatar | name | title | image). The
	 * shared `pageswap` handler snapshots them under `{role}-{id}` names and
	 * cleans them up once the outgoing transition is ready. The shared
	 * `pagereveal` handler matches the equivalent feed card when arriving back
	 * from a post or profile page.
	 */
	vtOut = null;
	vtRoles = ["avatar", "name", "title", "image"];
	
	/**
	 * @param {{ avatar?: [Element | null, string], name?: [Element | null, string], title?: [Element | null, string], image?: [Element | null, string] } | null | undefined} parts
	 */
	registerVT = (parts) => { this.vtOut = parts || null; };
}


/**
 * Apply `{role}-{id}` transition names for the given parts and clear them
 * once the page transition is ready.
 * @param {{ avatar?: [Element | null, string], name?: [Element | null, string], title?: [Element | null, string], image?: [Element | null, string] }} parts
 * @param {Event} event
 */
function applyVTParts(parts, event) {
	for (const role of vtRoles) {
		const [el, id] = parts[role] || [];
		if (el && id) el.style.viewTransitionName = `${role}-${id}`;
	}
	const cleanup = () => {
		for (const role of vtRoles) {
			const [el] = parts[role] || [];
			if (el) el.style.viewTransitionName = "";
		}
	};
	event.viewTransition.ready.then(cleanup, cleanup);
}

window.addEventListener("pageswap", (event) => {
	if (!event.viewTransition) return;
	document.querySelectorAll(".pfp, .profile p").forEach(el => el.style.viewTransitionName = "");
	if (vtOut) {
		const parts = {
			avatar: vtOut.avatar,
			name: vtOut.name,
			title: vtOut.title,
			image: vtOut.image
		};
		applyVTParts(parts, event);
	}
	vtOut = null;
});

window.addEventListener("pagereveal", (event) => {
	if (!event.viewTransition) return;
	const fromURL = window.navigation?.activation?.from?.url;
	if (!fromURL) return;
	const url = new URL(fromURL);
	const fromPath = url.pathname;

	if (fromPath.endsWith("post.html")) {
		const postId = url.searchParams.get("id");
		const card = postId && document.querySelector(`[data-post-id="${postId}"]`);
		if (!card) return;
		const pfp = card.querySelector(".pfp");
		const authorId = pfp?.dataset.transitionId;
		applyVTParts({
			avatar: [pfp, authorId],
			name: [card.querySelector(".profile p"), authorId],
			title: [card.querySelector("h2"), postId],
			image: [card.querySelector(":scope > img"), postId]
		}, event);
		return;
	}

	if (fromPath.endsWith("profile.html")) {
		const id = url.searchParams.get("id");
		const pfp = id && document.querySelector(`[data-transition-id="${id}"]`);
		if (!pfp) return;
		const nameEl = pfp.closest(".profile")?.querySelector("p");
		applyVTParts({
			avatar: [pfp, id],
			name: [nameEl, id]
		}, event);
	}
});

document.addEventListener("DOMContentLoaded", () => {
	const navSection = (() => {
		const navEl = document.querySelector("header nav");
		if (navEl) return navEl;
		const searchBtn = document.getElementById("nav-search");
		if (searchBtn?.parentElement) return searchBtn.parentElement;
		return document.querySelector("header section:nth-child(2)") || null;
	})();

	const isLoginPage = endsWith(window.location.pathname, "login.html");
	if (isLoginPage) return;

	const addLoginLink = () => {
		if (furzona.isLoggedIn) return;
		if (!navSection) return;
		const link = document.createElement("a");
		link.className = "login-link";
		link.href = "login.html";
		link.textContent = "Log in";
		navSection.appendChild(link);
	};

	const addProfileButton = () => {
		const me = furzona.user;
		if (!me || !furzona.isLoggedIn) return;
		if (!navSection) return;
		const button = document.createElement("button");
		button.type = "button";
		button.className = "profile-btn";
		button.title = me.username || "My profile";
		const img = document.createElement("img");
		img.alt = me.username || "My profile";
		img.src = furzona.getProfilePictureUrl(me);
		button.appendChild(img);
		button.addEventListener("click", () => {
			window.registerVT({ avatar: [img, me.id] });
			window.openProfile(me);
		});
		navSection.appendChild(button);
	};

	const searchButton = document.getElementById("nav-search");
	if (searchButton) {
		searchButton.addEventListener("click", () => {
			window.location.href = "search.html";
		});
	}

	const homeImg = document.getElementById("nav-home");
	if (homeImg) {
		homeImg.addEventListener("click", () => {
			window.location.href = "index.html";
		});
		homeImg.style.cursor = "pointer";
	}

	const addNavHomeButton = () => {
		if (!navSection || document.getElementById("nav-home-button")) return;
		const button = document.createElement("button");
		button.type = "button";
		button.id = "nav-home-button";
		button.title = "Home";
		const img = document.createElement("img");
		img.src = "Assets/home.svg";
		img.alt = "Home";
		button.appendChild(img);
		button.onclick = goHome;
		button.addEventListener("click", goHome);
		navSection.appendChild(button);
	};

	const addNewPostButton = () => {
		if (window.location.pathname.endsWith("create-post.html")) return;
		if (!furzona.isLoggedIn) return;
		if (!navSection || document.getElementById("nav-new-post")) return;
		const button = document.createElement("button");
		button.type = "button";
		button.id = "nav-new-post";
		button.title = "New post";
		const plus = document.createElement("span");
		plus.textContent = "\uFF0B";
		plus.style.fontSize = "18px";
		plus.style.lineHeight = "1";
		button.appendChild(plus);
		button.addEventListener("click", () => {
			window.location.href = "create-post.html";
		});
		navSection.appendChild(button);
	};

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

	const forwardButton = document.getElementById("nav-forward");
	const syncForwardState = () => {
		if (!(forwardButton instanceof HTMLButtonElement)) return;
		const canGoForward = window.navigation ? window.navigation.canGoForward : true;
		forwardButton.disabled = !canGoForward;
	};
	if (forwardButton) {
		forwardButton.addEventListener("click", () => {
			history.forward();
		});
	}
	window.addEventListener("pageshow", syncForwardState);
	window.addEventListener("popstate", syncForwardState);
	window.navigation?.addEventListener("navigate", syncForwardState);

	addNavHomeButton();
	addNewPostButton();
	addProfileButton();
	addLoginLink();
	syncForwardState();

	if ('serviceWorker' in navigator) {
		navigator.serviceWorker.register('./sw.js').catch(() => {});
	}
});

document.addEventListener("contextmenu", ev => {
	if ((ev.target instanceof HTMLElement) && (ev.target.tagName === "A" || ev.target.tagName === "BUTTON"))
		ev.preventDefault();
})

const furzonaNavigator = new FurzonaNavigator;
const ui = new FurzonaUI(furzona);