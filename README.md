# 灵感仓库（dsh-inspiration-repo）

[![GitHub](https://img.shields.io/badge/GitHub-Uplivel%2Fdsh--inspiration--repo-181717?logo=github)](https://github.com/Uplivel/dsh-inspiration-repo) [![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

DSH 的本地工程储存站：左侧栏点「灵感仓库」，把做过的 **DSH 插件**、**Blender 工程**和其他舍不得丢的灵感项目收进来，随时找得到。

> 仓库只登记「项目文件夹在哪里 + 你的笔记」，**不移动、不复制、不修改、不删除**任何原文件。

## 预览

真实界面截图（DeepSeek Harness 桌面版，左：深色列表；右：浅色列表）：

| 深色 | 浅色 |
| --- | --- |
| ![深色主题下的灵感仓库卡片列表](docs/screenshots/overview-dark.webp) | ![浅色主题下的灵感仓库卡片列表](docs/screenshots/overview-light.webp) |

![Blender 工程详情弹层：路径、统计、.blend 文件与目录内容](docs/screenshots/detail-dark.webp)

## 功能

- **左侧栏入口**：「灵感仓库」图标 → 中央仓库页面。
- **收录项目**：点「收录项目」，填本地文件夹路径（支持 `~` 开头），点「识别」后自动判断类型并预填名称、简介。
  - **DSH 插件**：`package.json` 带 `dsh` 字段、包名以 `dsh-` 开头、含 `cordis.patch.yml` 或关键词含 `dsh-plugin`；名称优先取插件 `locale/zh.json` 的 `meta.title`，简介优先取 `meta.description` / `package.json` 的 `description`。
  - **Blender 工程**：文件夹里（最多 4 层）存在 `.blend` 文件；详情页会列出 `.blend` 文件及大小。
  - **其他工程**：以上都不是；简介取 README 的第一段正文。
- **卡片网格**：类型封面、名称、简介、标签、文件夹名、更新时间和文件数/大小；置顶项目排在最前。
- **搜索与筛选**：按名称、简介、标签、路径搜索；按「全部 / DSH 插件 / Blender 工程 / 其他工程」筛选；支持「最近更新 / 最近收录 / 按名称」排序。
- **标签、置顶、笔记**：每张卡片可一键置顶；「编辑笔记」里改名称、简介、标签（最多 8 个）、类型和置顶状态。类型选择器识别后会显示实际类型（如 Blender 工程）；只有你手动改了类型才会改变「自动识别」状态，未改类型时保存不会重扫目录，所以目录丢失后仍然可以改笔记。
- **详情页**：完整路径（可复制）、文件数、占用空间、工程更新时间、收录时间、Blender 文件列表、目录内容；「打开文件夹」用系统文件管理器打开项目所在位置。
- **移除登记**：两步确认后只移除仓库里的这条记录，磁盘上的原文件夹原样保留。
- **刷新**：重新扫描所有收录目录，更新文件数、大小和更新时间；目录丢失的项目会被标记「目录丢失」，但仍保留登记。
- **空状态 / 错误反馈**：空仓库有引导；路径错误、目录丢失、操作失败都有就地提示。

## 使用

1. 左侧栏点「灵感仓库」；
2. 点右上角「收录项目」，填入文件夹路径（例如 `~/Documents/deepseek-harness/default-workspace/mecha`），点「识别」确认类型，按需补充简介和标签，再点「收进仓库」；
3. 在仓库里搜索、筛选、置顶或打开文件夹；点卡片查看详情或编辑笔记。

也可以在对话里直接说：

- 「把 `~/Documents/…/my-plugin` 收进灵感仓库」
- 「灵感仓库里有哪些 Blender 工程？」
- 「给机甲场景加上‘半成品’标签并置顶」

## 给 Agent 的 4 个工具

| 工具 | 作用 |
| --- | --- |
| `inspiration_list_projects` | 列出仓库里的项目；可按 `kind`（plugin / blender / other）或 `query` 过滤。只读 |
| `inspiration_add_project` | 按本地目录路径收录项目，可带 `name`、`description`、`tags`、`kind`；同一目录重复收录会失败 |
| `inspiration_update_project` | 修改名称、简介、标签、类型（`auto` 表示重新自动识别）或置顶状态 |
| `inspiration_remove_project` | 从仓库移除登记；**必须先得到用户明确同意**并传 `confirm:true`，不删除磁盘文件 |

系统提示里有一段简短说明（约 9 行），告诉模型何时使用这些工具。插件卸载或关闭后，工具、系统提示、接口与左侧栏页面一并消失，仓库数据文件保留。

## 数据在哪

| 内容 | 位置 |
| --- | --- |
| 项目登记（名称、简介、标签、类型、目录路径、统计信息） | `$DSH_HOME/inspiration-repo/projects.json` |
| 未设置 `DSH_HOME` 时（GUI 启动的宿主通常如此） | `~/.dsh/inspiration-repo/projects.json` |
| 自定义位置 | `cordis.patch.yml` 里本插件行的 `config.dataDir` |

- 备份或迁移直接拷贝整个 `inspiration-repo/` 目录即可；
- 原项目文件始终留在原位，仓库不保存它们的副本；
- 页面底部会显示实际数据目录。

## 限制与说明

- 文件统计会跳过隐藏目录、`node_modules`、`__pycache__`、`venv` 和符号链接；最多遍历 4000 个条目、4 层目录，超过时卡片/详情会注明只统计了前一部分；
- 收录的文件夹被移动、改名或删除后，仓库无法自动跟着走：会标记「目录丢失」，请把新位置重新收进来并移除旧登记；
- 目录位置收录后不可直接修改（避免误指向另一个工程）；名称、简介、标签、类型、置顶可随时改；
- 仅支持本地文件夹路径，不复制文件、不联网、不上传任何数据，接口只接受本机环回访问；
- 「打开文件夹」依赖宿主运行所在系统的文件管理器（macOS Finder / Windows 资源管理器 / Linux xdg-open）。

## 安装

本目录是一个完整、无构建步骤、无第三方依赖的 DSH bundle。源码托管在 GitHub：<https://github.com/Uplivel/dsh-inspiration-repo>。

### 方式一：从 GitHub 安装

```sh
git clone https://github.com/Uplivel/dsh-inspiration-repo.git
```

然后在 DSH 的 **插件 → 添加插件** 里选择这个本地目录。也可以让 `dsh` CLI 直接添加（前提是本机 `dsh` 在 PATH 中）：

```sh
dsh plugin --profile <你的 profile> add https://github.com/Uplivel/dsh-inspiration-repo.git
```

### 方式二：本地目录 / 开发

- 在带 `plugin_manager` 的会话里以本目录为 `target` 执行 `install_bundle`（本地目录以链接方式接入，改代码后重新启用即可生效）；或
- 把本目录交给插件管理的「添加插件」入口。

安装后左侧栏出现「灵感仓库」图标；插件管理里标题为「灵感仓库」，配有原创的箱子与星光图标。界面实测环境：DeepSeek Harness 0.3.0-rc.2 桌面版（macOS）。

## 许可

[MIT](LICENSE) © 2026 Uplivel
