# Header 分类下拉与分类页 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 Header 增加 shadcn 风格的分类下拉，并提供按语言区分的分类文章列表页。

**Architecture:** 新增 `src/lib/categories.ts` 从现有 `docs` 集合聚合顶层目录；分类页由两个静态路由共用 `CategoryPage.astro`；Header 用 Astro 原生 `CategorySelect.astro` + 一个 `mount()` 客户端脚本实现菜单交互，不引入 React。

**Tech Stack:** Astro 7、TypeScript、Tailwind CSS 4、Nimbus 0.20、Pagefind（不受影响）。

## Global Constraints

- 不安装 React、Radix 或官方 shadcn/ui 依赖。
- 分类由 `src/content/docs/`（中文为 `src/content/docs/zh/`）的顶层目录决定，不新增 frontmatter 字段。
- 英文分类页 URL 为 `/category/<slug>/`，中文为 `/zh/category/<slug>/`；所有链接必须经 `localePath()` 带上 `/logs` base 和语言前缀。
- 只显示当前语言的分类；中文没有 `e-commerce`，因此不能生成 `/zh/category/e-commerce/`。
- 当前分类通过路径推导，不读取 frontmatter。
- 项目没有测试运行器；每个任务的验证是 `npm run typecheck`、`npm run build` 和对生成 HTML 的断言。
- 每个任务结束提交一次，commit message 使用 Conventional Commits。

---

## Task 1: 分类数据与路径辅助

**Files:**
- Create: `src/lib/categories.ts`
- Modify: `src/lib/i18n.ts`

**Interfaces:**
- Consumes: `loadEntries(locale)`、`getCategoryFromId(id)`（`src/lib/content.ts`）；`entryPath(locale, id)`、`localePath(locale, path)`（`src/lib/i18n.ts`）。
- Produces:
  - `interface CategoryGroup { slug: string; label: string; count: number; href: string }`
  - `interface CategoryPost { id: string; title: string; description: string; date: string; href: string }`
  - `categoryLabel(locale: Locale, slug: string): string`
  - `loadCategoryGroups(locale: Locale): Promise<CategoryGroup[]>`
  - `loadCategoryPosts(locale: Locale, slug: string): Promise<CategoryPost[]>`
  - `categoryFromPath(locale: Locale, path: string): string`
  - `localeFromPath(path: string): Locale`（在 `src/lib/i18n.ts`）

- [ ] **Step 1: 在 `src/lib/i18n.ts` 增加路径语言判断**

在 `isChineseId` 后面加入：

```ts
/** Locale of a site path with the deployment base already stripped. */
export function localeFromPath(path: string): Locale {
  const clean = path.replace(/^\/+/, "");
  return clean === "zh" || clean.startsWith("zh/") ? "zh" : "en";
}
```

- [ ] **Step 2: 新建 `src/lib/categories.ts`**

