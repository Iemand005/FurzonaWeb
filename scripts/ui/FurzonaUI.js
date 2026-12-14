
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

	/** @param {Furzona} [furzona] */
	constructor(furzona = window.furzona) {
		this.furzona = furzona;
	}

	/**
	 * Navigate to the profile page, deriving the URL params from a user object.
	 * Accepts either a user with raw `i`/`b` media ids, or pre-resolved
	 * `avatar`/`banner` values when those ids aren't available.
	 * @param {{ id?: string, i?: string|null, b?: string|null, username?: string, avatar?: string, banner?: string|number } | null | undefined} user
	 */
	openProfile = (user) => {
		if (!user || !user.id) return;
		const params = new URLSearchParams({ id: user.id });
		if (user.i) params.set("avatar", this.furzona.getMediaUrl(user.i));
		else if (user.avatar) params.set("avatar", user.avatar);
		params.set("banner", user.b ? this.furzona.getMediaUrl(user.b) : user.banner || 0);
		if (user.username) params.set("username", user.username);
		window.location.href = "profile.html?" + params.toString();
	};

	/**
	 * Navigate to the post page, deriving the URL params from a post object.
	 * An optional pre-resolved `imageUrl` overrides the media derived from `post.m`.
	 * @param {{ id?: string, u?: { id?: string, i?: string|null, username?: string }, t?: string, m?: string[] } | null | undefined} post
	 * @param {string} [imageUrl]
	 */
	openPost = (post, imageUrl) => {
		if (!post || !post.id) return;
		const u = post.u || {};
		const params = new URLSearchParams({ id: post.id });
		if (u.id) params.set("author", u.id);
		if (u.i) params.set("avatar", this.furzona.getMediaUrl(u.i));
		if (u.username) params.set("username", u.username);
		if (post.t) params.set("title", post.t);
		if (imageUrl) params.set("img", imageUrl);
		else if (post.m && post.m.length) params.set("img", this.furzona.getMediaUrl(post.m[0]));
		window.location.href = "post.html?" + params.toString();
	};

}

/**
 * A plain, date-cursor driven post list.
 *
 * ```js
 * const feed = new FurzonaPostListView({
 *   list: document.getElementById("posts-list"),
 *   loadPosts: (date) => furzona.getPosts(date)
 * });
 * feed.start();
 * ```
 *
 * `loadPosts` receives the date of the last (oldest) post that was already
 * rendered and must resolve with the next page of posts. Whenever the element
 * that actually scrolls reaches the bottom, the same callback is called again
 * with the newest cursor.
 */
class FurzonaPostListView {

	/**
	 * @param {HTMLUListElement | {
	 *   list: HTMLUListElement,
	 *   loadPosts: (date?: number) => Promise<FurzonaPost[]>,
	 *   ui?: FurzonaUI,
	 *   scrollTarget?: HTMLElement | Window | null,
	 *   threshold?: number,
	 *   feedLimit?: number,
	 *   emptyText?: string,
	 *   persistKey?: string | null,
	 *   restoreOnBack?: boolean,
	 *   onUpdate?: ((view: FurzonaPostListView, posts: FurzonaPost[]) => void) | null,
	 *   onError?: ((error: unknown) => void) | null
	 * }} listOrOptions
	 * @param {(date?: number) => Promise<FurzonaPost[]>} [loadPosts]
	 * @param {object} [extra]
	 */
	constructor(listOrOptions, loadPosts, extra = {}) {
		const options = listOrOptions instanceof HTMLElement
			? { list: listOrOptions, loadPosts, ...extra }
			: (listOrOptions || {});

		if (!(options.list instanceof HTMLUListElement)) {
			throw new TypeError("FurzonaPostListView needs a <ul> element passed as `list`.");
		}
		if (typeof options.loadPosts !== "function") {
			throw new TypeError("FurzonaPostListView needs a `loadPosts(date)` callback.");
		}

		this.list = options.list;
		this.loadPosts = options.loadPosts;
		this.ui = options.ui || window.ui || new FurzonaUI(window.furzona);
		this.threshold = typeof options.threshold === "number" ? options.threshold : 200;
		this.feedLimit = typeof options.feedLimit === "number" ? options.feedLimit : 60;
		this.emptyText = options.emptyText || "";
		this.persistKey = options.persistKey || null;
		this.restoreOnBack = options.restoreOnBack !== false;
		this.onUpdate = options.onUpdate || null;
		this.onError = options.onError || null;

		/** Cursor passed to the API: timestamp (ms) of the oldest rendered post. */
		this.lastDate = 0;
		this.isLoading = false;
		this.isRefreshing = false;
		this.hasMore = true;

		/** @type {HTMLElement | Window | null} */
		this._scrollTargetOption = options.scrollTarget || null;
		/** @type {HTMLElement | Window | null} */
		this._scrollTarget = null;
		this._attached = false;
		this._raf = 0;
		/** @type {HTMLLIElement | null} */
		this._emptyEl = null;

		this._state = this.ui.getListState(this.list);
		this._handleScroll = this._handleScroll.bind(this);
		this._handlePageShow = this._handlePageShow.bind(this);
	}

