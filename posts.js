const params = new URLSearchParams(window.location.search);
const userId = params.get("id");
const postList = document.getElementById("posts-list");
const postsHeader = document.getElementById("posts-header");
const postsOwnerAvatar = document.getElementById("posts-owner-avatar");
const postsOwnerName = document.getElementById("posts-owner-name");
const pageTitle = document.getElementById("page-title");

if (userId && postsHeader && postsOwnerAvatar && postsOwnerName) {
	const avatar = params.get("avatar");
	const username = params.get("username");
	if (avatar) postsOwnerAvatar.src = avatar;
	postsOwnerAvatar.alt = username || "Owner avatar";
	postsOwnerName.textContent = username ? `${username}'s posts` : "Posts";
	postsHeader.hidden = false;
	postsHeader.style.cursor = "pointer";
	postsHeader.onclick = () => {
		window.registerVT({ avatar: [postsOwnerAvatar, userId], name: [postsOwnerName, userId] });
		window.openProfile({
			id: userId,
			username,
			avatar,
			banner: params.get("banner")
		});
	};
	if (pageTitle) pageTitle.textContent = username ? `${username}'s posts` : "Posts";
}

if (postList instanceof HTMLUListElement) {
	const feed = new FurzonaPostListView({
		list: postList,
		loadPosts: userId
			? (date) => furzona.getUserPosts(userId, date)
			: (date) => furzona.getPosts(date),
		emptyText: userId ? "No posts from this user yet." : "No posts yet."
	});

	window.feed = feed;
	feed.start();
}