```ts
/**
 * Category navigation data shared by the header and category pages.
 *
 * A category is a top-level folder of a locale's docs tree, so the list stays
 * in sync with `src/content/docs/` without a manifest. English and Chinese
 * entries live in the same collection; `loadEntries` filters by locale first.
 */
import { getLastUpdated } from "@cloudflare/nimbus-docs/runtime";
import { getCategoryFromId, loadEntries } from "./content";
import { entryPath, localePath, type Locale } from "./i18n";

/** Display names for the folders that exist today. New folders fall back to
 * a title-cased slug, so adding content never needs a code change. */
const labels: Record<Locale, Record<string, string>> = {
  en: { cloudflare: "Cloudflare", "e-commerce": "E Commerce", kong: "Kong" },
  zh: { cloudflare: "Cloudflare", kong: "Kong" },
};

const collatorLocale = (locale: Locale) => (locale === "zh" ? "zh-CN" : "en");

export interface CategoryGroup {
  slug: string;
  label: string;
  count: number;
  href: string;
}

export interface CategoryPost {
  id: string;
  title: string;
  description: string;
  date: string;
  href: string;
}

/** A category's display name, falling back to `My Topic` for unknown slugs. */
export function categoryLabel(locale: Locale, slug: string): string {
  return (
    labels[locale][slug] ??
    slug
      .split("-")
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" ")
  );
}

/** The locale's categories with counts and links, sorted by display name. */
export async function loadCategoryGroups(locale: Locale): Promise<CategoryGroup[]> {
  const entries = await loadEntries(locale);
  const counts = new Map<string, number>();

  for (const entry of entries) {
    const slug = getCategoryFromId(entry.id);
    counts.set(slug, (counts.get(slug) ?? 0) + 1);
  }

  return [...counts.entries()]
    .map(([slug, count]) => ({
      slug,
      label: categoryLabel(locale, slug),
      count,
      href: localePath(locale, `/category/${slug}/`),
    }))
    .sort((a, b) => a.label.localeCompare(b.label, collatorLocale(locale)));
}

/**
 * Posts of one category, newest first. Header rendering only needs counts, so
 * this heavier date resolution stays on the category page.
 */
export async function loadCategoryPosts(
  locale: Locale,
  slug: string,
): Promise<CategoryPost[]> {
  const entries = (await loadEntries(locale)).filter(
    (entry) => getCategoryFromId(entry.id) === slug,
  );

  const posts = await Promise.all(
    entries.map(async (entry) => {
      const date =
        entry.data.date ??
        entry.data.lastUpdated ??
        (await getLastUpdated(entry));
      return {
        id: entry.id,
        title: entry.data.title,
        description: entry.data.description ?? "",
        date: date ? date.toISOString().slice(0, 10) : "",
        href: entryPath(locale, entry.id),
      };
    }),
  );

  return posts.sort(
    (a, b) =>
      b.date.localeCompare(a.date) ||
      a.title.localeCompare(b.title, collatorLocale(locale)),
  );
}

/**
 * The category a site path points at. `""` means "all posts".
 *
 *   /category/kong/       -> kong
 *   /zh/category/kong/    -> kong (locale zh)
 *   /kong/introduction/   -> kong
 *   /zh/kong/introduction -> kong
 */
export function categoryFromPath(locale: Locale, path: string): string {
  const clean = path.replace(/^\/+|\/+$/g, "");
  const local =
    locale === "zh" && (clean === "zh" || clean.startsWith("zh/"))
      ? clean.slice(2).replace(/^\/+/, "")
      : clean;

  if (!local) return "";

  const parts = local.split("/");
  return (parts[0] === "category" ? parts[1] : parts[0]) ?? "";
}
```

- [ ] **Step 3: 类型检查**

Run: `npm run typecheck`
Expected: PASS，无新增类型错误。

- [ ] **Step 4: 提交**

```bash
git add src/lib/i18n.ts src/lib/categories.ts
git commit -m "feat(content): add category grouping and path helpers"
```

---

## Task 2: 分类页

**Files:**
- Create: `src/components/CategoryPage.astro`
- Create: `src/pages/category/[category].astro`
- Create: `src/pages/zh/category/[category].astro`

**Interfaces:**
- Consumes: Task 1 的 `loadCategoryGroups`、`loadCategoryPosts`；`localePath(locale, path)`。
- Produces: 静态路由 `/category/<slug>/` 与 `/zh/category/<slug>/`。

- [ ] **Step 1: 新建 `src/components/CategoryPage.astro`**

