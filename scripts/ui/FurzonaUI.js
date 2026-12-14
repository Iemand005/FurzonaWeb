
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

/** @type {Record<FurzonaIconName, string>} */
const FURZONA_ICONS = /** @type {Record<FurzonaIconName, string>} */ ({
    "arrow_back": "<svg fill=\"currentColor\" xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\"><path d=\"M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z\"/></svg>",
    "arrow_forward": "<svg fill=\"currentColor\" xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\"><path d=\"m12 4-1.41 1.41L16.17 11H4v2h12.17l-5.58 5.59L12 20l8-8z\"/></svg>",
    "search": "<svg fill=\"currentColor\" xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\"><path d=\"M15.5 14h-.79l-.28-.27A6.471 6.471 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z\"/></svg>",
    "settings": "<svg fill=\"currentColor\" xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\"><path d=\"M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.488.488 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.484.484 0 0 0-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z\"/></svg>",
    "home": "<svg fill=\"currentColor\" xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\"><path d=\"M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z\"/></svg>",
    "comment": "<svg fill=\"currentColor\" xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\"><path d=\"M21.99 4c0-1.1-.89-2-1.99-2H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h14l4 4-.01-18zM18 14H6v-2h12v2zm0-3H6V9h12v2zm0-3H6V6h12v2z\"/></svg>",
    "thumb_up": "<svg fill=\"currentColor\" xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\"><path d=\"M1 21h4V9H1v12zm22-11c0-1.1-.9-2-2-2h-6.31l.95-4.57.03-.32c0-.41-.17-.79-.44-1.06L14.17 1 7.59 7.59C7.22 7.95 7 8.45 7 9v10c0 1.1.9 2 2 2h9c.83 0 1.54-.5 1.84-1.22l3.02-7.05c.09-.23.14-.47.14-.73v-2z\"/></svg>",
    "menu": "<svg fill=\"currentColor\" xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\"><path d=\"M3 18h18v-2H3v2zm0-5h18v-2H3v2zm0-7v2h18V6H3z\"/></svg>",
    "more_vert": "<svg fill=\"currentColor\" xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\"><path d=\"M12 8c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z\"/></svg>",
    "text_snippet": "<svg fill=\"currentColor\" xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\"><path d=\"m20.41 8.41-4.83-4.83c-.37-.37-.88-.58-1.41-.58H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V9.83c0-.53-.21-1.04-.59-1.42zM7 7h7v2H7V7zm10 10H7v-2h10v2zm0-4H7v-2h10v2z\"/></svg>",
    "person": "<svg fill=\"currentColor\" xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\"><path d=\"M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z\"/></svg>",
    "delete": "<svg fill=\"currentColor\" xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\"><path d=\"M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z\"/></svg>",
    "emoji_emotions": "<svg fill=\"currentColor\" xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\"><path d=\"M11.99 2C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2zM8.5 8c.83 0 1.5.67 1.5 1.5S9.33 11 8.5 11 7 10.33 7 9.5 7.67 8 8.5 8zM12 18c-2.28 0-4.22-1.66-5-4h10c-.78 2.34-2.72 4-5 4zm3.5-7c-.83 0-1.5-.67-1.5-1.5S14.67 8 15.5 8s1.5.67 1.5 1.5-.67 1.5-1.5 1.5z\"/></svg>",
    "notifications": "<svg fill=\"currentColor\" xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\"><path d=\"M12 22c1.1 0 2-.9 2-2h-4a2 2 0 0 0 2 2zm6-6v-5c0-3.07-1.64-5.64-4.5-6.32V4c0-.83-.67-1.5-1.5-1.5s-1.5.67-1.5 1.5v.68C7.63 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2z\"/></svg>",
    "notifications_active": "<svg fill=\"currentColor\" xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\"><path d=\"M7.58 4.08 6.15 2.65C3.75 4.48 2.17 7.3 2.03 10.5h2a8.445 8.445 0 0 1 3.55-6.42zm12.39 6.42h2c-.15-3.2-1.73-6.02-4.12-7.85l-1.42 1.43a8.495 8.495 0 0 1 3.54 6.42zM18 11c0-3.07-1.64-5.64-4.5-6.32V4c0-.83-.67-1.5-1.5-1.5s-1.5.67-1.5 1.5v.68C7.63 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2v-5zm-6 11c.14 0 .27-.01.4-.04.65-.14 1.18-.58 1.44-1.18.1-.24.15-.5.15-.78h-4c.01 1.1.9 2 2.01 2z\"/></svg>",
    "add": "<svg fill=\"currentColor\" xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\"><path d=\"M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z\"/></svg>",
    "flag": "<svg fill=\"currentColor\" xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\"><path d=\"M14.4 6 14 4H5v17h2v-7h5.6l.4 2h7V6z\"/></svg>",
    "heart": "<svg width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" xmlns=\"http://www.w3.org/2000/svg\">\n  <path fill=\"currentColor\" d=\"M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z\"/>\n</svg>",
    "heart-liked": "<svg width=\"16\" height=\"16\" viewBox=\"0 0 24 24\" xmlns=\"http://www.w3.org/2000/svg\">\n  <path fill=\"currentColor\" d=\"M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z\"/>\n</svg>"
});