	/** @returns {FurzonaPost[]} */
	get posts() { return this._state.posts; }

	/** @returns {Set<string>} */
	get renderedIds() { return this._state.renderedIds; }

	/** Attach the scroll listener and load the first page. */
	start() {
		this.attach();
		/** @type {FurzonaPost[]} */
		let restoredPosts = [];
		if (this.persistKey && this.restoreOnBack && this._cameFromContentPage()) {
			restoredPosts = this.restoreFromStorage();
		}
		const initialLoad = this.load(this.lastDate || undefined);
		if (restoredPosts.length > 0) this.refreshLatest();
		return initialLoad;
	}

	/** Attach the scroll/resize listeners to whatever element actually scrolls. */
	attach() {
		if (this._attached) return;
		this._scrollTarget = this._resolveScrollTarget();
		this._scrollTarget.addEventListener("scroll", this._handleScroll, { passive: true });
		window.addEventListener("resize", this._handleScroll, { passive: true });
		window.addEventListener("pageshow", this._handlePageShow);
		this._attached = true;
	}

	detach() {
		if (!this._attached || !this._scrollTarget) return;
		this._scrollTarget.removeEventListener("scroll", this._handleScroll);
		window.removeEventListener("resize", this._handleScroll);
		window.removeEventListener("pageshow", this._handlePageShow);
		this._attached = false;
	}

	destroy() {
		this.detach();
		if (this._raf) {
			cancelAnimationFrame(this._raf);
			this._raf = 0;
		}
	}

	/** Forget all rendered posts and start over with the next `start()`. */
	reset() {
		this.detach();
		this.list.replaceChildren();
		this._state = this.ui.resetListState(this.list);
		this.lastDate = 0;
		this.isLoading = false;
		this.hasMore = true;
		this._emptyEl = null;
	}

	/**
	 * Load the next page. Omit `date` to ask for the newest page.
	 * @param {number} [date]
	 * @returns {Promise<FurzonaPost[]>}
	 */
	async load(date = this.lastDate || undefined) {
		if (this.isLoading || !this.hasMore) return [];
		this.isLoading = true;
		this.list.setAttribute("aria-busy", "true");

		/** @type {FurzonaPost[]} */
		let posts;
		try {
			posts = await this.loadPosts(date) || [];
		} catch (error) {
			this.isLoading = false;
			this.list.removeAttribute("aria-busy");
			this.hasMore = false;
			if (this.onError) this.onError(error);
			else console.error("Failed to load posts:", error);
			return [];
		}

		this.isLoading = false;
		this.list.removeAttribute("aria-busy");

		if (!Array.isArray(posts) || posts.length === 0) {
			this.hasMore = false;
			this._showEmpty();
			return [];
		}

		this._hideEmpty();
		const { added } = this.ui.appendPostsToList(posts, this.list, {
			state: this._state,
			feedLimit: this.feedLimit
		});

		const cursorBefore = this.lastDate;
		this._rememberDate(posts[posts.length - 1]);

		// If the server keeps returning the same page we must stop scrolling.
		if (!added && this.lastDate === cursorBefore) this.hasMore = false;

		this._persist();
		if (this.onUpdate) this.onUpdate(this, this._state.posts);
		this._loadUntilScrollable();
		return posts;
	}

