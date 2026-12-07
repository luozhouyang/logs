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
