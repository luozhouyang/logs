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
