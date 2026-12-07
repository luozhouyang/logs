# Header 分类下拉与分类页设计

日期：2026-12-07
状态：已确认

## 背景与目标

博客目前按内容目录分为 `cloudflare`、`e-commerce`、`kong` 等分类，但站点没有分类入口：读者只能从首页终端或侧栏逐篇浏览。

目标：

- 在站点 Header 增加一个 `Category` 下拉选择控件。
- 选择分类后进入该分类的文章列表页。
- 分类跟随当前语言：英文页面显示英文分类，`/zh/` 页面显示中文分类。
- 用 Astro 原生组件实现 shadcn/ui Select 的视觉效果与交互，不引入 React。

## 非目标

- 不安装 React、Radix 或官方 shadcn/ui 依赖。
- 不在 frontmatter 中新增 `category` 字段；分类继续由 `src/content/docs/` 的顶层目录决定。
- 不新增分类总览页；下拉中的 “All posts” 指向现有首页。
- 不改动 RSS、`llms.txt`、OG 图片或搜索索引行为。

## 已确认的产品决策

| 问题 | 决策 |
| :-- | :-- |
| 选择分类后的行为 | 跳转到分类页 |
| 分类页样式 | 简洁的编辑风格纵向列表（日期、标题、摘要） |
| 语言 | 只显示当前语言下的分类 |
| URL | `/category/<slug>/`，中文为 `/zh/category/<slug>/` |
| 控件 | Astro 原生、shadcn 风格的触发器 + 浮层菜单 |

## 架构

### 数据层：`src/lib/categories.ts`

新增分类聚合模块，基于现有的 `loadEntries(locale)` 与 `getCategoryFromId(id)`。

```ts
export interface CategoryGroup {
  slug: string;      // "cloudflare" | "e-commerce" | "kong" | 未来目录
  label: string;     // "Cloudflare" | "E Commerce" | "Kong"
  count: number;
  href: string;      // localePath(locale, `/category/${slug}/`)
}

export interface CategoryPost {
  id: string;
  title: string;
  description: string;
  date: string;      // "YYYY-MM-DD"，可能为空
  href: string;
}
```

- `loadCategoryGroups(locale)`：按 `getCategoryFromId` 分组，统计文章数，按标签排序，生成 `href`。
- `loadCategoryPosts(locale, slug)`：返回该分类的文章，按日期倒序。日期优先 `frontmatter.date`，其次 `lastUpdated`，最后沿用 `getLastUpdated(entry)` 的 git 回退。
- `categoryLabel(locale, slug)`：维护标签映射；未知目录回退为 slug 的标题化形式（`my-topic` → `My Topic`）。
- `categoryFromPath(locale, path)`：从站点路径推导当前分类。
  - `/category/kong/` → `kong`
  - `/zh/category/kong/` → `kong`
  - `/kong/introduction/` → `kong`
  - `/zh/kong/introduction/` → `kong`
  - `/`、`/404` → `""`
- 分类页与 Header 共用标签、URL 和路径推导，避免逻辑漂移。

### Header：`src/components/CategorySelect.astro`

新增一个 Header 专用的组合组件：

```ts
interface Props {
  id: string;              // 桌面与移动端各一个实例，保证 aria-controls 唯一
  categories: CategoryGroup[];
  active: string;          // "" 表示 All posts
  allHref: string;
  label: string;           // "Category" / "分类"
  allLabel: string;        // "All posts" / "全部文章"
  variant: "compact" | "full";
}
```

结构：

- 外层 `[data-category-select]`，相对定位。
- 触发器 `<button aria-haspopup="menu" aria-expanded="false" aria-controls={id}>`。
  - 桌面 `compact`：文件夹图标 + `Category:` + 当前值 + caret，高度与 Header 其他控件一致。
  - 移动 `full`：占满所在行，样式接近 shadcn Select 的输入框触发器。
- 浮层 `<div id={id} role="menu" hidden>`，shadcn 风格：
  - `absolute top-full start-0 mt-1 z-50 min-w-52 rounded-lg border border-border bg-card p-1 shadow-lg`
  - 首项 “All posts / 全部文章”，分隔线后是各分类。
  - 每项是真实 `<a role="menuitem">`，左侧为 check 图标占位，右侧为文章数。
  - 当前项加 `aria-current="page"`，check 可见，文字加粗。

客户端脚本：`src/components/CategorySelect.astro` 内联引入 `category-select.client.ts`，沿用 `mount()` 约定。

- 点击触发器开/关。
- 点击外部关闭。
- `Escape` 关闭并把焦点还给触发器。
- 打开时焦点落在当前项或首项。
- `ArrowDown` / `ArrowUp` / `Home` / `End` 在菜单项间移动。
- `Tab` 关闭菜单并允许焦点自然离开。
- 通过 `mount()` 在 View Transitions 导航后重新绑定并清理。

### Header 集成：`src/components/Header.astro`