```astro
---
/**
 * Editorial category index: a title, a count, and a dated list of posts.
 * Kept out of DocsLayout because it has no sidebar, TOC or prev/next.
 */
import BaseLayout from "../layouts/BaseLayout.astro";
import Header from "./Header.astro";
import Icon from "@cloudflare/nimbus-docs/components/Icon.astro";
import {
  categoryLabel,
  loadCategoryGroups,
  loadCategoryPosts,
  type CategoryPost,
} from "../lib/categories";
import { localePath, type Locale } from "../lib/i18n";

interface Props {
  locale: Locale;
  category: string;
}

const { locale, category } = Astro.props;
const homeHref = localePath(locale, "/");
const groups = await loadCategoryGroups(locale);
const group = groups.find((item) => item.slug === category);

const copy =
  locale === "zh"
    ? {
        label: "分类",
        all: "全部文章",
        posts: (count: number) => `${count} 篇文章`,
        notFound: "找不到这个分类。",
      }
    : {
        label: "Category",
        all: "All posts",
        posts: (count: number) => `${count} ${count === 1 ? "post" : "posts"}`,
        notFound: "Category not found.",
      };

// Only valid slugs are generated at build time; this protects the dev server
// (and a stale bookmark) from rendering a misleading empty page as 200.
if (!group) Astro.response.status = 404;

const posts: CategoryPost[] = group
  ? await loadCategoryPosts(locale, category)
  : [];

const dateFormatter = new Intl.DateTimeFormat(
  locale === "zh" ? "zh-CN" : "en-US",
  { year: "numeric", month: "short", day: "numeric" },
);
const formatDate = (date: string) =>
  date ? dateFormatter.format(new Date(`${date}T00:00:00Z`)) : "";
---

<BaseLayout
  title={group ? group.label : copy.notFound}
  description={group ? copy.posts(group.count) : copy.notFound}
  locale={locale === "zh" ? "zh-CN" : undefined}
  noindex={!group}
>
  <div class="flex min-h-screen flex-col">
    <Header showSidebar={false} />

    <main
      id="main-content"
      tabindex="-1"
      class="mx-auto w-full max-w-(--nb-content-max) flex-1 px-4 py-10 md:px-6 md:py-14"
    >
      <a
        href={homeHref}
        class="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground no-underline transition-colors hover:text-foreground"
      >
        <Icon name="ph:arrow-left" class="h-3.5 w-3.5" />
        {copy.all}
      </a>

      {group ? (
        <Fragment>
          <p class="mt-8 text-xs font-medium uppercase tracking-wider text-muted-foreground">
            {copy.label}
          </p>
          <h1
            class="mt-2 mb-0 text-foreground [overflow-wrap:anywhere] [text-wrap:balance]"
            style="font-size: var(--nb-h1-size); line-height: var(--nb-h1-leading); font-weight: var(--nb-h1-weight); letter-spacing: var(--nb-h1-tracking);"
          >
            {group.label}
          </h1>
          <p class="mt-2 text-sm text-muted-foreground">
            {copy.posts(group.count)}
          </p>

          <div class="mt-8 border-y border-border">
            {posts.map((post) => (
              <article class="border-b border-border last:border-b-0">
                <a
                  href={post.href}
                  class="group grid gap-1.5 py-5 no-underline sm:grid-cols-[7rem_1fr] sm:gap-6"
                >
                  <time
                    datetime={post.date || undefined}
                    class="font-mono text-xs leading-5 text-muted-foreground sm:pt-0.5"
                  >
                    {formatDate(post.date)}
                  </time>
                  <div class="min-w-0">
                    <h2 class="text-base font-medium leading-6 text-foreground transition-colors group-hover:text-brand">
                      {post.title}
                    </h2>
                    {post.description && (
                      <p class="mt-1 line-clamp-2 text-sm leading-6 text-muted-foreground">
                        {post.description}
                      </p>
                    )}
                  </div>
                </a>
              </article>
            ))}
          </div>
        </Fragment>
      ) : (
        <div class="mt-8">
          <h1 class="text-2xl font-semibold text-foreground">{copy.notFound}</h1>
          <a href={homeHref} class="mt-4 inline-flex text-sm text-brand underline">
            {copy.all}
          </a>
        </div>
      )}
    </main>
  </div>
</BaseLayout>
```

