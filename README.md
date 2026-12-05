# 真心话大冒险 · 联机版（GitHub Codespaces 部署）

两台设备**不在同一网络**也能玩：服务跑在 GitHub 的云端容器里，你和好友各自用浏览器打开同一个 `https://` 链接。

- 走 **443 端口**，不受手机运营商封高位端口的影响
- **零依赖**：不需要 `npm install`
- 房间状态在内存里，容器停止后房间消失（重开即恢复题目全量）

---

## 一、上传到你自己的 GitHub 仓库（约 3 分钟）

1. 打开 https://github.com/new ，Repository name 随便填（例如 `truth-or-dare`），选 **Private** 或 Public 都行，点 **Create repository**
2. 在新仓库页面点 **uploading an existing file**（或 `Add file → Upload files`）
3. 把本文件夹里的**全部内容**拖进去：
   ```
   server.js
   package.json
   public/index.html
   public/styles.css
   public/app.js
   .devcontainer/devcontainer.json
   .gitignore
   ```
   > 注意：`public` 和 `.devcontainer` 是文件夹，拖拽时会保留目录结构。GitHub 网页上传会忽略以 `.` 开头的文件夹，如果 `.devcontainer` 没上去，就手动 `Add file → Create new file`，文件名填 `.devcontainer/devcontainer.json`，把内容粘进去。
4. 点 **Commit changes**

## 二、开启 Codespace（约 1 分钟）

1. 仓库页面点绿色 **Code** 按钮 → **Codespaces** 标签 → **Create codespace on main**
2. 等容器构建完成（第一次约 1–3 分钟）。`.devcontainer` 会自动把服务拉起来
3. 如果没自动启动，在底部终端敲一次：
   ```bash
   node server.js
   ```
   看到 `服务已启动` 或 `本机访问: http://localhost:5178` 就成了

## 三、拿到公网链接（关键一步）

1. 打开 **PORTS** 面板（终端旁边的标签，或 `Ctrl+Shift+P → Ports: Focus on Ports View`）
2. 找到端口 **5178**，右键 → **Port Visibility** → **Public**
   - 若 `devcontainer.json` 生效，这里默认已经是 public
3. 复制那一行的 **Forwarded Address**，形如：
   ```
   https://super-duper-fish-xxxx-5178.app.github.dev
   ```
4. 这个链接发给好友，**你俩各自用浏览器打开**，一个人「创建房间」拿房间号，另一个人填号加入

> 端口必须是 Public。私有端口只有登录你 GitHub 账号的人能打开，好友会看到 401。

## 四、注意事项

| 事项 | 说明 |
|---|---|
| 免费额度 | 个人账号约 **120 核时/月**（2 核容器≈60 小时）。只在要玩的时候开着，玩完在 Codespaces 列表里 **Stop** |
| 自动停止 | 闲置 **30 分钟**自动停。停掉后链接打不开，重新打开 Codespace 即可，房间会重置 |
| 链接泄露 | 链接里带随机串，但设为 public 后知道链接的人都能进。房间本身最多 2 人，第三个进会被拒 |
| 国内速度 | Codespaces 在微软 Azure，国内访问速度中等，够玩文字游戏 |
| 数据 | 房间在内存里，容器重启即丢失；聊天记录存在各自浏览器 localStorage |

## 五、故障排查

- **打开链接是 401 / 需要登录** → 端口没设成 Public
- **页面能开但点了没反应** → 容器里的 `node server.js` 没在跑，终端重新执行
- **两个人都能开页面但互相看不到** → 确认两人用的是**同一个**转发链接（房间号来自同一个服务实例）
- **长时间没动静后没反应** → Codespace 睡了，重新打开
