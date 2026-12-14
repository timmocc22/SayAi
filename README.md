# SayAi

本地优先的 AI 视频工作室。浏览器只连这台机器，项目、分镜、素材、任务和成片都在本机的 SQLite 和 `data/` 目录里。没有云端渲染。

## 运行

需要 Node.js 22.13 或更新、pnpm、ffmpeg。界面是 Vite + React + Ant Design，接口是 NestJS，桌面壳是 Tauri。数据仍在本机。

```bash
pnpm install
pnpm dev
```

浏览器打开 <http://127.0.0.1:5173>。NestJS 只监听 `127.0.0.1:8787`，页面通过 Vite 转发 `/api` 和 `/files`。目录里如果有 `.env`，会读入那些还没出现在环境里的变量。

桌面窗口：

```bash
pnpm tauri:dev
```

Tauri 打开的是这个片场，不是旧的静态页。它会先拉起 NestJS 和 Vite。Linux 上需要 WebKitGTK（`libwebkit2gtk-4.1-dev`）。没有这套系统库时，用 `pnpm dev` 看同一套界面。

没装 ffmpeg 时，片场里会写「未找到 ffmpeg」。尾帧、合成、缩放和插帧不会被记成成功。

检查：

```bash
pnpm typecheck
pnpm test
```

## 数据目录

默认是 `./data`，可以用 `SAYAI_DATA_DIR` 改。

- `data/sayai.sqlite`：项目、分镜、素材、任务
- `data/assets/`：角色多角度参考、固定场景、道具、风格模板
- `data/projects/`：成片、尾帧、口播音频、母版

SQLite 开了 WAL。整目录拷走时带上 `sayai.sqlite-wal` 和 `sayai.sqlite-shm`，或者先停掉进程再只拷 `sayai.sqlite`。

`data/`、`.env` 和成片都不进 git。

## 环境变量

复制 `.env.example` 为 `.env`，只填本机要用的密钥。密钥留空时，界面把那一家显示为「未配置」，任务失败，并且不会向对方发请求。

| 变量 | 作用 |
| --- | --- |
| `SEEDANCE_API_KEY` | 火山方舟 Seedance |
| `SEEDANCE_BASE_URL` | 默认 `https://ark.cn-beijing.volces.com/api/v3` |
| `SEEDANCE_MODEL` | 默认 `doubao-seedance-2-0-260128` |
| `MINIMAX_API_KEY` | MiniMax 视频 |
| `MINIMAX_BASE_URL` | 默认 `https://api.minimax.io` |
| `MINIMAX_MODEL` | 默认 `MiniMax-H3` |
| `HAPPYWAN_API_KEY` | 阿里云百炼 HappyWan，就是文档里的 DashScope API Key |
| `HAPPYWAN_BASE_URL` | 工作空间主机名，例如 `https://{WorkspaceId}.ap-southeast-1.maas.aliyuncs.com` |
| `HAPPYWAN_WORKSPACE_ID` | 不填 BASE_URL 时，用它和区域拼主机名 |
| `HAPPYWAN_REGION` | 默认 `ap-southeast-1` |
| `HAPPYWAN_MODEL` | 默认 `happywan`，也可设 `happywan-prime` |
| `SAYAI_HOST` | 默认 `127.0.0.1` |
| `SAYAI_PORT` | 默认 `8787` |
| `SAYAI_DATA_DIR` | 默认 `./data` |
| `SAYAI_PUBLIC_BASE` | 供应商能访问到的公网根地址。用来接收回调，或把本地成片地址交给延长接口 |

HappyWan 有密钥但没有 `HAPPYWAN_BASE_URL` 或 `HAPPYWAN_WORKSPACE_ID` 时，界面显示「未就绪」，同样不会假装生成成功。

## 接上的供应商

三家都是真实 HTTP，异步任务。提交接口马上返回，本机循环再查状态。任务状态存在 SQLite：排队、执行中、轮询中、等待回调、重试、超时、失败、成功。临时错误按 2 秒、4 秒、8 秒……退避重试，最多 5 次。超过 30 分钟先再查一次，仍没有结果就记为超时，不把对方的任务说成已经取消。

### Seedance（火山方舟）

- 文档：创建与查询视频生成任务，`POST/GET https://ark.cn-beijing.volces.com/api/v3/contents/generations/tasks`
- 鉴权：`Authorization: Bearer`
- 模型默认 `doubao-seedance-2-0-260128`。时长 4–15 秒（1.0 Pro 为 2–12 秒）
- 参考图用 `content[].image_url`，`role` 为 `reference_image` 或 `first_frame`，二者不能混用
- 延长：有可拉取的上一段视频地址时，以 `reference_video` 请求延长。Seedance 2.0 没有通用运镜字段；只有模型名像 `seedance-1.0-pro` 且运镜是固定时，才传 `camera_fixed`
- 完成方式：请求体有 `callback_url`。配了可公网访问的 `SAYAI_PUBLIC_BASE` 时进入「等待回调」，否则改为轮询，并写在任务上

### MiniMax