- [ ] **Step 2: 新建英文路由 `src/pages/category/[category].astro`**

```astro
---
import CategoryPage from "@/components/CategoryPage.astro";
import { loadCategoryGroups } from "@/lib/categories";

export async function getStaticPaths() {
  const categories = await loadCategoryGroups("en");
  return categories.map((category) => ({
    params: { category: category.slug },
  }));
}

const category = Astro.params.category ?? "";
---

<CategoryPage locale="en" category={category} />
```

- [ ] **Step 3: 新建中文路由 `src/pages/zh/category/[category].astro`**

```astro
---
import CategoryPage from "@/components/CategoryPage.astro";
import { loadCategoryGroups } from "@/lib/categories";

export async function getStaticPaths() {
  const categories = await loadCategoryGroups("zh");
  return categories.map((category) => ({
    params: { category: category.slug },
  }));
}

const category = Astro.params.category ?? "";
---

<CategoryPage locale="zh" category={category} />
```

- [ ] **Step 4: 类型检查并构建**

Run: `npm run typecheck`
Expected: PASS。

Run: `npm run build`
Expected: 构建成功；日志中出现 `/category/cloudflare/`、`/category/e-commerce/`、`/category/kong/`、`/zh/category/cloudflare/`、`/zh/category/kong/`。

- [ ] **Step 5: 断言生成的文件和链接**

Run:

```bash
test -f dist/category/cloudflare/index.html
test -f dist/category/e-commerce/index.html
test -f dist/category/kong/index.html
test -f dist/zh/category/cloudflare/index.html
test -f dist/zh/category/kong/index.html
test ! -e dist/zh/category/e-commerce/index.html
grep -q "Kong Gateway introduction" dist/category/kong/index.html
grep -q "在Docker部署Kong Gateway" dist/zh/category/kong/index.html
grep -q "/logs/zh/category/kong/" dist/zh/index.html
```

Expected: 全部命令退出码为 0。

- [ ] **Step 6: 提交**

```bash
git add src/components/CategoryPage.astro src/pages/category src/pages/zh/category
git commit -m "feat(category): add localized category index pages"
```

---

## Task 3: Header 分类下拉

**Files:**
- Create: `src/components/CategorySelect.astro`
- Create: `src/components/category-select.client.ts`
- Modify: `src/components/Header.astro`
- Modify: `src/styles/globals.css`

**Interfaces:**
- Consumes: Task 1 的 `CategoryGroup`、`loadCategoryGroups`、`categoryFromPath`；`localeFromPath`。
- Produces: Header 中桌面与移动端两个分类选择器；页面 HTML 中出现 `data-category-select` 和分类链接。

- [ ] **Step 1: 新建 `src/components/category-select.client.ts`**

