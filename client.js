/**
 * dsh-inspiration-repo —— Client 半（手写 JS，无构建步骤）。
 *
 * 装载契约：
 *   - 产物是 `window.__ModuleLoader__.load({ id: 'dsh-inspiration-repo', factory })`；
 *   - `factory(require)` 只拿得到 `require`，与宿主的通信走本插件自己的 HTTP 路由
 *     （`/inspiration-repo/api/*`，与宿主半 host/routes.js 对应）。
 *
 * 两个落点：
 *   ① `sidebar.panellist` → 左侧栏入口「灵感仓库」（id 与主面板 key 一一对应）；
 *   ② `main`（keyed, key = 'inspiration-repo'）→ 中央仓库页面：检索 / 筛选 / 收录 / 详情 / 编辑笔记。
 *
 * 硬约束：
 *   - 只用 `require('react')` + `React.createElement`（无 JSX）；
 *   - 所有副作用包在 `ctx.effect` 或组件 effect 里，随卸载清理；
 *   - 配色只用 DSH 主题 token（`--dsw-alias-*`），字面颜色只出现在标识性图形/封面艺术里；
 *   - 所有可见文案通过 `ctx.locale` 的插件字典（中文 / English）。
 */
window.__ModuleLoader__.load({
  id: 'dsh-inspiration-repo',
  factory: (require) => {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useRef, useMemo, useCallback } = React

    const PLUGIN = 'dsh-inspiration-repo'
    const PANEL_KEY = 'inspiration-repo'
    const NS = 'dsh-inspiration-repo'
    const STYLE_ID = 'dsh-inspiration-repo-style'

    /** 相对挂载点解析基址（支持路径前缀部署）。 */
    const API = (() => {
      try {
        return new URL('inspiration-repo/api/', document.baseURI)
      } catch {
        return null
      }
    })()

    const KINDS = ['plugin', 'blender', 'other']
    const KIND_META = {
      plugin: { icon: (props) => h(IconPlugin, props), color: '#5b7cfa' },
      blender: { icon: (props) => h(IconCube, props), color: '#e8802e' },
      other: { icon: (props) => h(IconFolder, props), color: '#1fa88a' },
    }

    // ────────────────────────────────────────────────────────────── 文案（locale）

    const ZH = {
      'panel.entryLabel': '灵感仓库',
      'panel.title': '灵感仓库',
      'panel.subtitle': '收好做过的 DSH 插件、Blender 工程和每一个舍不得丢的灵感项目。',
      'panel.refresh': '刷新',
      'panel.refreshAria': '重新扫描仓库里的工程目录',
      'panel.add': '收录项目',
      'panel.loading': '正在打开仓库…',
      'panel.errorTitle': '仓库加载失败',
      'panel.retry': '重试',
      'panel.count': '{n} 个项目',

      'tabs.aria': '按项目类型筛选',
      'tabs.all': '全部',
      'tabs.plugin': 'DSH 插件',
      'tabs.blender': 'Blender 工程',
      'tabs.other': '其他工程',

      'kind.plugin': 'DSH 插件',
      'kind.blender': 'Blender 工程',
      'kind.other': '其他工程',
      'kind.auto': '自动识别',
      'kind.autoRescan': '按目录自动识别',

      'search.placeholder': '搜索名称、简介、标签或路径…',
      'search.aria': '搜索仓库里的项目',
      'search.clear': '清空搜索',
      'sort.aria': '排序方式',
      'sort.recent': '最近更新',
      'sort.added': '最近收录',
      'sort.name': '按名称',

      'card.pin': '置顶「{name}」',
      'card.unpin': '取消置顶「{name}」',
      'card.pinned': '已置顶',
      'card.pinnedToast': '已置顶「{name}」',
      'card.unpinnedToast': '已取消置顶「{name}」',
      'card.viewDetail': '查看「{name}」的详情',
      'card.noDescription': '还没有简介，点开补充笔记。',
      'card.moreTags': '+{n}',
      'card.missing': '目录丢失',
      'card.files': '{n} 个文件',
      'card.updated': '更新于 {time}',
      'card.blenderCount': '{n} 个 .blend',

      'empty.title': '仓库里还空着',
      'empty.body': '把做过的 DSH 插件、Blender 工程，或者任何灵光一闪的项目收进来。只登记位置和笔记，不会移动或复制原文件。',
      'empty.cta': '收录第一个项目',
      'empty.filteredTitle': '没有找到匹配的项目',
      'empty.filteredBody': '换个关键词，或者清除筛选条件再看看。',
      'empty.clearFilters': '清除筛选',
      'empty.ctaHint': '仓库会自动识别它是 DSH 插件、Blender 工程还是其他项目。',

      'footer.dataDir': '数据存在本机：{path}',
      'footer.note': '仓库只登记目录位置与笔记，不移动、不复制、不修改原文件。',

      'refresh.done': '已刷新：文件数、大小和更新时间都已重新扫描',
      'refresh.failed': '刷新失败：{message}',

      'editor.addTitle': '收录新项目',
      'editor.editTitle': '编辑项目笔记',
      'editor.addSubtitle': '选一个本地工程文件夹，仓库会记住它在哪里，并自动识别类型。',
      'editor.editSubtitle': '更新名称、简介、标签或类型；不会改动磁盘上的文件。',
      'editor.path': '项目文件夹',
      'editor.pathPlaceholder': '~/Documents/… 或 /Users/…/my-project',
      'editor.pathHint': '本地文件夹的完整路径，可以用 ~ 开头代表用户主目录。',
      'editor.pathLockedHint': '目录位置收录后不可修改；换了位置可以重新收录，再移除旧登记。',
      'editor.detect': '识别',
      'editor.detecting': '识别中…',
      'editor.name': '名称',
      'editor.namePlaceholder': '留空则自动取名',
      'editor.namePlaceholderEdit': '项目名称',
      'editor.kind': '类型',
      'editor.kindHint': '自动识别按目录内容判断；也可以手动指定类型。',
      'editor.kindAutoHint': '将按目录内容自动识别类型；保存时会重新扫描这个目录。',
      'editor.kindAutoCurrentHint': '当前按目录内容自动识别；手动改类型后会固定为你选的类型。',
      'editor.description': '简介与笔记',
      'editor.descriptionPlaceholder': '一句话记住它是做什么的、做到哪一步了…',
      'editor.tags': '标签',
      'editor.tagsOptional': '可选',
      'editor.tagsPlaceholder': '用逗号分隔，例如：角色, 赛博朋克, 半成品',
      'editor.tagsHint': '最多 8 个标签，每个不超过 24 个字。',
      'editor.pinned': '在仓库里置顶这个项目',
      'editor.cancel': '取消',
      'editor.submitAdd': '收进仓库',
      'editor.submitEdit': '保存修改',
      'editor.saving': '正在收录…',
      'editor.savingEdit': '保存中…',
      'editor.scanOk': '已识别为 {kind}',
      'editor.scanDetailFiles': '{files} · {size}',
      'editor.scanPluginDetail': '识别到 DSH 插件清单',
      'editor.scanPluginDetailPatch': '发现 cordis.patch.yml',
      'editor.scanBlenderDetail': '发现 {n} 个 .blend 文件',
      'editor.scanOtherDetail': '没有发现插件清单或 .blend 文件，将按其他工程收录',
      'editor.scanHintTitle': '还没有识别结果',
      'editor.scanHintBody': '填好路径后点「识别」，或直接点「收进仓库」由仓库自动判断。',
      'editor.pathRequired': '请先填写项目文件夹路径。',
      'editor.nameRequired': '请填写项目名称。',
      'editor.added': '已收录「{name}」',
      'editor.updated': '已保存「{name}」的修改',

      'detail.close': '关闭详情',
      'detail.notes': '简介与笔记',
      'detail.noDescription': '还没有简介。点「编辑笔记」记下它是做什么的、做到哪一步了。',
      'detail.tags': '标签',
      'detail.info': '详细信息',
      'detail.path': '所在位置',
      'detail.copyPath': '复制路径',
      'detail.copied': '已复制路径',
      'detail.copyFailed': '复制失败，请手动选中路径复制',
      'detail.files': '文件数',
      'detail.size': '占用空间',
      'detail.folderUpdated': '工程更新于',
      'detail.addedAt': '收录于',
      'detail.scannedAt': '上次扫描：{time}',
      'detail.blendFiles': 'Blender 文件',
      'detail.blendFilesCount': '{n} 个',
      'detail.blendMore': '还有 {n} 个较早的文件未在面板中列出',
      'detail.topLevel': '目录内容',
      'detail.topLevelMore': '仅显示前 {n} 项',
      'detail.truncated': '目录较大，统计只覆盖了前一部分内容',
      'detail.missingTitle': '找不到这个目录',
      'detail.missingBody': '原目录可能已移动、改名或被删除。登记信息仍然保留；你可以重新把新位置收进仓库，再移除这一条。',
      'detail.pinnedBadge': '已置顶',
      'detail.edit': '编辑笔记',
      'detail.open': '打开文件夹',
      'detail.opening': '正在打开…',
      'detail.remove': '从仓库移除',
      'detail.removeConfirm': '确认移除',
      'detail.removeCancel': '先留着',
      'detail.removeHint': '只移除这条登记，不会删除磁盘上的任何文件。',
      'detail.removeBusyHint': '确定要从仓库移除「{name}」吗？磁盘上的原文件夹会原样保留。',
      'detail.removing': '正在移除…',
      'detail.removed': '已从仓库移除「{name}」，磁盘文件未受影响',
      'detail.openFailed': '打开失败：{message}',
      'detail.removeFailed': '移除失败：{message}',

      'unit.files': '{n} 个文件',
      'unit.size.B': '{n} B',
      'unit.size.KB': '{n} KB',
      'unit.size.MB': '{n} MB',
      'unit.size.GB': '{n} GB',
      'unit.justNow': '刚刚',
      'unit.minutesAgo': '{n} 分钟前',
      'unit.hoursAgo': '{n} 小时前',
      'unit.daysAgo': '{n} 天前',
      'unit.monthsAgo': '{n} 个月前',
      'unit.yearsAgo': '{n} 年前',
      'unit.unknown': '—',

      'error.generic': '操作失败',
    }

    const EN = {
      'panel.entryLabel': 'Inspiration repository',
      'panel.title': 'Inspiration repository',
      'panel.subtitle': 'A tidy home for the DSH plugins, Blender projects and ideas you never want to lose.',
      'panel.refresh': 'Refresh',
      'panel.refreshAria': 'Rescan the project folders in the repository',
      'panel.add': 'Add project',
      'panel.loading': 'Opening the repository…',
      'panel.errorTitle': 'Could not load the repository',
      'panel.retry': 'Retry',
      'panel.count': '{n} projects',

      'tabs.aria': 'Filter by project type',
      'tabs.all': 'All',
      'tabs.plugin': 'DSH plugins',
      'tabs.blender': 'Blender projects',
      'tabs.other': 'Other projects',

      'kind.plugin': 'DSH plugin',
      'kind.blender': 'Blender project',
      'kind.other': 'Other project',
      'kind.auto': 'Detect automatically',
      'kind.autoRescan': 'Detect from folder',

      'search.placeholder': 'Search names, notes, tags or paths…',
      'search.aria': 'Search projects in the repository',
      'search.clear': 'Clear search',
      'sort.aria': 'Sort by',
      'sort.recent': 'Recently updated',
      'sort.added': 'Recently added',
      'sort.name': 'Name',

      'card.pin': 'Pin “{name}”',
      'card.unpin': 'Unpin “{name}”',
      'card.pinned': 'Pinned',
      'card.pinnedToast': 'Pinned “{name}”',
      'card.unpinnedToast': 'Unpinned “{name}”',
      'card.viewDetail': 'View details of “{name}”',
      'card.noDescription': 'No notes yet. Open it to add a few.',
      'card.moreTags': '+{n}',
      'card.missing': 'Folder missing',
      'card.files': '{n} files',
      'card.updated': 'Updated {time}',
      'card.blenderCount': '{n} .blend files',

      'empty.title': 'Nothing in the repository yet',
      'empty.body': 'Save the DSH plugins, Blender projects or any bright idea you have built. The repository only records where it lives and your notes; it never moves or copies your files.',
      'empty.cta': 'Add your first project',
      'empty.filteredTitle': 'No matching projects',
      'empty.filteredBody': 'Try another keyword, or clear the filters to see everything again.',
      'empty.clearFilters': 'Clear filters',
      'empty.ctaHint': 'It detects whether the folder is a DSH plugin, a Blender project or something else.',

      'footer.dataDir': 'Data lives on this machine: {path}',
      'footer.note': 'Only folder locations and notes are stored. Your files are never moved, copied or modified.',

      'refresh.done': 'Refreshed: file counts, sizes and update times were rescanned',
      'refresh.failed': 'Refresh failed: {message}',

      'editor.addTitle': 'Add a project',
      'editor.editTitle': 'Edit project notes',
      'editor.addSubtitle': 'Choose a local project folder. The repository remembers where it is and detects its type.',
      'editor.editSubtitle': 'Update the name, notes, tags or type. Nothing on disk is changed.',
      'editor.path': 'Project folder',
      'editor.pathPlaceholder': '~/Documents/… or /Users/…/my-project',
      'editor.pathHint': 'Full path of a local folder; ~ stands for your home folder.',
      'editor.pathLockedHint': 'The folder location cannot be changed. To move a project, add its new location and remove the old entry.',
      'editor.detect': 'Detect',
      'editor.detecting': 'Detecting…',
      'editor.name': 'Name',
      'editor.namePlaceholder': 'Leave empty to name it automatically',
      'editor.namePlaceholderEdit': 'Project name',
      'editor.kind': 'Type',
      'editor.kindHint': 'Automatic detection inspects the folder; you can also set the type yourself.',
      'editor.kindAutoHint': 'The type will be detected from the folder contents when you save.',
      'editor.kindAutoCurrentHint': 'The type is currently detected from the folder; choosing one yourself locks it in.',
      'editor.description': 'Description and notes',
      'editor.descriptionPlaceholder': 'One line about what it is and how far you got…',
      'editor.tags': 'Tags',
      'editor.tagsOptional': 'Optional',
      'editor.tagsPlaceholder': 'Separate with commas, e.g. character, cyberpunk, work in progress',
      'editor.tagsHint': 'Up to 8 tags, each at most 24 characters.',
      'editor.pinned': 'Pin this project in the repository',
      'editor.cancel': 'Cancel',
      'editor.submitAdd': 'Add to repository',
      'editor.submitEdit': 'Save changes',
      'editor.saving': 'Adding…',
      'editor.savingEdit': 'Saving…',
      'editor.scanOk': 'Detected as {kind}',
      'editor.scanDetailFiles': '{files} · {size}',
      'editor.scanPluginDetail': 'Found a DSH plugin manifest',
      'editor.scanPluginDetailPatch': 'Found cordis.patch.yml',
      'editor.scanBlenderDetail': 'Found {n} .blend files',
      'editor.scanOtherDetail': 'No plugin manifest or .blend files found; it will be saved as another project',
      'editor.scanHintTitle': 'Not detected yet',
      'editor.scanHintBody': 'Fill in the path and press “Detect”, or just press “Add to repository” and let the repository decide.',
      'editor.pathRequired': 'Enter the project folder path first.',
      'editor.nameRequired': 'Enter a project name.',
      'editor.added': 'Added “{name}”',
      'editor.updated': 'Saved changes to “{name}”',

      'detail.close': 'Close details',
      'detail.notes': 'Description and notes',
      'detail.noDescription': 'No notes yet. Use “Edit notes” to record what it is and how far you got.',
      'detail.tags': 'Tags',
      'detail.info': 'Details',
      'detail.path': 'Location',
      'detail.copyPath': 'Copy path',
      'detail.copied': 'Path copied',
      'detail.copyFailed': 'Copy failed. Select the path and copy it manually.',
      'detail.files': 'Files',
      'detail.size': 'Size',
      'detail.folderUpdated': 'Project updated',
      'detail.addedAt': 'Added',
      'detail.scannedAt': 'Last scanned: {time}',
      'detail.blendFiles': 'Blender files',
      'detail.blendFilesCount': '{n}',
      'detail.blendMore': '{n} older files are not listed here',
      'detail.topLevel': 'Folder contents',
      'detail.topLevelMore': 'Showing the first {n} items',
      'detail.truncated': 'This folder is large; statistics cover only its first part',
      'detail.missingTitle': 'This folder cannot be found',
      'detail.missingBody': 'It may have been moved, renamed or deleted. The entry is still here: add the new location, then remove this one.',
      'detail.pinnedBadge': 'Pinned',
      'detail.edit': 'Edit notes',
      'detail.open': 'Open folder',
      'detail.opening': 'Opening…',
      'detail.remove': 'Remove from repository',
      'detail.removeConfirm': 'Remove',
      'detail.removeCancel': 'Keep it',
      'detail.removeHint': 'Only the entry is removed. No files on disk are deleted.',
      'detail.removeBusyHint': 'Remove “{name}” from the repository? The original folder stays exactly where it is.',
      'detail.removing': 'Removing…',
      'detail.removed': 'Removed “{name}” from the repository; your files are untouched',
      'detail.openFailed': 'Could not open: {message}',
      'detail.removeFailed': 'Could not remove: {message}',

      'unit.files': '{n} files',
      'unit.size.B': '{n} B',
      'unit.size.KB': '{n} KB',
      'unit.size.MB': '{n} MB',
      'unit.size.GB': '{n} GB',
      'unit.justNow': 'just now',
      'unit.minutesAgo': '{n} min ago',
      'unit.hoursAgo': '{n} h ago',
      'unit.daysAgo': '{n} d ago',
      'unit.monthsAgo': '{n} mo ago',
      'unit.yearsAgo': '{n} y ago',
      'unit.unknown': '—',

      'error.generic': 'Something went wrong',
    }

    const LOCALE_TAGS = ['zh', 'zh-CN', 'zh-Hans', 'zh-Hans-CN', 'zh-Hant', 'en', 'en-US']

    // ────────────────────────────────────────────────────────────── HTTP

    async function request(path, options) {
      if (API === null) throw new Error('API base unavailable')
      let response
      try {
        response = await fetch(new URL(path, API), {
          credentials: 'same-origin',
          cache: 'no-store',
          ...options,
        })
      } catch (error) {
        throw new Error(`无法连接宿主接口：${error && error.message ? error.message : String(error)}`)
      }
      let data = null
      try {
        data = await response.json()
      } catch {
        /* 非 JSON 响应由下面的状态码分支处理 */
      }
      if (!response.ok || data === null || data.ok !== true) {
        const detail = data && data.error ? data.error : null
        const error = new Error(detail && detail.message ? detail.message : `请求失败（HTTP ${response.status}）`)
        if (detail && detail.code) error.code = detail.code
        if (detail && detail.hint) error.hint = detail.hint
        throw error
      }
      return data
    }

    function post(path, body) {
      return request(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body === undefined ? {} : body),
      })
    }

    // ────────────────────────────────────────────────────────────── 图标（原创线性图标）

    function Svg(props) {
      const { size = 18, filled = false, children, ...rest } = props || {}
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: filled ? 'currentColor' : 'none',
          stroke: 'currentColor',
          strokeWidth: filled ? 0 : 1.7,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': 'true',
          focusable: 'false',
          ...rest,
        },
        children,
      )
    }

    function IconRepo(props) {
      return h(
        Svg,
        props,
        h('path', { d: 'M4 10.2 5.7 4.5h12.6L20 10.2' }),
        h('path', { d: 'M3.6 10.2h16.8v8.3a1.5 1.5 0 0 1-1.5 1.5H5.1a1.5 1.5 0 0 1-1.5-1.5z' }),
        h('path', {
          d: 'M12 12.5c.35 1.6 1.3 2.55 2.9 2.9-1.6.35-2.55 1.3-2.9 2.9-.35-1.6-1.3-2.55-2.9-2.9 1.6-.35 2.55-1.3 2.9-2.9z',
          fill: 'currentColor',
          stroke: 'none',
        }),
      )
    }

    function IconPlugin(props) {
      return h(Svg, props, h('path', { d: 'M5 4h4.5a2 2 0 0 1 4 0H19v5.5a2 2 0 0 1 0 4V19h-4.5a2 2 0 0 0-4 0H5v-4.5a2 2 0 0 0 0-4z' }))
    }

    function IconCube(props) {
      return h(
        Svg,
        props,
        h('path', { d: 'M12 3.2 20 7.6v8.8L12 20.8 4 16.4V7.6z' }),
        h('path', { d: 'M4 7.6 12 12l8-4.4' }),
        h('path', { d: 'M12 12v8.8' }),
      )
    }

    function IconFolder(props) {
      return h(Svg, props, h('path', { d: 'M3.5 7.2a2 2 0 0 1 2-2h3.2l2 2.2h7.8a2 2 0 0 1 2 2v7.4a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z' }))
    }

    function IconStar(props) {
      return h(Svg, props, h('path', { d: 'M12 3.4l2.62 5.3 5.86.86-4.24 4.13 1 5.84L12 16.77 6.76 19.53l1-5.84L3.52 9.56l5.86-.86z' }))
    }

    function IconSearch(props) {
      return h(Svg, props, h('circle', { cx: 11, cy: 11, r: 6.5 }), h('path', { d: 'm16 16 4.5 4.5' }))
    }

    function IconPlus(props) {
      return h(Svg, props, h('path', { d: 'M12 5v14M5 12h14' }))
    }

    function IconRefresh(props) {
      return h(
        Svg,
        props,
        h('path', { d: 'M20 11a8 8 0 0 0-14.3-4.3L4 8.5' }),
        h('path', { d: 'M4 4v4.5h4.5' }),
        h('path', { d: 'M4 13a8 8 0 0 0 14.3 4.3L20 15.5' }),
        h('path', { d: 'M20 20v-4.5h-4.5' }),
      )
    }

    function IconX(props) {
      return h(Svg, props, h('path', { d: 'M6 6l12 12M18 6 6 18' }))
    }

    function IconPencil(props) {
      return h(Svg, props, h('path', { d: 'M4.2 19.8l4.1-.9L19.1 8.1a2.05 2.05 0 0 0-2.9-2.9L5.4 16z' }), h('path', { d: 'm14.8 6.6 2.9 2.9' }))
    }

    function IconTrash(props) {
      return h(
        Svg,
        props,
        h('path', { d: 'M4 7h16' }),
        h('path', { d: 'M9 7V4.8h6V7' }),
        h('path', { d: 'M6.5 7l.9 12.2h9.2L17.5 7' }),
        h('path', { d: 'M10 11v5M14 11v5' }),
      )
    }

    function IconCheck(props) {
      return h(Svg, props, h('path', { d: 'M5 12.5l4.5 4.5L19 7.5' }))
    }

    function IconAlert(props) {
      return h(Svg, props, h('path', { d: 'M12 4.2 20.8 19.4H3.2z' }), h('path', { d: 'M12 10v4.2' }), h('path', { d: 'M12 17.1v.1' }))
    }

    function IconCopy(props) {
      return h(
        Svg,
        props,
        h('rect', { x: 9, y: 9, width: 11, height: 11, rx: 2 }),
        h('path', { d: 'M5 15h-.5A1.5 1.5 0 0 1 3 13.5v-9A1.5 1.5 0 0 1 4.5 3h9A1.5 1.5 0 0 1 15 4.5V5' }),
      )
    }


    function IconChevronDown(props) {
      return h(Svg, props, h('path', { d: 'M6.5 9.5 12 15l5.5-5.5' }))
    }

    function IconSpark(props) {
      const { size = 18, ...rest } = props || {}
      return h(
        Svg,
        { size, filled: true, ...rest },
        h('path', { d: 'M12 2.8c.55 4.9 3.3 7.65 8.2 8.2-4.9.55-7.65 3.3-8.2 8.2-.55-4.9-3.3-7.65-8.2-8.2 4.9-.55 7.65-3.3 8.2-8.2z' }),
      )
    }

    function IconClock(props) {
      return h(Svg, props, h('circle', { cx: 12, cy: 12, r: 8.5 }), h('path', { d: 'M12 7.5V12l3 1.8' }))
    }

    function IconFile(props) {
      return h(Svg, props, h('path', { d: 'M6 3.5h7.5l4.5 4.5v12.5H6z' }), h('path', { d: 'M13.5 3.5V8H18' }))
    }

    // ────────────────────────────────────────────────────────────── 侧栏入口图标

    function PanelIcon(props) {
      const size = props && Number(props.size) > 0 ? Number(props.size) : 18
      const active = props && props.active === true
      return h(
        'span',
        {
          className: 'ir-panel-icon',
          'data-active': active ? 'true' : 'false',
          'aria-hidden': 'true',
          style: { width: size + 'px', height: size + 'px' },
        },
        h(IconRepo, { size }),
      )
    }

    // ────────────────────────────────────────────────────────────── 面板组件

    function createPanel(ctx) {
      const translate = (() => {
        try {
          const bound = ctx.locale.bind(NS)
          return typeof bound === 'function' ? bound : (key) => key
        } catch {
          return (key) => key
        }
      })()

      function t(key, vars) {
        let raw
        try {
          raw = translate(key)
        } catch {
          raw = key
        }
        if (raw === undefined || raw === null) raw = key
        if (!vars) return String(raw)
        return String(raw).replace(/\{(\w+)\}/g, (match, name) => (vars[name] === undefined ? match : String(vars[name])))
      }

      function useLocaleTick() {
        const [revision, setRevision] = React.useState(0)
        React.useEffect(() => {
          if (typeof ctx.locale.subscribe !== 'function') return undefined
          let alive = true
          let unsubscribe = null
          try {
            unsubscribe = ctx.locale.subscribe(() => {
              if (alive) setRevision((value) => value + 1)
            })
          } catch {
            return undefined
          }
          return () => {
            alive = false
            if (typeof unsubscribe === 'function') unsubscribe()
          }
        }, [])
        return revision
      }

      function errorText(error) {
        if (!error) return t('error.generic')
        if (typeof error === 'string') return error
        return error.message || t('error.generic')
      }

      function kindLabel(kind) {
        return t(KINDS.includes(kind) ? 'kind.' + kind : 'kind.other')
      }

      function accentOf(kind) {
        return (KIND_META[kind] || KIND_META.other).color
      }

      function glyphOf(kind) {
        return (KIND_META[kind] || KIND_META.other).icon
      }

      function formatSize(bytes) {
        const value = Number(bytes) || 0
        if (value < 1024) return t('unit.size.B', { n: value })
        if (value < 1024 * 1024) return t('unit.size.KB', { n: (value / 1024).toFixed(1) })
        if (value < 1024 * 1024 * 1024) return t('unit.size.MB', { n: (value / 1024 / 1024).toFixed(1) })
        return t('unit.size.GB', { n: (value / 1024 / 1024 / 1024).toFixed(2) })
      }

      function formatRelative(ms) {
        const value = Number(ms)
        if (!Number.isFinite(value) || value <= 0) return t('unit.unknown')
        const diff = Date.now() - value
        if (diff < 45000) return t('unit.justNow')
        if (diff < 3600000) return t('unit.minutesAgo', { n: Math.max(1, Math.round(diff / 60000)) })
        if (diff < 86400000) return t('unit.hoursAgo', { n: Math.round(diff / 3600000) })
        if (diff < 30 * 86400000) return t('unit.daysAgo', { n: Math.round(diff / 86400000) })
        if (diff < 365 * 86400000) return t('unit.monthsAgo', { n: Math.round(diff / (30 * 86400000)) })
        return t('unit.yearsAgo', { n: Math.round(diff / (365 * 86400000)) })
      }

      function formatDateTime(ms) {
        const value = Number(ms)
        if (!Number.isFinite(value) || value <= 0) return t('unit.unknown')
        const date = new Date(value)
        const pad = (n) => String(n).padStart(2, '0')
        return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
      }

      function folderName(path) {
        const parts = String(path || '').split(/[\\/]/).filter(Boolean)
        return parts.length > 0 ? parts[parts.length - 1] : String(path || '')
      }

      // ── 通用弹层：Esc 关闭、点遮罩关闭、Tab 焦点循环、关闭后归还焦点 ──────

      function Overlay(props) {
        const { onClose, labelledBy, size, children } = props
        const modalRef = useRef(null)
        const closeRef = useRef(onClose)
        closeRef.current = onClose

        useEffect(() => {
          const previous = typeof document !== 'undefined' ? document.activeElement : null
          const onKeyDown = (event) => {
            if (event.key === 'Escape' && typeof closeRef.current === 'function') {
              event.stopPropagation()
              event.preventDefault()
              closeRef.current()
              return
            }
            if (event.key === 'Tab' && modalRef.current) {
              const focusables = Array.prototype.slice
                .call(
                  modalRef.current.querySelectorAll(
                    'button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
                  ),
                )
                .filter((el) => el.offsetParent !== null || el === document.activeElement)
              if (focusables.length === 0) return
              const first = focusables[0]
              const last = focusables[focusables.length - 1]
              const active = document.activeElement
              const inside = modalRef.current.contains(active)
              if (!inside) {
                event.preventDefault()
                ;(event.shiftKey ? last : first).focus()
              } else if (event.shiftKey && active === first) {
                event.preventDefault()
                last.focus()
              } else if (!event.shiftKey && active === last) {
                event.preventDefault()
                first.focus()
              }
            }
          }
          window.addEventListener('keydown', onKeyDown)
          return () => {
            window.removeEventListener('keydown', onKeyDown)
            if (previous && typeof previous.focus === 'function') {
              try {
                previous.focus()
              } catch {
                /* 原焦点元素可能已卸载 */
              }
            }
          }
        }, [])

        return h(
          'div',
          {
            className: 'ir-overlay',
            role: 'presentation',
            onMouseDown: (event) => {
              if (event.target === event.currentTarget && typeof closeRef.current === 'function') closeRef.current()
            },
          },
          h(
            'div',
            {
              ref: modalRef,
              className: 'ir-modal',
              'data-size': size === 'wide' ? 'wide' : 'normal',
              role: 'dialog',
              'aria-modal': 'true',
              'aria-labelledby': labelledBy,
            },
            children,
          ),
        )
      }

      function Spinner(props) {
        return h('span', { className: 'ir-spinner', 'data-small': props && props.small ? 'true' : 'false', 'aria-hidden': 'true' })
      }

      // ── 封面（卡片与详情共用同一套类型艺术） ────────────────────────────


      function cardStats(project) {
        const stats = project.stats || {}
        if (project.kind === 'blender' && stats.blendCount > 0) {
          return t('card.blenderCount', { n: stats.blendCount }) + ' · ' + formatSize(stats.totalBytes)
        }
        return t('card.files', { n: stats.fileCount || 0 }) + ' · ' + formatSize(stats.totalBytes)
      }

      // ── 项目卡片 ────────────────────────────────────────────────────────

      function RepoCard(props) {
        const { project, onOpen, onTogglePin, pinBusy } = props
        const kind = KINDS.includes(project.kind) ? project.kind : 'other'
        const Icon = glyphOf(kind)
        const tags = Array.isArray(project.tags) ? project.tags : []
        const shownTags = tags.slice(0, 3)
        const hiddenTags = tags.length - shownTags.length
        const hasDesc = typeof project.description === 'string' && project.description.trim() !== ''

        return h(
          'article',
          {
            className: 'ir-card',
            'data-kind': kind,
            'data-missing': project.missing ? 'true' : 'false',
            style: { '--ir-accent': accentOf(kind) },
            onClick: () => onOpen(project),
          },
          h(
            'div',
            { className: 'ir-cover' },
            h('span', { className: 'ir-cover-glyph' }, h(Icon, { size: 26 })),
            h(
              'span',
              { className: 'ir-cover-copy' },
              h('span', { className: 'ir-cover-kind' }, kindLabel(kind)),
              h('span', { className: 'ir-cover-sub' }, cardStats(project)),
            ),
            h('span', { className: 'ir-cover-ghost' }, h(Icon, { size: 98 })),
            project.missing ? h('span', { className: 'ir-cover-missing' }, h(IconAlert, { size: 13 }), t('card.missing')) : null,
          ),
          h(
            'div',
            { className: 'ir-card-body' },
            h(
              'div',
              { className: 'ir-card-head' },
              h(
                'h3',
                { className: 'ir-card-name', title: project.name },
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'ir-card-open',
                    title: t('card.viewDetail', { name: project.name }),
                    onClick: (event) => {
                      event.stopPropagation()
                      onOpen(project)
                    },
                  },
                  project.name,
                ),
              ),
              h(
                'button',
                {
                  type: 'button',
                  className: 'ir-pin',
                  'aria-label': project.pinned ? t('card.unpin', { name: project.name }) : t('card.pin', { name: project.name }),
                  'aria-pressed': project.pinned ? 'true' : 'false',
                  title: project.pinned ? t('card.unpin', { name: project.name }) : t('card.pin', { name: project.name }),
                  disabled: pinBusy === true,
                  onClick: (event) => {
                    event.stopPropagation()
                    onTogglePin(project)
                  },
                },
                h(IconStar, { size: 16, filled: project.pinned === true }),
              ),
            ),
            h(
              'p',
              { className: 'ir-card-desc', 'data-empty': hasDesc ? 'false' : 'true', title: hasDesc ? project.description : undefined },
              hasDesc ? project.description : t('card.noDescription'),
            ),
            h(
              'div',
              { className: 'ir-tags' },
              shownTags.map((tag) => h('span', { className: 'ir-tag', key: tag, title: tag }, tag)),
              hiddenTags > 0 ? h('span', { className: 'ir-tag-more' }, t('card.moreTags', { n: hiddenTags })) : null,
            ),
            h(
              'div',
              { className: 'ir-card-foot' },
              h('span', { className: 'ir-card-folder', title: project.path }, h(IconFolder, { size: 13 }), folderName(project.path)),
              h(
                'span',
                { className: 'ir-card-time', title: formatDateTime(project.stats && project.stats.lastModified) },
                h(IconClock, { size: 12 }),
                t('card.updated', { time: formatRelative(project.stats && project.stats.lastModified) }),
              ),
            ),
          ),
        )
      }

      // ── 空状态 ──────────────────────────────────────────────────────────

      function EmptyState(props) {
        const { filtered, onAdd, onClear } = props
        return h(
          'div',
          { className: 'ir-empty' },
          h(
            'div',
            { className: 'ir-empty-art', 'aria-hidden': 'true' },
            filtered ? h(IconSearch, { size: 40 }) : h(IconRepo, { size: 46 }),
            h('span', { className: 'ir-empty-spark ir-empty-spark-a' }, h(IconSpark, { size: 16 })),
            h('span', { className: 'ir-empty-spark ir-empty-spark-b' }, h(IconSpark, { size: 10 })),
          ),
          h('h2', { className: 'ir-empty-title' }, filtered ? t('empty.filteredTitle') : t('empty.title')),
          h('p', { className: 'ir-empty-body' }, filtered ? t('empty.filteredBody') : t('empty.body')),
          filtered
            ? h('button', { type: 'button', className: 'ir-btn ir-btn-primary', onClick: onClear }, t('empty.clearFilters'))
            : h(
                React.Fragment,
                null,
                h('button', { type: 'button', className: 'ir-btn ir-btn-primary', onClick: onAdd }, h(IconPlus, { size: 15 }), t('empty.cta')),
                h('p', { className: 'ir-empty-hint' }, t('empty.ctaHint')),
              ),
        )
      }

      // ── 收录 / 编辑弹层 ──────────────────────────────────────────────────

      function EditorModal(props) {
        const { mode, project, onClose, onSaved } = props
        const isEdit = mode === 'edit' && project !== null && project !== undefined
        const [path, setPath] = useState(isEdit ? project.path : '')
        const [name, setName] = useState(isEdit ? project.name : '')
        const [description, setDescription] = useState(isEdit ? project.description : '')
        const [tagsText, setTagsText] = useState(isEdit ? (project.tags || []).join(', ') : '')
        const [kind, setKind] = useState(isEdit ? (KINDS.includes(project.kind) ? project.kind : 'other') : 'auto')
        const [pinned, setPinned] = useState(isEdit ? project.pinned === true : false)
        const [scan, setScan] = useState(null)
        const [scanning, setScanning] = useState(false)
        const [scanError, setScanError] = useState(null)
        const [saving, setSaving] = useState(false)
        const [error, setError] = useState(null)
        const nameTouched = useRef(isEdit)
        const descTouched = useRef(isEdit)
        const kindTouched = useRef(false)
        const scanSeq = useRef(0)
        const scanValue = useRef('')
        const alive = useRef(true)

        useEffect(() => {
          alive.current = true
          return () => {
            alive.current = false
          }
        }, [])

        const scanPath = useCallback(async (raw) => {
          const value = String(raw === undefined ? '' : raw).trim()
          const seq = ++scanSeq.current
          scanValue.current = value
          if (value === '') {
            setScan(null)
            setScanError(null)
            setScanning(false)
            return null
          }
          setScanning(true)
          setScanError(null)
          try {
            const data = await post('scan', { path: value })
            if (!alive.current || seq !== scanSeq.current) return null
            const result = data.scan
            setScan(result)
            if (!nameTouched.current) setName(result.suggestedName || '')
            if (!descTouched.current) setDescription(result.suggestedDescription || '')
            if (!kindTouched.current) setKind(KINDS.includes(result.kind) ? result.kind : 'other')
            return result
          } catch (err) {
            if (!alive.current || seq !== scanSeq.current) return null
            setScan(null)
            setScanError(errorText(err))
            return null
          } finally {
            if (alive.current && seq === scanSeq.current) setScanning(false)
          }
        }, [])

        const onPathChange = (event) => {
          const value = event.target.value
          setPath(value)
          setScan(null)
          setScanError(null)
          setError(null)
          if (!kindTouched.current) setKind('auto')
          scanSeq.current += 1
          setScanning(false)
          scanValue.current = ''
        }

        const submit = async (event) => {
          if (event && typeof event.preventDefault === 'function') event.preventDefault()
          if (saving) return
          setError(null)
          if (isEdit) {
            if (name.trim() === '') {
              setError(t('editor.nameRequired'))
              return
            }
            setSaving(true)
            try {
              const patch = {
                id: project.id,
                name: name.trim(),
                description,
                tags: tagsText,
                pinned,
              }
              // 只有用户主动改过类型才发送 kind：未改时不会重扫目录，目录丢失也能保存笔记。
              if (kindTouched.current) patch.kind = kind
              const data = await post('update', patch)
              if (alive.current) onSaved(data.project, 'edit')
            } catch (err) {
              if (alive.current) {
                setError(errorText(err))
                setSaving(false)
              }
            }
            return
          }
          if (path.trim() === '') {
            setError(t('editor.pathRequired'))
            return
          }
          setSaving(true)
          try {
            const data = await post('add', {
              path: path.trim(),
              name: name.trim() === '' ? undefined : name.trim(),
              description: description.trim(),
              tags: tagsText,
              // 未手动选择类型时不发送：由宿主按目录自动识别（kindAuto）。
              kind: kindTouched.current ? kind : undefined,
              pinned,
            })
            if (alive.current) onSaved(data.project, 'add')
          } catch (err) {
            if (alive.current) {
              setError(errorText(err))
              setSaving(false)
            }
          }
        }

        const close = () => {
          if (!saving) onClose()
        }

        const scanTone = scanning ? 'idle' : scan !== null ? 'ok' : scanError !== null ? 'error' : 'idle'
        let scanDetail = ''
        if (scan !== null && scan !== undefined) {
          const parts = []
          if (scan.kind === 'plugin') {
            parts.push(scan.reasons && scan.reasons.hasPatch && !(scan.reasons && scan.reasons.packageName) ? t('editor.scanPluginDetailPatch') : t('editor.scanPluginDetail'))
          } else if (scan.kind === 'blender') {
            parts.push(t('editor.scanBlenderDetail', { n: scan.stats ? scan.stats.blendFiles.length : 0 }))
          } else {
            parts.push(t('editor.scanOtherDetail'))
          }
          parts.push(t('editor.scanDetailFiles', { files: t('card.files', { n: scan.stats ? scan.stats.fileCount : 0 }), size: formatSize(scan.stats ? scan.stats.totalBytes : 0) }))
          scanDetail = parts.join(' · ')
        }

        return h(
          Overlay,
          { onClose: saving ? undefined : close, labelledBy: 'ir-editor-title' },
          h(
            'form',
            { className: 'ir-form', onSubmit: submit, noValidate: true },
            h(
              'div',
              { className: 'ir-modal-head' },
              h(
                'div',
                { className: 'ir-modal-heading' },
                h('h2', { className: 'ir-modal-title', id: 'ir-editor-title' }, isEdit ? t('editor.editTitle') : t('editor.addTitle')),
                h('p', { className: 'ir-modal-sub' }, isEdit ? t('editor.editSubtitle') : t('editor.addSubtitle')),
              ),
              h('button', { type: 'button', className: 'ir-icon-btn', onClick: close, 'aria-label': t('editor.cancel'), disabled: saving }, h(IconX, { size: 18 })),
            ),
            h(
              'div',
              { className: 'ir-modal-body' },
              error !== null
                ? h(
                    'div',
                    { className: 'ir-alert', role: 'alert' },
                    h('span', { className: 'ir-alert-icon' }, h(IconAlert, { size: 16 })),
                    h('div', null, h('p', { className: 'ir-alert-body', style: { margin: 0 } }, error)),
                  )
                : null,
              h(
                'div',
                { className: 'ir-field' },
                h('label', { className: 'ir-label', htmlFor: 'ir-f-path' }, t('editor.path')),
                h(
                  'div',
                  { className: 'ir-path-row' },
                  h('input', {
                    id: 'ir-f-path',
                    className: 'ir-input ir-input-mono',
                    type: 'text',
                    value: path,
                    onChange: onPathChange,
                    onBlur: (event) => {
                      if (!isEdit && !saving) scanPath(event.target.value)
                    },
                    placeholder: t('editor.pathPlaceholder'),
                    autoFocus: !isEdit,
                    autoComplete: 'off',
                    autoCapitalize: 'off',
                    autoCorrect: 'off',
                    spellCheck: false,
                    disabled: isEdit || saving,
                    readOnly: isEdit,
                  }),
                  !isEdit
                    ? h(
                        'button',
                        {
                          type: 'button',
                          className: 'ir-btn',
                          onClick: () => scanPath(path),
                          disabled: scanning || saving || path.trim() === '',
                        },
                        scanning ? h(Spinner, { small: true }) : h(IconSearch, { size: 14 }),
                        scanning ? t('editor.detecting') : t('editor.detect'),
                      )
                    : null,
                ),
                h('p', { className: 'ir-hint' }, isEdit ? t('editor.pathLockedHint') : t('editor.pathHint')),
                !isEdit
                  ? h(
                      'div',
                      { className: 'ir-scan', 'data-tone': scanTone, 'aria-live': 'polite' },
                      h(
                        'span',
                        { className: 'ir-scan-icon' },
                        scanning ? h(Spinner, { small: true }) : scanTone === 'ok' ? h(IconCheck, { size: 15 }) : scanTone === 'error' ? h(IconAlert, { size: 15 }) : h(IconSpark, { size: 14 }),
                      ),
                      h(
                        'span',
                        { className: 'ir-scan-text' },
                        scanning
                          ? h('span', null, t('editor.detecting'))
                          : scanTone === 'ok'
                            ? h(
                                React.Fragment,
                                null,
                                h('span', null, t('editor.scanOk', { kind: kindLabel(scan.kind) }) + (scan.suggestedName ? ' · ' + scan.suggestedName : '')),
                                h('span', { className: 'ir-scan-detail' }, scanDetail),
                              )
                            : scanTone === 'error'
                              ? h('span', null, scanError)
                              : h(
                                  React.Fragment,
                                  null,
                                  h('span', null, t('editor.scanHintTitle')),
                                  h('span', { className: 'ir-scan-detail' }, t('editor.scanHintBody')),
                                ),
                      ),
                    )
                  : null,
              ),
              h(
                'div',
                { className: 'ir-form-grid' },
                h(
                  'div',
                  { className: 'ir-field' },
                  h('label', { className: 'ir-label', htmlFor: 'ir-f-name' }, t('editor.name')),
                  h('input', {
                    id: 'ir-f-name',
                    className: 'ir-input',
                    type: 'text',
                    value: name,
                    maxLength: 80,
                    autoFocus: isEdit,
                    onChange: (event) => {
                      nameTouched.current = true
                      setName(event.target.value)
                    },
                    placeholder: isEdit ? t('editor.namePlaceholderEdit') : t('editor.namePlaceholder'),
                    autoComplete: 'off',
                    disabled: saving,
                  }),
                ),
                h(
                  'div',
                  { className: 'ir-field' },
                  h('label', { className: 'ir-label', htmlFor: 'ir-f-kind' }, t('editor.kind')),
                  h(
                    'div',
                    { className: 'ir-select-wrap' },
                    h(
                      'select',
                      {
                        id: 'ir-f-kind',
                        className: 'ir-select',
                        value: kind,
                        disabled: saving,
                        onChange: (event) => {
                          kindTouched.current = true
                          setKind(event.target.value)
                        },
                      },
                      h('option', { value: 'auto' }, isEdit ? t('kind.autoRescan') : t('kind.auto')),
                      KINDS.map((item) => h('option', { value: item, key: item }, kindLabel(item))),
                    ),
                    h('span', { className: 'ir-select-chevron' }, h(IconChevronDown, { size: 15 })),
                  ),
                ),
              ),
              h(
                'p',
                { className: 'ir-hint', style: { marginTop: '-8px' } },
                kind === 'auto' ? t('editor.kindAutoHint') : isEdit && project.kindAuto && !kindTouched.current ? t('editor.kindAutoCurrentHint') : t('editor.kindHint'),
              ),
              h(
                'div',
                { className: 'ir-field' },
                h('label', { className: 'ir-label', htmlFor: 'ir-f-desc' }, t('editor.description')),
                h('textarea', {
                  id: 'ir-f-desc',
                  className: 'ir-textarea',
                  rows: 3,
                  value: description,
                  maxLength: 2000,
                  onChange: (event) => {
                    descTouched.current = true
                    setDescription(event.target.value)
                  },
                  placeholder: t('editor.descriptionPlaceholder'),
                  disabled: saving,
                }),
              ),
              h(
                'div',
                { className: 'ir-field' },
                h('label', { className: 'ir-label', htmlFor: 'ir-f-tags' }, t('editor.tags'), h('span', { className: 'ir-label-opt' }, t('editor.tagsOptional'))),
                h('input', {
                  id: 'ir-f-tags',
                  className: 'ir-input',
                  type: 'text',
                  value: tagsText,
                  onChange: (event) => setTagsText(event.target.value),
                  placeholder: t('editor.tagsPlaceholder'),
                  autoComplete: 'off',
                  disabled: saving,
                }),
                h('p', { className: 'ir-hint' }, t('editor.tagsHint')),
              ),
              h(
                'button',
                {
                  type: 'button',
                  role: 'switch',
                  'aria-checked': pinned ? 'true' : 'false',
                  className: 'ir-switch-row',
                  onClick: () => setPinned((value) => !value),
                  disabled: saving,
                },
                h('span', { className: 'ir-switch', 'data-on': pinned ? 'true' : 'false', 'aria-hidden': 'true' }),
                h('span', null, t('editor.pinned')),
              ),
            ),
            h(
              'div',
              { className: 'ir-modal-foot' },
              h('button', { type: 'button', className: 'ir-btn', onClick: close, disabled: saving }, t('editor.cancel')),
              h(
                'button',
                { type: 'submit', className: 'ir-btn ir-btn-primary', disabled: saving },
                saving ? h(Spinner, { small: true }) : isEdit ? h(IconCheck, { size: 15 }) : h(IconPlus, { size: 15 }),
                saving ? (isEdit ? t('editor.savingEdit') : t('editor.saving')) : isEdit ? t('editor.submitEdit') : t('editor.submitAdd'),
              ),
            ),
          ),
        )
      }

      // ── 详情弹层 ────────────────────────────────────────────────────────

      function DetailModal(props) {
        const { project, onClose, onEdit, onChanged, onRemoved, notify } = props
        const [confirming, setConfirming] = useState(false)
        const [removing, setRemoving] = useState(false)
        const [opening, setOpening] = useState(false)
        const alive = useRef(true)
        const removeBtnRef = useRef(null)
        const keepBtnRef = useRef(null)
        const wasConfirming = useRef(false)

        useEffect(() => {
          alive.current = true
          setConfirming(false)
          setRemoving(false)
          setOpening(false)
          return () => {
            alive.current = false
          }
        }, [project.id])

        // 确认条替换掉「从仓库移除」后，把焦点交给安全的「先留着」；取消时再还给原按钮。
        useEffect(() => {
          if (confirming) {
            if (keepBtnRef.current && typeof keepBtnRef.current.focus === 'function') keepBtnRef.current.focus()
          } else if (wasConfirming.current) {
            if (removeBtnRef.current && typeof removeBtnRef.current.focus === 'function') removeBtnRef.current.focus()
          }
          wasConfirming.current = confirming
        }, [confirming])

        if (project === null || project === undefined) return null

        const kind = KINDS.includes(project.kind) ? project.kind : 'other'
        const Icon = glyphOf(kind)
        const stats = project.stats || {}
        const tags = Array.isArray(project.tags) ? project.tags : []
        const blendFiles = Array.isArray(stats.blendFiles) ? stats.blendFiles : []
        const topLevel = Array.isArray(stats.topLevel) ? stats.topLevel : []
        const accent = accentOf(kind)
        const style = { '--ir-accent': accent }

        const close = () => {
          if (removing) return
          if (confirming) {
            setConfirming(false)
            return
          }
          onClose()
        }

        const copyPath = async () => {
          try {
            if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
              await navigator.clipboard.writeText(project.path)
              notify(t('detail.copied'), 'success')
            } else {
              notify(t('detail.copyFailed'), 'error')
            }
          } catch {
            notify(t('detail.copyFailed'), 'error')
          }
        }

        const openFolder = async () => {
          if (opening) return
          setOpening(true)
          try {
            const data = await post('open', { id: project.id })
            if (alive.current && data && data.project) onChanged(data.project)
          } catch (error) {
            if (alive.current) {
              if (error && error.code === 'missing') {
                onChanged({ ...project, missing: true })
                notify(errorText(error), 'error')
              } else {
                notify(t('detail.openFailed', { message: errorText(error) }), 'error')
              }
            }
          } finally {
            if (alive.current) setOpening(false)
          }
        }

        const remove = async () => {
          if (removing) return
          setRemoving(true)
          try {
            await post('remove', { id: project.id })
            if (alive.current) {
              onRemoved(project)
              notify(t('detail.removed', { name: project.name }), 'success')
            }
          } catch (error) {
            if (alive.current) {
              notify(t('detail.removeFailed', { message: errorText(error) }), 'error')
              setRemoving(false)
            }
          }
        }

        const statCards = [
          { label: t('detail.files'), value: t('unit.files', { n: stats.fileCount || 0 }) },
          { label: t('detail.size'), value: formatSize(stats.totalBytes || 0) },
          { label: t('detail.folderUpdated'), value: formatRelative(stats.lastModified), sub: formatDateTime(stats.lastModified) },
          { label: t('detail.addedAt'), value: formatRelative(project.addedAt), sub: formatDateTime(project.addedAt) },
        ]

        return h(
          Overlay,
          { onClose: close, labelledBy: 'ir-detail-title', size: 'wide' },
          h(
            'div',
            { className: 'ir-detail-hero', style },
            h('span', { className: 'ir-detail-glyph' }, h(Icon, { size: 30 })),
            h(
              'div',
              { className: 'ir-detail-heading' },
              h('h2', { className: 'ir-detail-title', id: 'ir-detail-title' }, project.name),
              h(
                'div',
                { className: 'ir-detail-chips' },
                h('span', { className: 'ir-chip' }, kindLabel(kind)),
                project.pinned ? h('span', { className: 'ir-chip ir-chip-pin' }, h(IconStar, { size: 12, filled: true }), t('detail.pinnedBadge')) : null,
                project.missing ? h('span', { className: 'ir-chip ir-chip-error' }, h(IconAlert, { size: 12 }), t('card.missing')) : null,
              ),
            ),
            h('span', { className: 'ir-detail-ghost' }, h(Icon, { size: 120 })),
            h('button', { type: 'button', className: 'ir-icon-btn ir-detail-close', onClick: close, 'aria-label': t('detail.close'), disabled: removing }, h(IconX, { size: 18 })),
          ),
          h(
            'div',
            { className: 'ir-modal-body' },
            project.missing
              ? h(
                  'div',
                  { className: 'ir-alert', role: 'alert' },
                  h('span', { className: 'ir-alert-icon' }, h(IconAlert, { size: 17 })),
                  h('div', null, h('p', { className: 'ir-alert-title' }, t('detail.missingTitle')), h('p', { className: 'ir-alert-body' }, t('detail.missingBody'))),
                )
              : null,
            h(
              'div',
              { className: 'ir-section' },
              h('h3', { className: 'ir-section-title' }, t('detail.notes')),
              h('p', { className: 'ir-detail-desc', 'data-empty': project.description ? 'false' : 'true' }, project.description ? project.description : t('detail.noDescription')),
            ),
            tags.length > 0
              ? h(
                  'div',
                  { className: 'ir-section' },
                  h('h3', { className: 'ir-section-title' }, t('detail.tags')),
                  h('div', { className: 'ir-tags' }, tags.map((tag) => h('span', { className: 'ir-tag', key: tag }, tag))),
                )
              : null,
            h(
              'div',
              { className: 'ir-section' },
              h('h3', { className: 'ir-section-title' }, t('detail.info')),
              h(
                'div',
                { className: 'ir-pathbox' },
                h('span', { className: 'ir-pathbox-text', title: project.path }, project.path),
                h('button', { type: 'button', className: 'ir-btn', onClick: copyPath }, h(IconCopy, { size: 14 }), t('detail.copyPath')),
              ),
              h(
                'div',
                { className: 'ir-stat-grid' },
                statCards.map((item) =>
                  h(
                    'div',
                    { className: 'ir-stat', key: item.label },
                    h('span', { className: 'ir-stat-label' }, item.label),
                    h('span', { className: 'ir-stat-value' }, item.value),
                    item.sub ? h('span', { className: 'ir-stat-sub' }, item.sub) : null,
                  ),
                ),
              ),
              h('p', { className: 'ir-hint' }, t('detail.scannedAt', { time: formatDateTime(project.scannedAt) }) + (project.kindAuto ? ' · ' + t('kind.auto') : '')),
            ),
            kind === 'blender' && blendFiles.length > 0
              ? h(
                  'div',
                  { className: 'ir-section' },
                  h('h3', { className: 'ir-section-title' }, t('detail.blendFiles'), h('span', { className: 'ir-section-note' }, t('detail.blendFilesCount', { n: stats.blendCount || blendFiles.length }))),
                  h(
                    'div',
                    { className: 'ir-file-list' },
                    blendFiles.map((file) =>
                      h(
                        'div',
                        { className: 'ir-file-row', key: file.name },
                        h('span', { className: 'ir-file-icon' }, h(IconCube, { size: 15 })),
                        h('span', { className: 'ir-file-name', title: file.name }, file.name),
                        h('span', { className: 'ir-file-size' }, formatSize(file.size)),
                      ),
                    ),
                  ),
                  stats.blendCount > blendFiles.length
                    ? h('p', { className: 'ir-hint' }, t('detail.blendMore', { n: stats.blendCount - blendFiles.length }))
                    : null,
                )
              : null,
            topLevel.length > 0
              ? h(
                  'div',
                  { className: 'ir-section' },
                  h(
                    'h3',
                    { className: 'ir-section-title' },
                    t('detail.topLevel'),
                    h('span', { className: 'ir-section-note' }, stats.topLevelTruncated || topLevel.length >= 16 ? t('detail.topLevelMore', { n: topLevel.length }) : ''),
                  ),
                  h(
                    'div',
                    { className: 'ir-dir-chips' },
                    topLevel.map((item) =>
                      h(
                        'span',
                        { className: 'ir-dir-chip', key: (item.dir ? 'd:' : 'f:') + item.name, title: item.name },
                        item.dir ? h(IconFolder, { size: 13 }) : h(IconFile, { size: 13 }),
                        item.name,
                      ),
                    ),
                  ),
                  stats.truncated ? h('p', { className: 'ir-hint' }, t('detail.truncated')) : null,
                )
              : null,
          ),
          h(
            'div',
            { className: 'ir-modal-foot' },
            confirming
              ? h(
                  React.Fragment,
                  null,
                  h('span', { className: 'ir-remove-hint' }, t('detail.removeBusyHint', { name: project.name })),
                  h('span', { className: 'ir-foot-spacer' }),
                  h('button', { type: 'button', className: 'ir-btn', ref: keepBtnRef, onClick: () => setConfirming(false), disabled: removing }, t('detail.removeCancel')),
                  h(
                    'button',
                    { type: 'button', className: 'ir-btn ir-btn-danger', onClick: remove, disabled: removing },
                    removing ? h(Spinner, { small: true }) : h(IconTrash, { size: 14 }),
                    removing ? t('detail.removing') : t('detail.removeConfirm'),
                  ),
                )
              : h(
                  React.Fragment,
                  null,
                  h(
                    'button',
                    { type: 'button', className: 'ir-btn ir-btn-danger', ref: removeBtnRef, onClick: () => setConfirming(true), title: t('detail.removeHint'), disabled: removing || opening },
                    h(IconTrash, { size: 14 }),
                    t('detail.remove'),
                  ),
                  h('span', { className: 'ir-foot-spacer' }),
                  h('button', { type: 'button', className: 'ir-btn', onClick: () => onEdit(project), disabled: opening }, h(IconPencil, { size: 14 }), t('detail.edit')),
                  h(
                    'button',
                    { type: 'button', className: 'ir-btn ir-btn-primary', onClick: openFolder, disabled: opening },
                    opening ? h(Spinner, { small: true }) : h(IconFolder, { size: 15 }),
                    opening ? t('detail.opening') : t('detail.open'),
                  ),
                ),
          ),
        )
      }

      // ── 主面板 ──────────────────────────────────────────────────────────

      return function Panel() {
        const localeRev = useLocaleTick()
        const [projects, setProjects] = useState([])
        const [dataDir, setDataDir] = useState('')
        const [loading, setLoading] = useState(true)
        const [loadError, setLoadError] = useState(null)
        const [refreshing, setRefreshing] = useState(false)
        const [query, setQuery] = useState('')
        const [kindFilter, setKindFilter] = useState('all')
        const [sort, setSort] = useState('recent')
        const [editor, setEditor] = useState(null)
        const [detailId, setDetailId] = useState(null)
        const [toast, setToast] = useState(null)
        const [pinBusyId, setPinBusyId] = useState(null)
        const alive = useRef(true)

        useEffect(() => {
          alive.current = true
          return () => {
            alive.current = false
          }
        }, [])

        const notify = useCallback((text, tone) => {
          setToast({ id: Date.now() + Math.random(), text, tone: tone || 'success' })
        }, [])

        useEffect(() => {
          if (toast === null) return undefined
          const timer = setTimeout(() => {
            setToast((current) => (current !== null && current.id === toast.id ? null : current))
          }, 3400)
          return () => clearTimeout(timer)
        }, [toast])

        const load = useCallback(async () => {
          setLoading(true)
          setLoadError(null)
          try {
            const data = await request('projects')
            if (!alive.current) return
            setProjects(Array.isArray(data.projects) ? data.projects : [])
            setDataDir(typeof data.dataDir === 'string' ? data.dataDir : '')
          } catch (error) {
            if (alive.current) setLoadError(errorText(error))
          } finally {
            if (alive.current) setLoading(false)
          }
        }, [])

        useEffect(() => {
          void load()
        }, [load])

        const refresh = async () => {
          if (refreshing) return
          setRefreshing(true)
          try {
            const data = await post('refresh', {})
            if (!alive.current) return
            setProjects(Array.isArray(data.projects) ? data.projects : [])
            if (typeof data.dataDir === 'string') setDataDir(data.dataDir)
            setLoadError(null)
            notify(t('refresh.done'), 'success')
          } catch (error) {
            if (alive.current) notify(t('refresh.failed', { message: errorText(error) }), 'error')
          } finally {
            if (alive.current) setRefreshing(false)
          }
        }

        const replaceProject = useCallback((next) => {
          setProjects((list) => list.map((item) => (item.id === next.id ? next : item)))
        }, [])

        const togglePin = async (project) => {
          if (pinBusyId !== null) return
          setPinBusyId(project.id)
          try {
            const data = await post('update', { id: project.id, pinned: !project.pinned })
            if (!alive.current) return
            replaceProject(data.project)
            notify(project.pinned ? t('card.unpinnedToast', { name: project.name }) : t('card.pinnedToast', { name: project.name }), 'success')
          } catch (error) {
            if (alive.current) notify(errorText(error), 'error')
          } finally {
            if (alive.current) setPinBusyId(null)
          }
        }

        const onSaved = useCallback(
          (project, mode) => {
            setProjects((list) => {
              if (mode === 'add') return [project, ...list.filter((item) => item.id !== project.id)]
              return list.map((item) => (item.id === project.id ? project : item))
            })
            setEditor(null)
            notify(t(mode === 'add' ? 'editor.added' : 'editor.updated', { name: project.name }), 'success')
          },
          [notify],
        )

        const openAdd = () => setEditor({ mode: 'add', project: null })
        const openEdit = (project) => {
          setDetailId(null)
          setEditor({ mode: 'edit', project })
        }
        const onRemoved = useCallback((project) => {
          setProjects((list) => list.filter((item) => item.id !== project.id))
          setDetailId(null)
        }, [])

        const counts = useMemo(() => {
          const result = { all: projects.length, plugin: 0, blender: 0, other: 0 }
          for (const project of projects) {
            if (KINDS.includes(project.kind)) result[project.kind] += 1
            else result.other += 1
          }
          return result
        }, [projects])

        const visible = useMemo(() => {
          const q = query.trim().toLowerCase()
          const list = projects.filter((project) => {
            const kind = KINDS.includes(project.kind) ? project.kind : 'other'
            if (kindFilter !== 'all' && kind !== kindFilter) return false
            if (q === '') return true
            const haystack = [project.name, project.description, project.path, ...(project.tags || []), kindLabel(kind)].join('\n').toLowerCase()
            return haystack.includes(q)
          })
          const stamp = (project) => Math.max(Number(project.stats && project.stats.lastModified) || 0, Number(project.updatedAt) || 0)
          return list.sort((a, b) => {
            const ap = a.pinned === true ? 1 : 0
            const bp = b.pinned === true ? 1 : 0
            if (ap !== bp) return bp - ap
            if (sort === 'added') return (b.addedAt || 0) - (a.addedAt || 0)
            if (sort === 'name') return String(a.name).localeCompare(String(b.name), 'zh-Hans-CN')
            return stamp(b) - stamp(a) || (b.addedAt || 0) - (a.addedAt || 0)
          })
        }, [projects, query, kindFilter, sort, localeRev])

        const detailProject = detailId === null ? null : projects.find((item) => item.id === detailId) || null
        const hasFilters = query.trim() !== '' || kindFilter !== 'all'
        const clearFilters = () => {
          setQuery('')
          setKindFilter('all')
        }

        const tabs = [
          { id: 'all', label: t('tabs.all'), count: counts.all },
          { id: 'plugin', label: t('tabs.plugin'), count: counts.plugin },
          { id: 'blender', label: t('tabs.blender'), count: counts.blender },
          { id: 'other', label: t('tabs.other'), count: counts.other },
        ]


        let content
        if (loading) {
          content = h('div', { className: 'ir-center', role: 'status' }, h(Spinner), h('span', null, t('panel.loading')))
        } else if (loadError !== null) {
          content = h(
            'div',
            { className: 'ir-center', role: 'alert' },
            h(
              'div',
              { className: 'ir-alert', style: { maxWidth: '460px' } },
              h('span', { className: 'ir-alert-icon' }, h(IconAlert, { size: 17 })),
              h('div', null, h('p', { className: 'ir-alert-title' }, t('panel.errorTitle')), h('p', { className: 'ir-alert-body' }, loadError)),
            ),
            h('button', { type: 'button', className: 'ir-btn ir-btn-primary', onClick: () => void load() }, h(IconRefresh, { size: 14 }), t('panel.retry')),
          )
        } else if (projects.length === 0) {
          content = h(EmptyState, { filtered: false, onAdd: openAdd, onClear: clearFilters })
        } else if (visible.length === 0) {
          content = h(EmptyState, { filtered: true, onAdd: openAdd, onClear: clearFilters })
        } else {
          content = h(
            'div',
            { className: 'ir-grid' },
            visible.map((project) =>
              h(RepoCard, {
                key: project.id,
                project,
                onOpen: (item) => setDetailId(item.id),
                onTogglePin: togglePin,
                pinBusy: pinBusyId === project.id,
              }),
            ),
          )
        }

        return h(
          'div',
          { className: 'ir-root' },
          h(
            'div',
            { className: 'ir-inner' },
            h(
              'header',
              { className: 'ir-header' },
              h(
                'div',
                { className: 'ir-header-main' },
                h(
                  'div',
                  { className: 'ir-brand-row' },
                  h('span', { className: 'ir-brand-badge', 'aria-hidden': 'true' }, h(IconRepo, { size: 20 })),
                  h('h1', { className: 'ir-title' }, t('panel.title')),
                  !loading && loadError === null ? h('span', { className: 'ir-count' }, t('panel.count', { n: counts.all })) : null,
                ),
                h('p', { className: 'ir-subtitle' }, t('panel.subtitle')),
              ),
              h(
                'div',
                { className: 'ir-head-actions' },
                h(
                  'button',
                  { type: 'button', className: 'ir-btn', onClick: refresh, disabled: refreshing || loading || loadError !== null, 'aria-label': t('panel.refreshAria'), title: t('panel.refreshAria') },
                  h(IconRefresh, { size: 14, style: refreshing ? { animation: 'ir-spin .8s linear infinite' } : undefined }),
                  t('panel.refresh'),
                ),
                h('button', { type: 'button', className: 'ir-btn ir-btn-primary', onClick: openAdd }, h(IconPlus, { size: 15 }), t('panel.add')),
              ),
            ),
            !loading && loadError === null && projects.length > 0
              ? h(
                  'div',
                  { className: 'ir-toolbar' },
                  h(
                    'div',
                    { className: 'ir-tabs', role: 'group', 'aria-label': t('tabs.aria') },
                    tabs.map((tab) =>
                      h(
                        'button',
                        {
                          type: 'button',
                          key: tab.id,
                          className: 'ir-tab',
                          'aria-pressed': kindFilter === tab.id ? 'true' : 'false',
                          onClick: () => setKindFilter(tab.id),
                        },
                        tab.label,
                        h('span', { className: 'ir-tab-count' }, String(tab.count)),
                      ),
                    ),
                  ),
                  h(
                    'div',
                    { className: 'ir-tools' },
                    h(
                      'div',
                      { className: 'ir-search' },
                      h('span', { className: 'ir-search-icon' }, h(IconSearch, { size: 15 })),
                      h('input', {
                        className: 'ir-search-input',
                        type: 'search',
                        value: query,
                        onChange: (event) => setQuery(event.target.value),
                        placeholder: t('search.placeholder'),
                        'aria-label': t('search.aria'),
                        autoComplete: 'off',
                        spellCheck: false,
                      }),
                      query !== ''
                        ? h('button', { type: 'button', className: 'ir-search-clear', onClick: () => setQuery(''), 'aria-label': t('search.clear'), title: t('search.clear') }, h(IconX, { size: 13 }))
                        : null,
                    ),
                    h(
                      'div',
                      { className: 'ir-sort' },
                      h(
                        'select',
                        { className: 'ir-sort-select', value: sort, onChange: (event) => setSort(event.target.value), 'aria-label': t('sort.aria') },
                        h('option', { value: 'recent' }, t('sort.recent')),
                        h('option', { value: 'added' }, t('sort.added')),
                        h('option', { value: 'name' }, t('sort.name')),
                      ),
                      h('span', { className: 'ir-sort-chevron' }, h(IconChevronDown, { size: 14 })),
                    ),
                  ),
                )
              : null,
            h('div', { className: 'ir-scroll' }, content),
            h(
              'footer',
              { className: 'ir-footer' },
              dataDir !== '' ? h('span', { className: 'ir-footer-path', title: dataDir }, t('footer.dataDir', { path: dataDir })) : h('span', null, t('footer.note')),
              dataDir !== '' ? h('span', { className: 'ir-footer-note' }, t('footer.note')) : null,
            ),
          ),
          editor !== null
            ? h(EditorModal, {
                key: editor.mode + ':' + (editor.project ? editor.project.id : 'new'),
                mode: editor.mode,
                project: editor.project,
                onClose: () => setEditor(null),
                onSaved,
              })
            : null,
          detailProject !== null
            ? h(DetailModal, {
                key: detailProject.id,
                project: detailProject,
                onClose: () => setDetailId(null),
                onEdit: openEdit,
                onChanged: replaceProject,
                onRemoved,
                notify,
              })
            : null,
          toast !== null
            ? h(
                'div',
                { className: 'ir-toast', 'data-tone': toast.tone, role: 'status', 'aria-live': 'polite' },
                h('span', { className: 'ir-toast-icon' }, toast.tone === 'error' ? h(IconAlert, { size: 15 }) : h(IconCheck, { size: 15 })),
                h('span', null, toast.text),
              )
            : null,
        )
      }
    }

    // ────────────────────────────────────────────────────────────── 样式（仅主题 token；字面颜色只用于标识艺术）

    const CSS = [
      '.ir-root{box-sizing:border-box;position:relative;height:100%;min-height:0;flex:1 1 auto;display:flex;flex-direction:column;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-size:13px;line-height:1.55;}',
      '.ir-root *,.ir-root *::before,.ir-root *::after{box-sizing:border-box;}',
      '.ir-inner{width:100%;max-width:1280px;height:100%;min-height:0;margin:0 auto;padding:22px 28px 8px;display:flex;flex-direction:column;gap:14px;}',
      '.ir-header{flex:0 0 auto;display:flex;align-items:flex-start;gap:16px;}',
      '.ir-header-main{min-width:0;flex:1 1 auto;display:flex;flex-direction:column;gap:6px;}',
      '.ir-brand-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap;}',
      '.ir-brand-badge{display:inline-flex;align-items:center;justify-content:center;width:36px;height:36px;border-radius:11px;flex:0 0 auto;color:#fff;background:linear-gradient(135deg,#4d6bfe 0%,#6f8cff 55%,#2aa892 120%);box-shadow:0 4px 14px -6px rgba(77,107,254,.65);}',
      '.ir-title{margin:0;font-size:20px;line-height:1.3;font-weight:650;letter-spacing:.01em;}',
      '.ir-count{font-size:12px;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:999px;padding:1px 9px;white-space:nowrap;font-variant-numeric:tabular-nums;}',
      '.ir-subtitle{margin:0;font-size:12.5px;color:var(--dsw-alias-label-secondary);padding-left:46px;}',
      '.ir-head-actions{display:flex;align-items:center;gap:8px;flex:0 0 auto;padding-top:3px;}',
      '.ir-btn{appearance:none;display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:32px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:transparent;color:var(--dsw-alias-label-primary);font-family:inherit;font-size:12.5px;line-height:1.4;padding:6px 12px;cursor:pointer;white-space:nowrap;transition:background .12s ease,border-color .12s ease,opacity .12s ease;}',
      '.ir-btn:hover:not(:disabled){background:var(--dsw-alias-bg-layer-1);border-color:var(--dsw-alias-border-l2);}',
      '.ir-btn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px;}',
      '.ir-btn:disabled{opacity:.5;cursor:default;}',
      '.ir-btn-primary{background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-label-primary-foreground,#fff);font-weight:600;}',
      '.ir-btn-primary:hover:not(:disabled){background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary);opacity:.9;}',
      '.ir-btn-danger{color:var(--dsw-alias-state-error-primary);border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 35%,var(--dsw-alias-border-l1));}',
      '.ir-btn-danger:hover:not(:disabled){background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 10%,transparent);border-color:var(--dsw-alias-state-error-primary);}',
      '.ir-icon-btn{appearance:none;flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;padding:0;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;}',
      '.ir-icon-btn:hover:not(:disabled){background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);}',
      '.ir-icon-btn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px;}',
      '.ir-icon-btn:disabled{opacity:.5;cursor:default;}',
      '.ir-toolbar{flex:0 0 auto;display:flex;align-items:center;gap:12px;flex-wrap:wrap;justify-content:space-between;}',
      '.ir-tabs{display:inline-flex;align-items:center;gap:2px;padding:3px;border-radius:11px;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);flex-wrap:wrap;}',
      '.ir-tab{appearance:none;border:0;background:transparent;color:var(--dsw-alias-label-secondary);font-family:inherit;font-size:12.5px;line-height:1.4;padding:5px 11px;border-radius:8px;cursor:pointer;display:inline-flex;align-items:center;gap:6px;white-space:nowrap;transition:background .12s ease,color .12s ease;}',
      '.ir-tab:hover{color:var(--dsw-alias-label-primary);}',
      '.ir-tab[aria-pressed="true"]{background:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-base);font-weight:600;}',
      '.ir-tab:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px;}',
      '.ir-tab-count{font-size:11px;font-variant-numeric:tabular-nums;opacity:.72;}',
      '.ir-tools{display:flex;align-items:center;gap:8px;flex:1 1 auto;justify-content:flex-end;min-width:240px;flex-wrap:wrap;}',
      '.ir-search{position:relative;display:flex;align-items:center;flex:1 1 220px;max-width:320px;min-width:180px;}',
      '.ir-search-icon{position:absolute;left:10px;display:inline-flex;color:var(--dsw-alias-label-secondary);pointer-events:none;}',
      '.ir-search-input{width:100%;height:34px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-family:inherit;font-size:12.5px;padding:0 30px 0 32px;appearance:none;-webkit-appearance:none;}',
      '.ir-search-input::-webkit-search-cancel-button{display:none;}',
      '.ir-search-input::placeholder{color:var(--dsw-alias-label-secondary);opacity:.8;}',
      '.ir-search-input:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px;}',
      '.ir-search-clear{position:absolute;right:6px;appearance:none;border:0;background:transparent;color:var(--dsw-alias-label-secondary);display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:6px;cursor:pointer;padding:0;}',
      '.ir-search-clear:hover{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-2);}',
      '.ir-sort{position:relative;display:inline-flex;align-items:center;}',
      '.ir-sort-select{appearance:none;-webkit-appearance:none;height:34px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-family:inherit;font-size:12.5px;padding:0 28px 0 10px;cursor:pointer;}',
      '.ir-sort-select:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px;}',
      '.ir-sort-chevron{position:absolute;right:8px;display:inline-flex;color:var(--dsw-alias-label-secondary);pointer-events:none;}',
      '.ir-scroll{flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;padding:2px 4px 18px 2px;margin:0 -4px 0 -2px;display:flex;flex-direction:column;}',
      '.ir-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(252px,1fr));gap:14px;align-content:start;}',
      '.ir-card{position:relative;display:flex;flex-direction:column;min-width:0;border:1px solid var(--dsw-alias-border-l1);border-radius:15px;background:var(--dsw-alias-bg-layer-1);overflow:hidden;cursor:pointer;transition:border-color .15s ease,transform .15s ease,box-shadow .15s ease;}',
      '.ir-card:hover{border-color:var(--dsw-alias-border-l2);transform:translateY(-1px);box-shadow:0 10px 24px -16px rgba(0,0,0,.5);}',
      '.ir-card:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px;}',
      '.ir-card[data-missing="true"]{border-style:dashed;}',
      '.ir-cover{position:relative;display:flex;align-items:center;gap:12px;height:88px;padding:0 14px;overflow:hidden;border-bottom:1px solid var(--dsw-alias-border-l1);background:linear-gradient(135deg,color-mix(in srgb,var(--ir-accent) 28%,transparent) 0%,color-mix(in srgb,var(--ir-accent) 8%,transparent) 55%,transparent 100%);}',
      '.ir-cover::before{content:"";position:absolute;inset:0;background-image:radial-gradient(color-mix(in srgb,var(--ir-accent) 60%,transparent) 1px,transparent 1.2px);background-size:11px 11px;opacity:.25;pointer-events:none;-webkit-mask-image:linear-gradient(90deg,transparent 0%,#000 55%,#000 100%);mask-image:linear-gradient(90deg,transparent 0%,#000 55%,#000 100%);}',
      '.ir-cover-glyph{position:relative;z-index:1;display:inline-flex;align-items:center;justify-content:center;width:46px;height:46px;border-radius:13px;flex:0 0 auto;color:var(--ir-accent);background:color-mix(in srgb,var(--ir-accent) 15%,var(--dsw-alias-bg-layer-1));border:1px solid color-mix(in srgb,var(--ir-accent) 30%,transparent);}',
      '.ir-cover-copy{position:relative;z-index:1;display:flex;flex-direction:column;gap:3px;min-width:0;}',
      '.ir-cover-kind{font-size:12.5px;font-weight:600;color:var(--dsw-alias-label-primary);letter-spacing:.01em;white-space:nowrap;}',
      '.ir-cover-sub{font-size:11.5px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}',
      '.ir-cover-ghost{position:absolute;right:-6px;bottom:-18px;display:inline-flex;color:var(--ir-accent);opacity:.16;transform:rotate(-12deg);pointer-events:none;}',
      '.ir-cover-missing{position:absolute;z-index:1;right:9px;bottom:9px;display:inline-flex;align-items:center;gap:4px;font-size:11px;font-weight:600;color:var(--dsw-alias-state-error-primary);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 12%,var(--dsw-alias-bg-layer-1));border-radius:999px;padding:2px 8px;white-space:nowrap;}',
      '.ir-card-body{flex:1 1 auto;display:flex;flex-direction:column;gap:8px;padding:12px 14px;min-width:0;}',
      '.ir-card-head{display:flex;align-items:flex-start;gap:8px;}',
      '.ir-card-name{margin:0;flex:1 1 auto;min-width:0;font-size:14.5px;line-height:1.4;font-weight:650;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.ir-card-open{appearance:none;display:block;max-width:100%;margin:0;padding:0;border:0;border-radius:4px;background:transparent;color:inherit;font:inherit;font-weight:inherit;letter-spacing:inherit;line-height:inherit;text-align:left;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer;}',
      '.ir-card-open:hover{text-decoration:underline;text-underline-offset:3px;}',
      '.ir-card-open:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:3px;}',
      '.ir-pin{appearance:none;flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;margin:-2px -4px -2px 0;padding:0;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;transition:background .12s ease,color .12s ease;}',
      '.ir-pin:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);}',
      '.ir-pin[aria-pressed="true"]{color:var(--dsw-alias-state-warn-primary);}',
      '.ir-pin:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px;}',
      '.ir-pin:disabled{opacity:.5;cursor:default;}',
      '.ir-card-desc{margin:0;font-size:12.5px;line-height:1.6;color:var(--dsw-alias-label-secondary);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;min-height:40px;word-break:break-word;}',
      '.ir-card-desc[data-empty="true"]{opacity:.72;}',
      '.ir-tags{display:flex;flex-wrap:wrap;gap:5px;min-height:21px;align-items:center;}',
      '.ir-tag{display:inline-flex;align-items:center;max-width:150px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;line-height:1.5;padding:1px 8px;border-radius:999px;color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);}',
      '.ir-tag-more{font-size:11px;color:var(--dsw-alias-label-secondary);padding:0 2px;}',
      '.ir-card-foot{display:flex;align-items:center;gap:8px;margin-top:auto;padding-top:9px;border-top:1px solid var(--dsw-alias-border-l1);font-size:11.5px;color:var(--dsw-alias-label-secondary);min-width:0;}',
      '.ir-card-folder{display:inline-flex;align-items:center;gap:4px;min-width:0;flex:1 1 auto;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.ir-card-folder svg{flex:0 0 auto;}',
      '.ir-card-time{flex:0 0 auto;display:inline-flex;align-items:center;gap:4px;white-space:nowrap;}',
      '.ir-center{flex:1 1 auto;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;min-height:240px;padding:44px 24px;color:var(--dsw-alias-label-secondary);font-size:12.5px;text-align:center;}',
      '.ir-empty{flex:1 1 auto;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;gap:10px;padding:36px 24px 60px;min-height:320px;}',
      '.ir-empty-art{position:relative;width:96px;height:96px;border-radius:28px;display:flex;align-items:center;justify-content:center;margin-bottom:8px;color:var(--dsw-alias-brand-primary);background:radial-gradient(circle at 30% 25%,color-mix(in srgb,var(--dsw-alias-brand-primary) 24%,transparent),color-mix(in srgb,var(--dsw-alias-brand-primary) 7%,var(--dsw-alias-bg-layer-1)) 72%);border:1px solid color-mix(in srgb,var(--dsw-alias-brand-primary) 24%,transparent);}',
      '.ir-empty-spark{position:absolute;color:var(--dsw-alias-state-warn-primary);display:inline-flex;}',
      '.ir-empty-spark-a{top:-7px;right:-10px;}',
      '.ir-empty-spark-b{bottom:2px;left:-8px;opacity:.7;}',
      '.ir-empty-title{margin:0;font-size:17px;line-height:1.4;font-weight:650;}',
      '.ir-empty-body{margin:0;max-width:460px;font-size:12.5px;line-height:1.7;color:var(--dsw-alias-label-secondary);}',
      '.ir-empty-hint{margin:4px 0 0;max-width:420px;font-size:11.5px;line-height:1.6;color:var(--dsw-alias-label-secondary);opacity:.85;}',
      '.ir-footer{flex:0 0 auto;display:flex;align-items:center;justify-content:space-between;gap:6px 16px;flex-wrap:wrap;padding:9px 56px 10px 2px;border-top:1px solid var(--dsw-alias-border-l1);font-size:11.5px;color:var(--dsw-alias-label-secondary);}',
      '.ir-footer-path{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11px;}',
      '.ir-footer-note{flex:0 1 auto;}',
      '.ir-spinner{display:inline-block;box-sizing:border-box;width:18px;height:18px;flex:0 0 auto;border:2px solid var(--dsw-alias-border-l2);border-top-color:var(--dsw-alias-label-primary);border-radius:50%;animation:ir-spin .8s linear infinite;}',
      '.ir-spinner[data-small="true"]{width:13px;height:13px;border-width:1.6px;}',
      '@keyframes ir-spin{to{transform:rotate(360deg);}}',
      '.ir-alert{display:flex;align-items:flex-start;gap:9px;padding:10px 12px;border-radius:12px;border:1px solid color-mix(in srgb,var(--dsw-alias-state-error-primary) 36%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 8%,transparent);text-align:left;}',
      '.ir-alert-icon{display:inline-flex;flex:0 0 auto;margin-top:1px;color:var(--dsw-alias-state-error-primary);}',
      '.ir-alert-title{margin:0;font-size:12.5px;font-weight:650;color:var(--dsw-alias-label-primary);}',
      '.ir-alert-body{margin:2px 0 0;font-size:12px;line-height:1.6;color:var(--dsw-alias-label-secondary);}',
      '.ir-overlay{position:fixed;inset:0;z-index:80;display:flex;align-items:center;justify-content:center;padding:24px;background:color-mix(in srgb,var(--dsw-alias-bg-base) 72%,transparent);-webkit-backdrop-filter:blur(2px);backdrop-filter:blur(2px);}',
      '.ir-modal{position:relative;display:flex;flex-direction:column;width:min(560px,100%);max-height:calc(100vh - 48px);overflow:hidden;border:1px solid var(--dsw-alias-border-l2);border-radius:18px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);box-shadow:0 24px 64px -20px rgba(0,0,0,.6);animation:ir-modal-in .16s ease-out;}',
      '.ir-modal[data-size="wide"]{width:min(680px,100%);}',
      '@keyframes ir-modal-in{from{opacity:0;transform:translateY(6px) scale(.99);}to{opacity:1;transform:none;}}',
      '.ir-form{display:flex;flex-direction:column;min-height:0;flex:1 1 auto;max-height:100%;}',
      '.ir-modal-head{flex:0 0 auto;display:flex;align-items:flex-start;gap:10px;padding:18px 20px 12px;}',
      '.ir-modal-heading{min-width:0;flex:1 1 auto;display:flex;flex-direction:column;gap:3px;}',
      '.ir-modal-title{margin:0;font-size:16px;line-height:1.4;font-weight:650;}',
      '.ir-modal-sub{margin:0;font-size:12px;line-height:1.6;color:var(--dsw-alias-label-secondary);}',
      '.ir-modal-body{flex:1 1 auto;min-height:0;overflow-y:auto;padding:4px 20px 16px;display:flex;flex-direction:column;gap:14px;}',
      '.ir-modal-foot{flex:0 0 auto;display:flex;align-items:center;justify-content:flex-end;gap:8px;flex-wrap:wrap;padding:12px 20px 16px;border-top:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);}',
      '.ir-foot-spacer{flex:1 1 auto;}',
      '.ir-remove-hint{flex:1 1 200px;font-size:12px;line-height:1.6;color:var(--dsw-alias-label-secondary);}',
      '.ir-field{display:flex;flex-direction:column;gap:6px;min-width:0;}',
      '.ir-label{font-size:12.5px;font-weight:600;color:var(--dsw-alias-label-primary);}',
      '.ir-label-opt{font-weight:400;color:var(--dsw-alias-label-secondary);margin-left:5px;font-size:11.5px;}',
      '.ir-input,.ir-textarea,.ir-select{box-sizing:border-box;width:100%;min-width:0;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-family:inherit;font-size:13px;line-height:1.5;padding:8px 11px;}',
      '.ir-input{height:36px;padding-top:0;padding-bottom:0;}',
      '.ir-textarea{resize:vertical;min-height:84px;display:block;}',
      '.ir-input::placeholder,.ir-textarea::placeholder{color:var(--dsw-alias-label-secondary);opacity:.75;}',
      '.ir-input:focus-visible,.ir-textarea:focus-visible,.ir-select:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px;}',
      '.ir-input:disabled,.ir-textarea:disabled,.ir-select:disabled{opacity:.65;cursor:not-allowed;}',
      '.ir-input-mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;}',
      '.ir-hint{margin:0;font-size:11.5px;line-height:1.6;color:var(--dsw-alias-label-secondary);}',
      '.ir-form-grid{display:grid;grid-template-columns:minmax(0,1fr) 170px;gap:12px;align-items:start;}',
      '.ir-path-row{display:flex;align-items:center;gap:8px;}',
      '.ir-path-row .ir-input{flex:1 1 auto;min-width:0;}',
      '.ir-select-wrap{position:relative;display:flex;align-items:center;}',
      '.ir-select{appearance:none;-webkit-appearance:none;height:36px;padding:0 30px 0 11px;cursor:pointer;}',
      '.ir-select-chevron{position:absolute;right:9px;display:inline-flex;color:var(--dsw-alias-label-secondary);pointer-events:none;}',
      '.ir-scan{display:flex;align-items:flex-start;gap:8px;padding:8px 10px;border-radius:10px;font-size:12px;line-height:1.55;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);}',
      '.ir-scan[data-tone="ok"]{border-color:color-mix(in srgb,var(--dsw-alias-state-success-primary) 35%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-success-primary) 8%,transparent);color:var(--dsw-alias-label-primary);}',
      '.ir-scan[data-tone="error"]{border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 38%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 8%,transparent);color:var(--dsw-alias-label-primary);}',
      '.ir-scan-icon{display:inline-flex;flex:0 0 auto;margin-top:2px;}',
      '.ir-scan[data-tone="ok"] .ir-scan-icon{color:var(--dsw-alias-state-success-primary);}',
      '.ir-scan[data-tone="error"] .ir-scan-icon{color:var(--dsw-alias-state-error-primary);}',
      '.ir-scan-text{display:flex;flex-direction:column;gap:2px;min-width:0;}',
      '.ir-scan-detail{font-size:11.5px;color:var(--dsw-alias-label-secondary);}',
      '.ir-switch-row{appearance:none;display:inline-flex;align-items:center;gap:9px;align-self:flex-start;border:0;background:transparent;color:var(--dsw-alias-label-primary);font-family:inherit;font-size:12.5px;padding:2px 0;cursor:pointer;text-align:left;}',
      '.ir-switch-row:disabled{opacity:.6;cursor:default;}',
      '.ir-switch{position:relative;display:inline-flex;width:34px;height:20px;flex:0 0 auto;border-radius:999px;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l2);transition:background .15s ease,border-color .15s ease;}',
      '.ir-switch::after{content:"";position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:var(--dsw-alias-label-secondary);transition:transform .15s ease,background .15s ease;}',
      '.ir-switch[data-on="true"]{background:var(--dsw-alias-brand-primary);border-color:var(--dsw-alias-brand-primary);}',
      '.ir-switch[data-on="true"]::after{transform:translateX(14px);background:var(--dsw-alias-label-primary-foreground,#fff);}',
      '.ir-switch-row:focus-visible .ir-switch{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px;}',
      '.ir-detail-hero{position:relative;flex:0 0 auto;display:flex;align-items:center;gap:14px;padding:18px 56px 16px 20px;overflow:hidden;border-bottom:1px solid var(--dsw-alias-border-l1);background:linear-gradient(135deg,color-mix(in srgb,var(--ir-accent) 25%,transparent),color-mix(in srgb,var(--ir-accent) 6%,transparent) 60%,transparent);}',
      '.ir-detail-glyph{position:relative;z-index:1;flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:54px;height:54px;border-radius:15px;color:var(--ir-accent);background:color-mix(in srgb,var(--ir-accent) 16%,var(--dsw-alias-bg-layer-2));border:1px solid color-mix(in srgb,var(--ir-accent) 32%,transparent);}',
      '.ir-detail-heading{position:relative;z-index:1;min-width:0;flex:1 1 auto;display:flex;flex-direction:column;gap:6px;}',
      '.ir-detail-title{margin:0;font-size:18px;line-height:1.35;font-weight:650;overflow-wrap:anywhere;}',
      '.ir-detail-chips{display:flex;align-items:center;gap:6px;flex-wrap:wrap;}',
      '.ir-chip{display:inline-flex;align-items:center;gap:4px;font-size:11.5px;line-height:1.5;padding:1px 8px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);white-space:nowrap;}',
      '.ir-chip-pin{color:var(--dsw-alias-state-warn-primary);}',
      '.ir-chip-error{color:var(--dsw-alias-state-error-primary);}',
      '.ir-detail-ghost{position:absolute;right:-10px;bottom:-30px;display:inline-flex;color:var(--ir-accent);opacity:.15;transform:rotate(-12deg);pointer-events:none;}',
      '.ir-detail-close{position:absolute;top:12px;right:12px;z-index:2;}',
      '.ir-section{display:flex;flex-direction:column;gap:7px;min-width:0;}',
      '.ir-section-title{display:flex;align-items:center;gap:8px;margin:0;font-size:12.5px;font-weight:650;color:var(--dsw-alias-label-primary);}',
      '.ir-section-note{font-weight:400;font-size:11.5px;color:var(--dsw-alias-label-secondary);}',
      '.ir-detail-desc{margin:0;font-size:13px;line-height:1.75;color:var(--dsw-alias-label-primary);white-space:pre-wrap;overflow-wrap:anywhere;}',
      '.ir-detail-desc[data-empty="true"]{color:var(--dsw-alias-label-secondary);}',
      '.ir-pathbox{display:flex;align-items:center;gap:8px;min-width:0;padding:7px 8px 7px 11px;border-radius:11px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);}',
      '.ir-pathbox-text{flex:1 1 auto;min-width:0;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11.5px;line-height:1.6;color:var(--dsw-alias-label-primary);overflow-wrap:anywhere;word-break:break-all;user-select:text;-webkit-user-select:text;}',
      '.ir-stat-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;}',
      '.ir-stat{display:flex;flex-direction:column;gap:2px;min-width:0;padding:9px 10px;border-radius:11px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);}',
      '.ir-stat-label{font-size:11px;color:var(--dsw-alias-label-secondary);}',
      '.ir-stat-value{font-size:12.5px;font-weight:650;color:var(--dsw-alias-label-primary);overflow-wrap:anywhere;}',
      '.ir-stat-sub{font-size:10.5px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;}',
      '.ir-file-list{display:flex;flex-direction:column;gap:2px;padding:4px 6px;border-radius:11px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);}',
      '.ir-file-row{display:flex;align-items:center;gap:8px;min-width:0;padding:5px 6px;border-radius:8px;font-size:12.5px;}',
      '.ir-file-icon{display:inline-flex;flex:0 0 auto;color:#e8802e;}',
      '.ir-file-name{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;}',
      '.ir-file-size{flex:0 0 auto;color:var(--dsw-alias-label-secondary);font-size:11.5px;font-variant-numeric:tabular-nums;}',
      '.ir-dir-chips{display:flex;flex-wrap:wrap;gap:6px;}',
      '.ir-dir-chip{display:inline-flex;align-items:center;gap:5px;max-width:230px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:3px 9px;border-radius:8px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);font-size:11.5px;color:var(--dsw-alias-label-secondary);}',
      '.ir-dir-chip svg{flex:0 0 auto;}',
      '.ir-toast{position:absolute;left:50%;bottom:50px;transform:translateX(-50%);z-index:1200;display:flex;align-items:center;gap:8px;max-width:min(560px,calc(100% - 40px));padding:9px 14px;border-radius:12px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-overlay);color:var(--dsw-alias-label-primary);box-shadow:0 12px 32px -12px rgba(0,0,0,.45);font-size:12.5px;line-height:1.5;animation:ir-toast-in .18s ease-out;}',
      '.ir-toast-icon{display:inline-flex;flex:0 0 auto;}',
      '.ir-toast[data-tone="success"] .ir-toast-icon{color:var(--dsw-alias-state-success-primary);}',
      '.ir-toast[data-tone="error"]{border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary) 45%,var(--dsw-alias-border-l2));}',
      '.ir-toast[data-tone="error"] .ir-toast-icon{color:var(--dsw-alias-state-error-primary);}',
      '@keyframes ir-toast-in{from{opacity:0;transform:translate(-50%,6px);}to{opacity:1;transform:translate(-50%,0);}}',
      '.ir-panel-icon{display:inline-flex;align-items:center;justify-content:center;color:var(--dsw-alias-label-secondary);border-radius:5px;}',
      '.ir-panel-icon[data-active="true"]{color:var(--dsw-alias-label-primary);}',
      '@media (max-width:760px){.ir-inner{padding:16px 14px 8px;}.ir-subtitle{padding-left:0;}.ir-header{flex-wrap:wrap;}.ir-head-actions{padding-top:0;}.ir-form-grid{grid-template-columns:1fr;}.ir-stat-grid{grid-template-columns:repeat(2,minmax(0,1fr));}.ir-overlay{padding:12px;}.ir-modal{max-height:calc(100vh - 24px);}.ir-tools{justify-content:flex-start;}.ir-search{max-width:none;}.ir-grid{grid-template-columns:repeat(auto-fill,minmax(220px,1fr));}}',
      '@media (prefers-reduced-motion:reduce){.ir-spinner,.ir-card,.ir-toast,.ir-modal,.ir-pin,.ir-switch,.ir-switch::after,.ir-btn,.ir-tab{animation:none;transition:none;}}',
    ].join('\n')

    function mountStyle() {
      if (typeof document === 'undefined' || document.head === null) return () => {}
      const existing = document.getElementById(STYLE_ID)
      if (existing !== null) existing.remove()
      const style = document.createElement('style')
      style.id = STYLE_ID
      style.setAttribute('data-plugin', PLUGIN)
      style.textContent = CSS
      document.head.appendChild(style)
      return () => {
        style.remove()
      }
    }

    // ────────────────────────────────────────────────────────────── apply

    function warn(where, error) {
      try {
        console.warn(`[${PLUGIN}] ${where} 失败：${error && error.message ? error.message : String(error)}`)
      } catch {
        /* 控制台不可用也无所谓 */
      }
    }

    function registerSlot(ctx, slotName, params, Component, effectLabel) {
      ctx.effect(() => {
        let dispose = null
        try {
          dispose = ctx.slots.inject(slotName, () => {
            try {
              return ctx.slots.register(params, Component)
            } catch (error) {
              warn(`register ${slotName}`, error)
              return undefined
            }
          })
        } catch (error) {
          warn(`inject ${slotName}`, error)
          return undefined
        }
        return () => {
          if (typeof dispose === 'function') {
            try {
              dispose()
            } catch (error) {
              warn(`dispose ${slotName}`, error)
            }
          }
        }
      }, effectLabel)
    }

    function apply(ctx) {
      // ① 文案：中英字典都注册（注册失败只影响文案，不影响功能）。
      ctx.effect(() => {
        const disposers = []
        for (const tag of LOCALE_TAGS) {
          const dict = /^en/i.test(tag) ? EN : ZH
          try {
            disposers.push(ctx.locale.register(NS, tag, dict))
          } catch (error) {
            if (!(error && /already|duplicate|occupied/i.test(String(error.message)))) {
              warn(`locale ${tag}`, error)
            }
          }
        }
        return () => {
          for (const dispose of disposers) {
            try {
              dispose()
            } catch {
              /* 幂等 disposer */
            }
          }
        }
      }, 'dsh-inspiration-repo: locale')

      // ② 样式随 fiber 清理。
      ctx.effect(() => mountStyle(), 'dsh-inspiration-repo: styles')

      const Panel = createPanel(ctx)

      // ③ 侧栏入口（id 与主面板 key 一一对应）。
      registerSlot(
        ctx,
        'sidebar.panellist',
        {
          name: 'sidebar.panellist',
          id: PANEL_KEY,
          order: 26,
          label: () => {
            try {
              return ctx.locale.bind(NS)('panel.entryLabel')
            } catch {
              return '灵感仓库'
            }
          },
        },
        PanelIcon,
        'dsh-inspiration-repo: sidebar panel icon',
      )

      // ④ 中央主面板。
      registerSlot(ctx, 'main', { name: 'main', key: PANEL_KEY }, Panel, 'dsh-inspiration-repo: main panel')
    }

    return { name: PLUGIN, inject: ['slots', 'locale'], apply }
  },
})