- 文档：<https://platform.minimax.io/docs/api-reference/video-generation-v2-create> 与 [查询任务](https://platform.minimax.io/docs/api-reference/video-generation-v2-query)
- `POST /v2/video_generation`，`GET /v2/query/video_generation/{task_id}`
- 鉴权：`Authorization: Bearer`
- 模型默认 `MiniMax-H3`。时长 4–15 秒。分辨率只有 `480P` / `768P` / `2K`，交付 1080p 时请求 `2K`，并记下降级
- 参考图 `role=reference_image`，首帧 `role=first_frame`，不能混用
- 没有视频延长接口。续作一律用 ffmpeg 抽上一镜尾帧，再作为 `first_frame`
- 运镜没有独立字段，写成提示词，并带上文档里的 `[pan]`、`[zoom]`、`[static]`
- 回调：`callback_url`。MiniMax 会先 POST `challenge`，本机原样返回；之后的状态推送与查询结果相同。没有公网地址时改为轮询

### HappyWan（阿里云百炼 Model Studio）

这个名字对应的就是阿里云百炼的 HappyWan 视频生成，不是别的转售接口。模型 `happywan`（标准）和 `happywan-prime`（更快，能力相同）。

- 文档：<https://www.alibabacloud.com/help/en/model-studio/happywan-video-generation-api-reference>
- `POST /api/v1/services/aigc/video-generation/video-synthesis`，请求头必须带 `X-DashScope-Async: enable`
- `GET /api/v1/tasks/{task_id}`
- 主机名是 `https://{WorkspaceId}.{region}.maas.aliyuncs.com`。区域和密钥必须一致
- 时长 2–45 秒，分辨率 `480P` / `720P` / `1080P`
- 参考图 `media[].type=reference_image`，首帧 `first_frame`，延长时 `reference_task_type=extend` 且只能带 `reference_video`
- 文档里的 HTTP 流程是创建后轮询。控制台可以另配回调，但单次请求没有 `callback_url`，所以 SayAi 对 HappyWan 只轮询。如果百炼把结果推到 `/api/callbacks/happywan`，本机也会收下

## 片子里有什么

一个项目包含自由提示词、导播稿、分镜、口播稿、时间线、场景定义、运镜路径。分镜是生成单位，每一镜可以留下多版，用来对比、选用，或只重做这一镜。

素材库有角色（多张角度图）、固定场景、道具、风格模板。提交分镜时，图片会放进该供应商的参考图字段。供应商不收参考图，或参考图和首帧互斥时，说明改写进提示词，并记在任务上。运镜、场景、画幅、时长同样如此。

续作是一个动作：Seedance 和 HappyWan 在有可拉取的上一段地址时走原生延长；否则 ffmpeg 抽尾帧，连同上下文提示词作为下一镜的首帧。MiniMax 没有延长接口，直接走尾帧。

口播可以导入本地音频。母版由 ffmpeg 把选中的分镜版本和这条音频合成在 `data/projects/.../masters/`，不上传到渲染服务。合成时若帧率不一致，用 `fps` 滤镜对齐，并写明这不是插帧。

交付规格默认 1920×1080、30 fps。放大和插帧走 ffmpeg。`realesrgan-ncnn-vulkan` 已在 PATH 里才会用它；没装时界面和任务都会写出这个名字，然后用 ffmpeg 缩放。

草稿在输入后自动写入 SQLite。浏览器里还留着一份更新的本地副本时，再次打开会恢复。

## 在 Mac 上克隆运行

桌面剪辑器在另一条分支 `cursor/evideo-desktop-a336`，本分支不包含它，也不会改它。

```bash
git clone https://origin.cursor.com/git/timmo-cc/EVideo.git
cd EVideo
git checkout sayai
brew install node ffmpeg
corepack enable
pnpm install
cp .env.example .env
pnpm dev
```

浏览器打开 <http://127.0.0.1:5173>。要桌面窗口再跑 `pnpm tauri:dev`（需要 Rust 和 Tauri 的系统库）。数据和密钥留在这台 Mac 上。换机器时拷贝整个 `data/` 目录和 `.env`。

可选：把 `realesrgan-ncnn-vulkan` 放到 PATH。不装也可以用，放大只是 ffmpeg。

## 已验证

在这台机器上（Node 22.23.5，ffmpeg 6.1.1，没有 Real-ESRGAN，三把密钥都空着）：

- `pnpm typecheck` 与 `pnpm test` 通过。覆盖调度降级、没有视频地址不算成功、HappyWan 主机名、蓝—红样片尾帧是红色、ffmpeg 缩放到 64×48 并插帧，以及创建项目、两个分镜、角色后入队失败。第二镜没有成片时续作失败。
- `pnpm dev` 后打开 http://127.0.0.1:5173 。浅灰页面、白卡片、绿色进度。两个分镜入队后，银幕大字是「未配置」，并写出 `SEEDANCE_API_KEY 未配置，没有向供应商发送请求`。没有视频文件。
- 这台机器有 Rust，没有 `webkit2gtk-4.1`，所以 Tauri 窗口没有编出来。`pnpm tauri:dev` 配的是 Vite 片场，不是旧静态页。

没有用真实密钥打过三家的生成接口，所以没有验证对方接受请求之后的下载。密钥空着时不会发那次 HTTP。