	/** Alias used by callers that want to trigger a page manually. */
	loadMore() { return this.load(this.lastDate || undefined); }

	/**
	 * Fetch the newest page and merge it into the restored list without clearing it.
	 * @returns {Promise<FurzonaPost[]>}
	 */
	async refreshLatest() {
		if (this.isRefreshing) return [];
		this.isRefreshing = true;

		try {
			const posts = await this.loadPosts();
			if (!Array.isArray(posts)) throw new TypeError("Latest posts response must be an array.");
			if (posts.length === 0) return [];

			/** @type {HTMLLIElement[]} */
			const newItems = [];
			/** @type {FurzonaPost[]} */
			const newPosts = [];
			const seenIds = new Set();
			let mergedCount = 0;

			for (const post of posts) {
				if (!post || !post.id || seenIds.has(post.id)) continue;
				seenIds.add(post.id);

				const existingItem = Array.from(this.list.children).find(item => item.dataset.postId === post.id);
				if (existingItem instanceof HTMLLIElement) {
					this.ui.updatePostElement(existingItem, post);
					const stateIndex = this._state.posts.findIndex(item => item.id === post.id);
					if (stateIndex >= 0) this._state.posts[stateIndex] = post;
					else this._state.posts.unshift(post);
					this._state.renderedIds.add(post.id);
					mergedCount++;
					continue;
				}

				newItems.push(this.ui.createPostElement(post));
				newPosts.push(post);
				this._state.renderedIds.add(post.id);
				this._rememberDate(post);
				mergedCount++;
			}

			if (mergedCount === 0) return posts;

			for (const item of newItems.reverse()) this.list.prepend(item);
			if (newPosts.length > 0) this._state.posts.unshift(...newPosts);
			if (this.feedLimit > 0 && this._state.posts.length > this.feedLimit) {
				this._state.posts.splice(this.feedLimit);
			}

			this._hideEmpty();
			this._persist();
			if (this.onUpdate) this.onUpdate(this, this._state.posts);
			return posts;
		} catch (error) {
			console.error("Failed to refresh latest posts:", error);
			return [];
		} finally {
			this.isRefreshing = false;
		}
	}

	/**
	 * Add posts that were already fetched/cached without calling the API.
	 * @param {FurzonaPost[]} posts
	 * @returns {FurzonaPost[]}
	 */
	restore(posts) {
		if (!Array.isArray(posts) || posts.length === 0) return this._state.posts;
		this._hideEmpty();
		this.ui.appendPostsToList(posts, this.list, { state: this._state, feedLimit: this.feedLimit });
		this._rememberDate(posts[posts.length - 1]);
		return this._state.posts;
	}

	/**
	 * Store the current posts in sessionStorage so navigating back to the feed
	 * can re-render them instantly.
	 * @returns {FurzonaPost[]}
	 */
	restoreFromStorage() {
		if (!this.persistKey) return [];
		try {
			const raw = sessionStorage.getItem(this.persistKey);
			if (!raw) return [];
			const posts = JSON.parse(raw);
			if (!Array.isArray(posts)) return [];
			return this.restore(posts);
		} catch (error) {
			console.warn("Could not restore list:", error);
			return [];
		}
	}

	_persist() {
		if (!this.persistKey) return;
		try {
			sessionStorage.setItem(this.persistKey, JSON.stringify(this._state.posts));
		} catch (error) {
			console.warn("Could not persist list:", error);
		}
	}

	_cameFromContentPage() {
		const from = window.navigation?.activation?.from?.url;
		if (!from) return false;
		try {
			const path = new URL(from).pathname;
			return path.endsWith("post.html") || path.endsWith("profile.html");
		} catch (error) {
			return false;
		}
	}

	/** @param {FurzonaPost | undefined} post */
	_toTimestamp(post) {
		if (!post) return 0;
		const raw = post.createdAt || post.updatedAt;
		if (!raw) return 0;
		const timestamp = typeof raw === "number" ? raw : Date.parse(raw);
		return Number.isFinite(timestamp) ? timestamp : 0;
	}