```ts
/**
 * Header category menu: open/close, outside click, and keyboard focus.
 *
 * Use `mount()` so the bindings survive Astro's View Transitions. The menu
 * items are real anchors, so Enter, middle-click, and prefetch stay native.
 */
import { mount } from "@cloudflare/nimbus-docs/client";

const ITEM = "[data-category-item]";

function initCategorySelect(root: HTMLElement): () => void {
  const trigger = root.querySelector<HTMLButtonElement>("[data-category-trigger]");
  const menu = root.querySelector<HTMLElement>("[data-category-menu]");
  if (!trigger || !menu) return () => {};

  const items = Array.from(menu.querySelectorAll<HTMLElement>(ITEM));
  const activeItem = menu.querySelector<HTMLElement>('[aria-current="page"]');

  const setOpen = (open: boolean) => {
    trigger.setAttribute("aria-expanded", String(open));
    root.dataset.state = open ? "open" : "closed";
    menu.hidden = !open;
  };

  const openMenu = (focus: "first" | "last" | "active" = "active") => {
    setOpen(true);
    const target =
      focus === "first"
        ? items[0]
        : focus === "last"
          ? items[items.length - 1]
          : (activeItem ?? items[0]);
    target?.focus({ preventScroll: true });
  };

  const closeMenu = (returnFocus = false) => {
    setOpen(false);
    if (returnFocus) trigger.focus({ preventScroll: true });
  };

  const onTriggerClick = () => {
    if (trigger.getAttribute("aria-expanded") === "true") closeMenu();
    else openMenu();
  };

  const onTriggerKeydown = (event: KeyboardEvent) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      openMenu("first");
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      openMenu("last");
    }
  };

  const onMenuKeydown = (event: KeyboardEvent) => {
    const index = items.indexOf(document.activeElement as HTMLElement);

    if (event.key === "Escape") {
      event.preventDefault();
      closeMenu(true);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      items[(index + 1) % items.length]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      items[(index - 1 + items.length) % items.length]?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      items[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      items[items.length - 1]?.focus();
    } else if (event.key === "Tab") {
      closeMenu();
    }
  };

  const onPointerDown = (event: PointerEvent) => {
    if (!root.contains(event.target as Node)) closeMenu();
  };

  trigger.addEventListener("click", onTriggerClick);
  trigger.addEventListener("keydown", onTriggerKeydown);
  menu.addEventListener("keydown", onMenuKeydown);
  document.addEventListener("pointerdown", onPointerDown);

  return () => {
    trigger.removeEventListener("click", onTriggerClick);
    trigger.removeEventListener("keydown", onTriggerKeydown);
    menu.removeEventListener("keydown", onMenuKeydown);
    document.removeEventListener("pointerdown", onPointerDown);
  };
}

mount("[data-category-select]", initCategorySelect);
```

- [ ] **Step 2: 新建 `src/components/CategorySelect.astro`**

```astro
---
/**
 * shadcn-style category menu for the header.
 *
 * The options are anchors, not form values: prefetch, new-tab and no-JS
 * reading all keep working. `variant` switches between the compact desktop
 * trigger and the full-width mobile one.
 */
import Icon from "@cloudflare/nimbus-docs/components/Icon.astro";
import { cn } from "@/lib/cn";
import type { CategoryGroup } from "@/lib/categories";

interface Props {
  id: string;
  categories: CategoryGroup[];
  active: string;
  allHref: string;
  label: string;
  allLabel: string;
  variant?: "compact" | "full";
}

const {
  id,
  categories,
  active,
  allHref,
  label,
  allLabel,
  variant = "compact",
} = Astro.props;

const current = categories.find((category) => category.slug === active);
const currentLabel = current?.label ?? allLabel;
const menuId = `${id}-menu`;
const triggerId = `${id}-trigger`;
const itemClass =
  "flex items-center gap-2 rounded-sm px-2 py-1.5 text-sm text-foreground no-underline outline-none transition-colors hover:bg-accent focus-visible:bg-accent";
---

<div data-category-select data-state="closed" class="group relative">
  <button
    id={triggerId}
    type="button"
    data-category-trigger
    aria-haspopup="menu"
    aria-expanded="false"
    aria-controls={menuId}
    class={cn(
      "inline-flex items-center gap-2 rounded-md font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
      variant === "compact"
        ? "h-8 px-2.5 text-[0.8125rem]"
        : "h-9 w-full justify-between border border-border bg-card px-3 text-sm",
    )}
  >
    <span class="flex min-w-0 items-center gap-2">
      <Icon name="ph:folder-simple" class="h-4 w-4 shrink-0" />
      <span class="shrink-0 text-muted-foreground">{label}:</span>
      <span class="truncate text-foreground">{currentLabel}</span>
    </span>
    <Icon
      name="ph:caret-down"
      class="h-3 w-3 shrink-0 opacity-50 transition-transform group-data-[state=open]:rotate-180"
    />
  </button>

  <div
    id={menuId}
    data-category-menu
    role="menu"
    aria-labelledby={triggerId}
    hidden
    class={cn(
      "absolute top-full z-50 mt-1 rounded-lg border border-border bg-card p-1 shadow-lg",
      variant === "compact" ? "start-0 min-w-52" : "inset-x-0",
    )}
  >
    <a
      href={allHref}
      role="menuitem"
      data-category-item
      class={itemClass}
      aria-current={active === "" ? "page" : undefined}
    >
      <Icon
        name="ph:check"
        class={cn("h-4 w-4 shrink-0", active === "" ? "opacity-100" : "opacity-0")}
      />
      <span class="flex-1">{allLabel}</span>
    </a>

    <div class="my-1 h-px bg-border" role="none"></div>

    {categories.map((category) => (
      <a
        href={category.href}
        role="menuitem"
        data-category-item
        class={itemClass}
        aria-current={active === category.slug ? "page" : undefined}
      >
        <Icon
          name="ph:check"
          class={cn(
            "h-4 w-4 shrink-0",
            active === category.slug ? "opacity-100" : "opacity-0",
          )}
        />
        <span class="flex-1">{category.label}</span>
        <span class="text-xs tabular-nums text-muted-foreground">
          {category.count}
        </span>
      </a>
    ))}
  </div>
</div>

<script>
  import "./category-select.client";
</script>
```

