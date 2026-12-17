# X Timeline Keeper · X 时间线位置保持

[中文](#中文) | [English](#english)

---

## 中文

在 X（Twitter）上点进一条帖子，看完返回时，时间线经常跳回顶部或者刷新到别的地方，找不到刚才看到哪了。这个浏览器插件就是解决这个问题的。

### 功能
- **自动找回位置**：浏览时持续记录屏幕顶部的帖子。返回时间线后如果位置丢了，会自动向下滚动找到刚才那条帖子，并对齐到原来的位置。找的过程中你一滚动就会停止。
- **新标签页打开帖子**（可选，默认关）：点帖子直接在新标签页打开，时间线页面完全不动。
- 「为你推荐」「正在关注」分开记录，列表、书签、个人主页也能用。
- 刷新页面后不会自动跳转，而是显示一个「回去」按钮。
- 所有数据只保存在你自己的浏览器里，不联网、不收集任何信息。

### 安装
1. 点本页右上方绿色的 **Code** 按钮 → **Download ZIP**，下载后解压。
2. Chrome 打开 `chrome://extensions`（Edge 打开 `edge://extensions`）。
3. 打开右上角的 **开发者模式**。
4. 点 **加载已解压的扩展程序**，选择解压出来的文件夹。
5. 刷新 X 页面即可（已经打开的 X 标签页都要刷新一次，插件才会生效）。

点浏览器工具栏里的插件图标可以打开设置。

### 已知限制
「为你推荐」有时会被 X 整个替换，原来的帖子已经不在时间线里，这时会提示没找到。想要完全不丢，可以开启「新标签页打开帖子」。X 改版后可能需要更新插件。

---

## English

On X (Twitter), when you open a post and go back, the timeline often jumps to the top or reloads, and you lose your place. This extension brings you back to where you were.

### Features
- **Auto restore**: remembers the posts at the top of your screen while you scroll. If X loses your position when you come back, it scrolls down to find that post and aligns it exactly. Scrolling yourself cancels the search.
- **Open posts in a new tab** (optional, off by default): the timeline page never moves.
- Separate positions for "For you" / "Following"; also works on lists, bookmarks and profiles.
- After a page reload it offers a "Go back" button instead of jumping automatically.
- Everything stays in your browser's local storage. No network requests, no tracking.

### Install
1. Click the green **Code** button → **Download ZIP**, then unzip it.
2. Open `chrome://extensions` (or `edge://extensions`).
3. Turn on **Developer mode**.
4. Click **Load unpacked** and select the unzipped folder.
5. Reload X (every X tab that was already open needs one reload).

Click the extension icon in the toolbar for settings.

### Known limitations
"For you" is sometimes replaced entirely by X, so the old post no longer exists; the extension will tell you it couldn't find it. Use "Open posts in a new tab" if you never want to lose your place. X layout changes may require updates.

## License
[MIT](LICENSE)