	/**
	 * Keep the cursor at the oldest timestamp we have seen, so refreshed
	 * ("newest") pages can't move it forward again.
	 * @param {FurzonaPost | undefined} post
	 */
	_rememberDate(post) {
		const timestamp = this._toTimestamp(post);
		if (timestamp && (!this.lastDate || timestamp < this.lastDate)) this.lastDate = timestamp;
	}

	_resolveScrollTarget() {
		if (this._scrollTargetOption) return this._scrollTargetOption;

		let el = this.list.parentElement;
		while (el && el !== document.body) {
			if (el instanceof HTMLElement) {
				const style = window.getComputedStyle(el);
				// Don't require the element to overflow *yet*: a feed that starts
				// empty becomes scrollable as soon as the first page renders.
				if (/(auto|scroll|overlay)/.test(style.overflowY)) return el;
			}
			el = el.parentElement;
		}
		return window;
	}

	_handleScroll() {
		if (this._raf) return;
		this._raf = requestAnimationFrame(() => {
			this._raf = 0;
			if (this.isLoading || !this.hasMore) return;
			if (!this._isAtBottom()) return;
			this.load(this.lastDate || undefined);
		});
	}

	_handlePageShow(event) {
		if (event.persisted && this.persistKey) this.refreshLatest();
	}

	_isAtBottom() {
		const target = this._scrollTarget || window;
		if (target === window || target === document || target === document.documentElement || target === document.body) {
			const scroller = document.scrollingElement || document.documentElement;
			return window.innerHeight + window.scrollY >= scroller.scrollHeight - this.threshold;
		}
		if (!(target instanceof HTMLElement)) return false;
		return target.scrollTop + target.clientHeight >= target.scrollHeight - this.threshold;
	}

	_showEmpty() {
		if (!this.emptyText || this.list.childElementCount > 0) return;
		this._emptyEl = document.createElement("li");
		this._emptyEl.className = "meta";
		this._emptyEl.textContent = this.emptyText;
		this.list.appendChild(this._emptyEl);
	}

	_hideEmpty() {
		if (!this._emptyEl) return;
		this._emptyEl.remove();
		this._emptyEl = null;
	}

	/**
	 * A short first page (or a very tall window) may not create a scrollbar at
	 * all. Keep asking for older pages until the list scrolls or runs out.
	 */
	_loadUntilScrollable() {
		if (!this.hasMore || this.isLoading) return;
		requestAnimationFrame(() => {
			if (!this.hasMore || this.isLoading) return;
			if (this._isAtBottom()) this.load(this.lastDate || undefined);
		});
	}
}

/**
 * @typedef {(
 *  "add" |
 *  "arrow_back" |
 *  "comment" |
 *  "delete" |
 *  "emoji_emotions" |
 *  "heart" |
 *  "heart-liked" |
 *  "home" |
 *  "menu" |
 *  "notifications" |
 *  "notifications_active" |
 *  "person" |
 *  "search" |
 *  "settings" |
 *  "text_snippet" |
 *  "thumb_up"
 * )} FurzonaIconName
 */

class FurzonaUIBuilder {
	/** 
	 * @param {string} title 
	 * @param {boolean} [backButton]
	 */
	buildHeader(title, backButton) {
		const header = document.createElement("header");
		if (backButton) {
			const backButton = document.createElement("button");
			header.appendChild(backButton);
		}
		const heading = document.createElement("h1");
		heading.textContent = title;
		header.appendChild(heading);
		const burgerMenu  = document.createElement("button");
		header.appendChild(burgerMenu);
		return header;
	}

	/**
	 * Create an inline SVG icon element.
	 * The icon uses `currentColor`, so its color follows the surrounding text/CSS color.
	 * @param {FurzonaIconName} name
	 * @param {{ className?: string, label?: string }} [options]
	 * @returns {SVGElement}
	 */
	icon(name, options = {}) {
		return FurzonaUIBuilder.icon(name, options);
	}