- [ ] **Step 3: 修改 `src/components/Header.astro` 的 imports 和推导逻辑**

在现有 imports 后加入：

```ts
import CategorySelect from "./CategorySelect.astro";
import { categoryFromPath, loadCategoryGroups } from "../lib/categories";
import { localeFromPath, localePath, type Locale } from "../lib/i18n";
```

在 `const currentSlug = ...` 之后加入：

```ts
const locale: Locale = localeFromPath(currentSlug);
const categoryGroups = await loadCategoryGroups(locale);
const pathCategory = categoryFromPath(locale, currentSlug);
const activeCategory = categoryGroups.some(
  (category) => category.slug === pathCategory,
)
  ? pathCategory
  : "";
const categoryCopy =
  locale === "zh"
    ? { label: "分类", all: "全部文章" }
    : { label: "Category", all: "All posts" };
const allPostsHref = localePath(locale, "/");
```

- [ ] **Step 4: 在桌面 Header 左侧插入选择器**

找到：

```astro
      <slot name="brand">
        <a href={homeHref} class="flex shrink-0 items-center text-foreground transition-opacity hover:opacity-70">
          <span class="font-semibold text-sm">{config.title}</span>
        </a>
      </slot>
```

在 `</slot>` 之后、`{showSections && (` 之前插入：

```astro
      <span aria-hidden="true" class="hidden md:block h-5 w-px shrink-0 bg-border"></span>
      <div class="hidden md:block">
        <CategorySelect
          id="category-select-desktop"
          categories={categoryGroups}
          active={activeCategory}
          allHref={allPostsHref}
          label={categoryCopy.label}
          allLabel={categoryCopy.all}
          variant="compact"
        />
      </div>
```

- [ ] **Step 5: 在 Header 底部加入移动端第二行**

在 `</div>`（主 bar 的结束）之后、`{/* Phones: the tabs on a row of their own under the bar. */}` 之前插入：

```astro
  <div data-nb-category-row class="md:hidden flex items-center h-10 px-4">
    <CategorySelect
      id="category-select-mobile"
      categories={categoryGroups}
      active={activeCategory}
      allHref={allPostsHref}
      label={categoryCopy.label}
      allLabel={categoryCopy.all}
      variant="full"
    />
  </div>
```

- [ ] **Step 6: 扩展移动端 Header 高度规则**

把 `src/styles/globals.css` 末尾的：

```css
@media (max-width: 47.999rem) {
	:root:has([data-nb-header-tabs]) {
		--nb-header-height: 6rem;
	}
}
```

