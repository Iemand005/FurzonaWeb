const postList = document.getElementById("posts-list");

if (postList instanceof HTMLUListElement) {
	let isLoading = false;
	let hasMorePosts = true;
	const renderedIds = new Set();
	const feedPosts = [];
	const FEED_KEY = "furzona-feed-v1";
	const FEED_LIMIT = 60;

	const persistFeed = () => {
		try {
			sessionStorage.setItem(FEED_KEY, JSON.stringify(feedPosts));
		} catch (error) {
			console.warn("Could not persist feed:", error);
		}
	};

	

	const appendPosts = (posts) => {
		let last = null;
		for (const post of posts) {
			if (!post || !post.id || renderedIds.has(post.id)) continue;
			renderedIds.add(post.id);
			feedPosts.push(post);
			postList.appendChild(createPostElement(post));
			last = post;
		}
		if (feedPosts.length > FEED_LIMIT) feedPosts.splice(0, feedPosts.length - FEED_LIMIT);
		return last;
	};

	const restoreFeed = () => {
		try {
			const raw = sessionStorage.getItem(FEED_KEY);
			if (!raw) return;
			const posts = JSON.parse(raw);
			if (Array.isArray(posts) && posts.length) appendPosts(posts);
		} catch (error) {
			console.warn("Could not restore feed:", error);
		}
	};

	const loadPosts = (date) => {
		if (isLoading || !hasMorePosts) return;
		isLoading = true;

		furzona.getPosts(date).then(posts => {
			if (!posts || posts.length === 0) {
				hasMorePosts = false;
				isLoading = false;
				return;
			}

			const lastPost = appendPosts(posts);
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

	const backFromContent = (() => {
		const from = window.navigation?.activation?.from?.url;
		if (!from) return false;
		const path = new URL(from).pathname;
		return path.endsWith("post.html") || path.endsWith("profile.html");
	})();

	if (backFromContent) restoreFeed();
	loadPosts();
}