	/**
	 * Create an inline SVG icon element.
	 * @param {FurzonaIconName} name
	 * @param {{ className?: string, label?: string }} [options]
	 * @returns {SVGElement}
	 */
	static icon(name, options = {}) {
		const icons = /** @type {Record<string, string> | undefined} */ (globalThis.FURZONA_ICONS);
		const svgSource = icons?.[name];
		if (!svgSource) throw new Error(`Unknown icon: ${name}`);

		const template = document.createElement("template");
		template.innerHTML = svgSource.trim();
		const node = template.content.firstElementChild;
		if (!(node instanceof SVGElement)) throw new Error(`Invalid SVG icon: ${name}`);

		const svg = /** @type {SVGElement} */ (node.cloneNode(true));
		svg.classList.add("ui-icon");
		svg.dataset.icon = name;
		svg.setAttribute("aria-hidden", options.label ? "false" : "true");
		svg.setAttribute("focusable", "false");
		if (options.label) {
			svg.setAttribute("role", "img");
			svg.setAttribute("aria-label", options.label);
		}
		if (options.className) svg.classList.add(...options.className.split(/\s+/).filter(Boolean));
		return svg;
	}
}

/** View-transition roles shared by the pageswap/pagereveal handlers. */
const vtRoles = ["avatar", "name", "title", "image"];
/** @type {Record<string, [Element | null, string]> | null} */
let vtOut = null;

class FurzonaUI {

	/**
	 * @param {Furzona} [furzona]
	 * @param {FurzonaNavigator} [navigator]
	 */
	constructor(furzona, navigator) {
		this.furzona = furzona;
		this.navigator = navigator;
		/** @type {WeakMap<Element, { renderedIds: Set<string>, posts: FurzonaPost[] }>} */
		this._listStates = new WeakMap();
	}

	HEART_UNLIKED = "assets/heart.svg";
	HEART_LIKED = "assets/heart-liked.svg";

	/**
	 * @param {FurzonaIconName} name
	 * @param {{ className?: string, label?: string }} [options]
	 * @returns {SVGElement}
	 */
	icon(name, options) {
		return FurzonaUIBuilder.icon(name, options);
	}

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
		const handleLike = onLike || (() => this.furzona.likePost(post.id));
		const handleUnlike = onUnlike || (() => this.furzona.unlikePost(post.id));

		const button = document.createElement("button");
		button.type = "button";
		button.className = "like-btn";