class FurzonaUIBuilder {

	/** @param {FurzonaIconName} iconName */
	iconButton(iconName) {
		const button = document.createElement("button");
		button.type = "button";
		button.appendChild(this.icon(iconName));
		return button;
	}

	/**
	 * @param {string} title
	 * @param {boolean | {
	 *   backButton?: boolean,
	 *   forwardButton?: boolean,
	 *   searchButton?: boolean,
	 *   settingsButton?: boolean,
	 *   notificationsButton?: boolean,
	 *   menuButton?: boolean,
	 *   smileyButton?: boolean,
	 *   newPostButton?: boolean,
	 *   loginLink?: boolean
	 * }} [options]
	 */
	buildHeader(title, options = {}) {
		const opts = typeof options === "boolean" ? { backButton: options } : (options || {});
		const header = document.createElement("header");
		header.dataset.baked = "build";

		const brand = document.createElement("section");
		const logo = document.createElement("img");
		logo.src = "assets/Logo.png";
		logo.alt = "Furzona logo";
		logo.id = "nav-home";
		brand.appendChild(logo);

		const heading = document.createElement("h1");
		heading.textContent = title;
		brand.appendChild(heading);
		header.appendChild(brand);

		const nav = document.createElement("nav");

		const addButton = (id, iconName, label) => {
			const button = this.iconButton(iconName);
			button.id = id;
			button.title = label;
			button.setAttribute("aria-label", label);
			nav.appendChild(button);
			return button;
		};

		if (opts.backButton) addButton("nav-back", "arrow_back", "Back");
		if (opts.forwardButton) addButton("nav-forward", "arrow_forward", "Forward");
		if (opts.notificationsButton) addButton("nav-notifications", "notifications_active", "Notifications");
		if (opts.searchButton) addButton("nav-search", "search", "Search");
		if (opts.settingsButton) addButton("nav-settings", "settings", "Settings");
		if (opts.smileyButton) addButton("nav-smiley", "emoji_emotions", "Reactions");
		if (opts.menuButton) addButton("nav-menu", opts.menuIcon || "menu", "Menu");

		if (opts.newPostButton) {
			const newPostBtn = document.createElement("button");
			newPostBtn.type = "button";
			newPostBtn.id = "nav-new-post";
			newPostBtn.title = "New post";
			newPostBtn.setAttribute("aria-label", "New post");
			const plus = document.createElement("span");
			plus.textContent = "+";
			plus.style.fontSize = "18px";
			plus.style.lineHeight = "1";
			newPostBtn.appendChild(plus);
			nav.appendChild(newPostBtn);
		}

		if (opts.loginLink) {
			const loginLink = document.createElement("a");
			loginLink.className = "login-link";
			loginLink.href = "login.html";
			loginLink.textContent = "Log in";
			nav.appendChild(loginLink);
		}

		header.appendChild(nav);
		return header;
	}