替换为：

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

- [ ] **Step 7: 类型检查并构建**

Run: `npm run typecheck`
Expected: PASS。

Run: `npm run build`
Expected: PASS。

- [ ] **Step 8: 断言 Header HTML**

Run:

```bash
grep -q 'data-category-select' dist/index.html
grep -q '/logs/category/cloudflare/' dist/index.html
grep -q '/logs/category/e-commerce/' dist/index.html
grep -q '/logs/category/kong/' dist/index.html
grep -q '/logs/zh/category/kong/' dist/zh/index.html
grep -q 'aria-haspopup="menu"' dist/index.html
```

Expected: 全部退出码为 0。

- [ ] **Step 9: 浏览器交互检查**

启动开发服务器（若尚未运行）：`npm run dev -- --host 127.0.0.1 --port 4321`。

在浏览器中检查：

1. 打开 `http://127.0.0.1:4321/logs/kong/introduction/`，Header 显示 `Category: Kong`。
2. 点击触发器，菜单展开；当前项带 check；链接为 `/logs/category/kong/`。
3. 选择 `E Commerce`，进入 `/logs/category/e-commerce/`，Header 显示 `Category: E Commerce`，列表 10 篇。
4. 打开 `http://127.0.0.1:4321/logs/zh/`，Header 只显示 Cloudflare 和 Kong，链接带 `/logs/zh/`。
5. 方向键、Home/End、Escape、Tab、点击外部行为符合预期。
6. 把视口缩到 375px：Header 第二行显示分类触发器，菜单不溢出，正文不被遮挡。
7. 从分类页点击文章再返回，View Transitions 后下拉仍可打开。

- [ ] **Step 10: 提交**

```bash
git add src/components/CategorySelect.astro src/components/category-select.client.ts src/components/Header.astro src/styles/globals.css
git commit -m "feat(header): add shadcn-style category select"
```

---

## Task 4: 最终审计

**Files:**
- 无新增；如检查发现问题，修改对应文件。

**Interfaces:**
- Consumes: Task 1–3 的全部产出。
- Produces: 可交付的最终状态。

- [ ] **Step 1: 干净构建**

Run:

```bash
rm -rf dist
npm run typecheck
npm run build
```

Expected: 两条命令均 PASS。

- [ ] **Step 2: 运行 Nimbus 检查**

Run: `npx @cloudflare/nimbus-docs check --json`

Expected: `status` 不为 `failed`；若有可修复项，按输出修复后重跑。

- [ ] **Step 3: 复查生成产物**

Run:

```bash
test -f dist/category/cloudflare/index.html
test -f dist/category/e-commerce/index.html
test -f dist/category/kong/index.html
test -f dist/zh/category/cloudflare/index.html
test -f dist/zh/category/kong/index.html
test ! -e dist/zh/category/e-commerce/index.html
grep -q "All posts" dist/category/kong/index.html
grep -q "全部文章" dist/zh/category/kong/index.html
```

Expected: 全部退出码为 0。

- [ ] **Step 4: 检查工作区**

Run: `git status --short`

Expected: 只包含预期的源码改动；没有 `dist/`、`node_modules/` 或临时文件。

- [ ] **Step 5: 提交（若 Task 4 有修复）**

```bash
git add -A
git commit -m "fix(category): address final review findings"
```

如果没有修复，跳过本步。

---

## Self-Review Notes

- 覆盖 spec 的每一项：数据聚合（Task 1）、分类页与 URL（Task 2）、Header 下拉与移动端（Task 3）、验证（Task 4）。
- 类型名与 signature 在 Task 1 定义，Task 2/3 使用一致：`CategoryGroup`、`CategoryPost`、`loadCategoryGroups`、`loadCategoryPosts`、`categoryFromPath`、`localeFromPath`。
- 所有步骤都有实际命令或代码，没有 TBD/TODO。