		let heart = this.icon(liked ? "heart-liked" : "heart", { className: "like-icon" });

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
				const { liked: newLiked, likes: newLikes } = this.normalize(result);
				if (newLiked !== null) {
					liked = newLiked;
					button.classList.toggle("liked", liked);
					const nextHeart = this.icon(liked ? "heart-liked" : "heart", { className: "like-icon" });
					heart.replaceWith(nextHeart);
					heart = nextHeart;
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

	/** @param {FurzonaUserBase} user @param {{ asListItem?: boolean }} [options] */
	createProfileCard = (user, { asListItem = false } = {}) => {
		const profileCard = document.createElement(asListItem ? "li" : "section");
		profileCard.className = asListItem ? "profile profile-list-item card" : "profile";
		profileCard.style.cursor = "pointer";

		const pfp = document.createElement("img");
		pfp.className = "pfp";
		pfp.src = this.furzona.getProfilePictureUrl(user);
		pfp.alt = user.username;
		pfp.dataset.transitionId = user.id;
		profileCard.appendChild(pfp);

		const username = document.createElement("p");
		profileCard.appendChild(username);

		this.updateProfileCard(profileCard, user);

		return profileCard;
	};

	/**
	 * Update a rendered profile card without replacing its DOM nodes.
	 * @param {HTMLElement} profileCard
	 * @param {FurzonaUserBase} user
	 */
	updateProfileCard = (profileCard, user) => {
		const pfp = profileCard.querySelector(".pfp");
		const username = profileCard.querySelector("p");
		if (!(pfp instanceof HTMLImageElement) || !(username instanceof HTMLElement)) {
			throw new TypeError("Profile card is missing its avatar or username.");
		}

		const avatarUrl = this.furzona.getProfilePictureUrl(user);
		if (pfp.getAttribute("src") !== avatarUrl) pfp.src = avatarUrl;
		pfp.alt = user.username;
		pfp.dataset.transitionId = user.id;
		username.textContent = user.username;

		profileCard.onclick = (event) => {
			event.stopPropagation();
			this.registerVT({ avatar: [pfp, user.id], name: [username, user.id] });
			this.openProfile(user);
		};
	};

	/** @param {FurzonaPost} post */
	createPostElement = (post) => {
		const listItem = document.createElement("li");
		listItem.className = "post card";
		this.updatePostElement(listItem, post);
		return listItem;
	};

	/**
	 * Update one post card in place, retaining its root and unchanged controls.
	 * @param {HTMLLIElement} listItem
	 * @param {FurzonaPost} post
	 */
	updatePostElement = (listItem, post) => {
		listItem.dataset.postId = post.id;
		listItem.dataset.date = String(Date.parse(post.createdAt || post.updatedAt || "0"));

		const findChild = selector => Array.from(listItem.children).find(child => child.matches(selector)) || null;

		let profileCard = findChild(".profile");
		if (!profileCard) {
			profileCard = this.createProfileCard(post.u);
			listItem.appendChild(profileCard);
		} else {
			this.updateProfileCard(profileCard, post.u);
		}

		let title = findChild("h2");
		if (!title) {
			title = document.createElement("h2");
			listItem.appendChild(title);
		}
		title.textContent = post.t || "";

		const description = [post.c, post.d].filter(Boolean).join("\n\n");
		let descriptionEl = findChild(".post-desc");
		if (description) {
			if (!descriptionEl) {
				descriptionEl = document.createElement("p");
				descriptionEl.className = "post-desc";
				listItem.insertBefore(descriptionEl, findChild("img") || findChild(".like-btn"));
			}
			descriptionEl.textContent = description;
		} else if (descriptionEl) {
			descriptionEl.remove();
		}

		let image = findChild("img");
		const media = post.m && post.m.length > 0 ? post.m[0] : null;
		if (media) {
			if (!image) {
				image = document.createElement("img");
				image.loading = "lazy";
				listItem.insertBefore(image, findChild(".like-btn"));
			}
			const mediaUrl = this.furzona.getMediaUrl(media);
			if (image.getAttribute("src") !== mediaUrl) image.src = mediaUrl;
			image.alt = post.t || post.u.username || "Post image";
		} else if (image) {
			image.remove();
			image = null;
		}

		const likeButton = findChild(".like-btn");
		const liked = !!post.z;
		const likeCount = String(post.l ?? 0);
		if (!likeButton) {
			listItem.appendChild(this.createLikeButton(post, { liked }));
		} else {
			const currentCount = likeButton.querySelector(".like-count")?.textContent;
			if (likeButton.classList.contains("liked") !== liked || currentCount !== likeCount) {
				likeButton.replaceWith(this.createLikeButton(post, { liked }));
			}
		}

		listItem.onclick = () => {
			const pfp = profileCard.querySelector(".pfp");
			const username = profileCard.querySelector("p");
			this.registerVT({
				avatar: [pfp, post.u.id],
				name: [username, post.u.id],
				title: [title, post.id],
				image: [image, post.id]
			});
			this.openPost(post, image?.src);
		};
	};

	/** @param {Element} list */
	getListState = (list) => {
		let state = this._listStates.get(list);
		if (!state) {
			state = { renderedIds: new Set(), posts: [] };
			this._listStates.set(list, state);
		}
		return state;
	};

	/** @param {Element} list */
	resetListState = (list) => {
		this._listStates.delete(list);
		return this.getListState(list);
	};

	/**
	 * Append posts to a list, skipping ids that are already rendered.
	 * @param {FurzonaPost[]} posts
	 * @param {HTMLUListElement} list
	 * @param {{ state?: { renderedIds: Set<string>, posts: FurzonaPost[] }, feedLimit?: number }} [options]
	 * @returns {{ added: number, last: FurzonaPost | null }}
	 */
	appendPostsToList = (posts, list, options = {}) => {
		const state = options.state || this.getListState(list);
		const feedLimit = typeof options.feedLimit === "number" ? options.feedLimit : 60;
		let added = 0;
		/** @type {FurzonaPost | null} */
		let last = null;

		for (const post of posts) {
			if (!post || !post.id || state.renderedIds.has(post.id)) continue;
			state.renderedIds.add(post.id);
			state.posts.push(post);
			list.appendChild(this.createPostElement(post));
			added++;
			last = post;
		}

		if (feedLimit > 0 && state.posts.length > feedLimit) {
			state.posts.splice(0, state.posts.length - feedLimit);
		}

		return { added, last };
	};

	/**
	 * Navigate helpers used by the list renderer. They prefer the injected
	 * navigator but keep working through the legacy `window.open*` globals.
	 * @param {Parameters<FurzonaNavigator["openProfile"]>[0]} user
	 */
	openProfile = (user) => {
		if (this.navigator) this.navigator.openProfile(user);
		else if (typeof window.openProfile === "function") window.openProfile(user);
	};

	/**
	 * @param {Parameters<FurzonaNavigator["openPost"]>[0]} post
	 * @param {string} [imageUrl]
	 */
	openPost = (post, imageUrl) => {
		if (this.navigator) this.navigator.openPost(post, imageUrl);
		else if (typeof window.openPost === "function") window.openPost(post, imageUrl);
	};

	/**
	 * Register the element(s) that were just clicked for the next view
	 * transition.
	 * @param {{ avatar?: [Element | null, string], name?: [Element | null, string], title?: [Element | null, string], image?: [Element | null, string] } | null | undefined} parts
	 */
	registerVT = (parts) => { vtOut = parts || null; };
}


/**
 * Apply `{role}-{id}` transition names for the given parts and clear them
 * once the page transition is ready.
 * @param {{ avatar?: [Element | null, string], name?: [Element | null, string], title?: [Element | null, string], image?: [Element | null, string] }} parts
 * @param {Event & { viewTransition: ViewTransition }} event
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



	const header = document.querySelector("header");

	const newHeader = uiBuilder.buildHeader("Home", true);

	header?.replaceWith(newHeader);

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
		if (window.furzona?.isLoggedIn) return;
		if (!navSection) return;
		const link = document.createElement("a");
		link.className = "login-link";
		link.href = "login.html";
		link.textContent = "Log in";
		navSection.appendChild(link);
	};

	const addProfileButton = () => {
		const me = window.furzona?.user;
		if (!me || !window.furzona?.isLoggedIn) return;
		if (!navSection) return;
		const button = document.createElement("button");
		button.type = "button";
		button.className = "profile-btn";
		button.title = me.username || "My profile";
		const img = document.createElement("img");
		img.alt = me.username || "My profile";
		img.src = window.furzona.getProfilePictureUrl(me);
		button.appendChild(img);
		button.addEventListener("click", () => {
			ui.registerVT({ avatar: [img, me.id] });
			furzonaNavigator.openProfile(me);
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
		img.src = "assets/icons/home.svg";
		img.alt = "Home";
		button.appendChild(img);
		button.onclick = goHome;
		button.addEventListener("click", goHome);
		navSection.appendChild(button);
	};

	const addSettingsButton = () => {
		if (!navSection || document.getElementById("nav-settings")) return;
		const existingButton = navSection.querySelector('button img[src="assets/menu.svg"]')?.closest("button");
		const button = existingButton || document.createElement("button");
		button.type = "button";
		button.id = "nav-settings";
		button.title = "Settings";
		button.setAttribute("aria-label", "Settings");

		let icon = button.querySelector("img");
		if (!icon) {
			icon = document.createElement("img");
			icon.src = "assets/menu.svg";
			button.appendChild(icon);
		}
		icon.alt = "Settings";
		button.addEventListener("click", () => {
			window.location.href = "settings.html";
		});
		if (!existingButton) navSection.appendChild(button);
	};

	const addNewPostButton = () => {
		if (window.location.pathname.endsWith("create-post.html")) return;
		if (!window.furzona?.isLoggedIn) return;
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
	addSettingsButton();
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

const furzonaNavigator = new FurzonaNavigator(window.furzona);
const uiBuilder = new FurzonaUIBuilder;
const ui = new FurzonaUI(window.furzona, furzonaNavigator);

// Keep the old page-level API working while pages migrate to the classes.
window.furzonaNavigator = furzonaNavigator;
window.ui = ui;
window.openProfile = furzonaNavigator.openProfile;
window.openPost = furzonaNavigator.openPost;
window.registerVT = ui.registerVT;
window.createLikeButton = ui.createLikeButton;
window.FurzonaNavigator = FurzonaNavigator;
window.FurzonaUI = FurzonaUI;
window.FurzonaPostListView = FurzonaPostListView;