- 用 `localeFromPath(currentSlug)`（新增到 `src/lib/i18n.ts`）判断当前语言。
- 调用 `loadCategoryGroups(locale)` 获取分类。
- 用 `categoryFromPath(locale, currentSlug)` 计算当前分类；不在分类列表中时视为 `""`。
- 桌面端：放在站点标题右侧，用竖线与标题分隔，`md` 以上可见。
- 移动端：在 Header 内部新增第二行（`md:hidden`），放 `full` 变体；行高 2.5rem，保证触控目标。
- “All posts” 指向 `localePath(locale, "/")`。
- 分类链接使用 `localePath(locale, \`/category/${slug}/\`)`，自动携带 `/logs` base 和 `/zh` 前缀。

### 分类页路由

- `src/pages/category/[category].astro`（英文）
- `src/pages/zh/category/[category].astro`（中文）
- 两个页面都用 `getStaticPaths` 调用 `loadCategoryGroups(locale)`，只为有文章的分类生成路由。
- 两个页面共用 `src/components/CategoryPage.astro`：

```astro
<CategoryPage locale="en" category={Astro.params.category!} />
```

`CategoryPage.astro` 使用 `BaseLayout` + `Header`（`showSidebar={false}`），不使用 `DocsLayout`。

页面内容：

1. 顶部返回链接：“← All posts / 全部文章”。
2. 小标签 “Category / 分类”。
3. `<h1>` 分类标签。
4. 文章数量，例如 “10 posts” / “10 篇文章”。
5. 纵向列表：
   - 左侧日期（`font-mono`、muted，桌面两栏布局；移动端上下排列）。
   - 右侧标题 + 一到两行摘要。
   - 整行可点击，hover 时标题变为 `text-brand`。
6. 没有文章时不生成路由；开发服务器下访问未知 slug 时，`CategoryPage` 设置 `Astro.response.status = 404`，渲染一个带返回首页链接的简短提示，避免抛出异常。

页面标题为分类标签，`NimbusHead` 会自动拼成 `Kong | luozhouyang's log`。中文页面向 `BaseLayout` 传 `locale="zh-CN"`。

### 移动端 Header 高度

Header 的移动端第二行会改变粘性头部高度。`src/styles/globals.css` 需要扩展现有规则：

```css
@media (max-width: 47.999rem) {
  :root:has([data-nb-header-tabs]),
  :root:has([data-nb-category-row]) {
    --nb-header-height: 6rem;
  }
  :root:has([data-nb-header-tabs]):has([data-nb-category-row]) {
    --nb-header-height: 8.5rem;
  }
}
```

这样 DocsLayout 的移动端 TOC、滚动锚点等仍能对齐。

## 文案

| 位置 | 英文 | 中文 |
| :-- | :-- | :-- |
| 控件标签 | Category | 分类 |
| 全部文章 | All posts | 全部文章 |
| 分类页小标签 | Category | 分类 |
| 文章数 | 1 post / N posts | N 篇文章 |

分类标签：

- 英文：`cloudflare → Cloudflare`、`e-commerce → E Commerce`、`kong → Kong`
- 中文：`cloudflare → Cloudflare`、`kong → Kong`

## 可访问性与响应式

- 触发器与菜单使用 `aria-haspopup="menu"`、`aria-expanded`、`aria-controls`、`role="menu"`、`role="menuitem"`。
- 当前分类通过 `aria-current="page"` 暴露给辅助技术。
- 菜单项是链接，支持键盘 Enter、右键新标签页和 Astro 预取。
- 移动端第二行使触控目标高度至少 32px；菜单宽度限制在视口内。
- 无 JavaScript 时触发器不可展开，但 Header 的站点标题、搜索（需 JS）和侧栏仍可用；分类页本身完全静态可读。

## 边界情况

- 某语言下没有某个分类（例如中文没有 `e-commerce`）时，该分类不会出现在下拉中，也不会生成中文分类页。
- 新增内容目录无需改代码：分类自动出现；标签回退为标题化 slug。
- 草稿文章由现有 `loadEntries` 过滤，不计入数量和列表。
- `getLastUpdated` 是异步 git 回退；Header 只需计数，不解析日期，避免每个页面重复调用 git。
- 文章的 category 由路径推导，不读取 frontmatter。

## 涉及文件

新增：

- `src/lib/categories.ts`
- `src/components/CategorySelect.astro`
- `src/components/category-select.client.ts`
- `src/components/CategoryPage.astro`
- `src/pages/category/[category].astro`
- `src/pages/zh/category/[category].astro`

修改：

- `src/lib/i18n.ts`（`localeFromPath`）
- `src/components/Header.astro`（下拉与移动端第二行）
- `src/styles/globals.css`（移动端 Header 高度）

## 验证

1. `npm run typecheck` 通过。
2. `npm run build` 通过，确认生成：
   - `/category/cloudflare/`、`/category/e-commerce/`、`/category/kong/`
   - `/zh/category/cloudflare/`、`/zh/category/kong/`
3. 手动检查：
   - 首页与文章页 Header 显示当前分类；切换后进入正确分类页。
   - 中文页面只显示中文分类，链接带 `/zh/` 和 `/logs/`。
   - 分类页列表按日期倒序，标题、摘要、日期正确。
   - 键盘（Enter、方向键、Home/End、Escape、Tab）和点击外部行为正确。
   - 移动端 Header 两行不重叠，分类菜单不溢出视口。
   - View Transitions 导航后下拉仍可打开。
4. 使用 `npx @cloudflare/nimbus-docs check` 做构建后检查。
