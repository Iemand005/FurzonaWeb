const postList = document.getElementById("posts-list");

if (postList instanceof HTMLUListElement) {
	const feed = new FurzonaPostListView({
		list: postList,
		loadPosts: (date) => furzona.getPosts(date),
		persistKey: "furzona-feed-v1",
		restoreOnBack: true,
		emptyText: "No posts yet."
	});

	window.feed = feed;
	feed.start();
}