	buildMenu() {
		const menuRoot = document.createElement("dialog");
		const menuNav = document.createElement("nav");
		menuRoot.appendChild(menuNav);
		return menuRoot;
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
		const svgSource = FURZONA_ICONS[name];
		if (!svgSource) throw new Error(`Unknown icon: ${name}`);

		const template = document.createElement("template");
		template.innerHTML = svgSource.trim();
		const node = template.content.firstElementChild;
		if (!(node instanceof SVGElement)) throw new Error(`Invalid SVG icon: ${name}`);

		const svg = /** @type {SVGElement} */ (node.cloneNode(true));
		svg.classList.add("ui-icon");
		svg.dataset.icon = String(name);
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
	const isLoginPage = endsWith(window.location.pathname, "login.html");
	const isSearchPage = endsWith(window.location.pathname, "search.html");
	const isHomePage = endsWith(window.location.pathname, "index.html") || window.location.pathname === "/" || window.location.pathname.endsWith("/");

	const existingHeader = document.querySelector("header");
	// Build-time may bake a header; only create one at runtime when missing.
	// This keeps source HTML runnable as a plain website.
	const shouldReplaceHeader = !existingHeader || !existingHeader.dataset.bakedBy;
	if (shouldReplaceHeader) {
		const title = existingHeader?.querySelector("h1")?.textContent?.trim()
			|| document.querySelector("title")?.textContent?.replace(/^Furzona Lite\s*-\s*/i, "")
			|| "Furzona";
		const isProfilePage = endsWith(window.location.pathname, "profile.html");
		const builtHeader = uiBuilder.buildHeader(title, isProfilePage
			? { backButton: true, forwardButton: false, smileyButton: true, menuButton: true, menuIcon: "more_vert" }
			: {
				backButton: !isHomePage && !isLoginPage && !isSearchPage,
				forwardButton: !isHomePage && !isLoginPage && !isSearchPage,
				notificationsButton: isHomePage,
				searchButton: true,
				settingsButton: !isLoginPage && !isSearchPage && !isHomePage,
				menuButton: isHomePage,
				newPostButton: false,
				loginLink: !isLoginPage
			});
		if (existingHeader) existingHeader.replaceWith(builtHeader);
		else document.body.prepend(builtHeader);
	}

	// Keep a menu root for future UI; no-op if not used yet.
	if (!document.querySelector("dialog.menu-root")) {
		const menu = uiBuilder.buildMenu();
		menu.className = "menu-root";
		document.body.appendChild(menu);
	}

	const navSection = (() => {
		const navEl = document.querySelector("header nav");
		if (navEl) return navEl;
		const searchBtn = document.getElementById("nav-search");
		if (searchBtn?.parentElement) return searchBtn.parentElement;
		return document.querySelector("header section:nth-child(2)") || null;
	})();

	const ensureLoginLink = () => {
		if (isLoginPage || window.furzona?.isLoggedIn || !navSection) return;
		if (navSection.querySelector("a.login-link")) return;
		const link = document.createElement("a");
		link.className = "login-link";
		link.href = "login.html";
		link.textContent = "Log in";
		navSection.appendChild(link);
	};

	const addProfileButton = () => {
		const me = window.furzona?.user;
		if (!me || !window.furzona?.isLoggedIn || !navSection) return;
		if (navSection.querySelector("button.profile-btn")) return;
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

	const bindNavButton = (id, handler) => {
		const el = document.getElementById(id);
		if (!el || el.dataset.bound === "1") return;
		el.addEventListener("click", handler);
		el.dataset.bound = "1";
	};

	bindNavButton("nav-search", () => { window.location.href = "search.html"; });
	bindNavButton("nav-settings", () => { window.location.href = "settings.html"; });
	bindNavButton("nav-new-post", () => { window.location.href = "create-post.html"; });
	bindNavButton("nav-menu", () => {
		const dialog = document.querySelector("dialog.menu-root");
		if (dialog instanceof HTMLDialogElement) {
			if (dialog.open) dialog.close();
			else dialog.showModal();
		}
	});

	const homeImg = document.getElementById("nav-home");
	if (homeImg && homeImg.dataset.bound !== "1") {
		homeImg.addEventListener("click", () => { window.location.href = "index.html"; });
		homeImg.style.cursor = "pointer";
		homeImg.dataset.bound = "1";
	}
	ensureLoginLink();
	addProfileButton();

	const addNavHomeButton = () => {
		if (!navSection || document.getElementById("nav-home-button")) return;
		const button = document.createElement("button");
		button.type = "button";
		button.id = "nav-home-button";
		button.title = "Home";
		button.setAttribute("aria-label", "Home");
		button.appendChild(uiBuilder.icon("home"));
		button.addEventListener("click", goHome);
		navSection.appendChild(button);
	};

	const addSettingsButton = () => {
		if (!navSection || document.getElementById("nav-settings")) return;
		const existingButton = navSection.querySelector("#nav-settings");
		const button = existingButton || document.createElement("button");
		button.type = "button";
		button.id = "nav-settings";
		button.title = "Settings";
		button.setAttribute("aria-label", "Settings");

		const existingIcon = button.querySelector("img, svg");
		const icon = uiBuilder.icon("settings");
		if (existingIcon) existingIcon.replaceWith(icon);
		else button.appendChild(icon);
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

	// addNavHomeButton();
	// addSettingsButton();
	// addNewPostButton();
	// addProfileButton();
	// addLoginLink();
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
window.FurzonaUIBuilder = FurzonaUIBuilder;
window.FurzonaUI = FurzonaUI;
window.FurzonaPostListView = FurzonaPostListView;
