import { useEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { Icon, type IconName } from "../components/Icon";
import { combo } from "../lib/keys";
import { IconButton, type ButtonSize } from "./Button";
import { Key } from "./Key";
import "./Menu.css";

export interface MenuItem {
  id: string;
  label: string;
  onSelect: () => void;
  icon?: IconName;
  /** The key that does the same without the menu, shown beside the name. It
   * works while the menu is open too. */
  keys?: string;
  /** Makes it a toggle: on or off. */
  checked?: boolean;
  disabled?: boolean;
  /** A line above it. */
  separated?: boolean;
  /** Begins a group of this name; it goes on to the next heading or line. */
  heading?: string;
}

/** Where a key moves in a menu of `n` items, or undefined if it doesn't. */
export function menuStep(key: string, at: number, n: number): number | undefined {
  if (n === 0) return undefined;
  if (key === "ArrowDown") return (at + 1) % n;
  if (key === "ArrowUp") return at <= 0 ? n - 1 : at - 1;
  if (key === "Home") return 0;
  if (key === "End") return n - 1;
  return undefined;
}

/** The items group by group. */
function inGroups(items: readonly MenuItem[]) {
  const groups: { heading?: string; separated?: boolean; items: MenuItem[] }[] = [];
  items.forEach((item, at) => {
    if (at === 0 || item.heading || item.separated) groups.push({ heading: item.heading, separated: item.separated, items: [] });
    groups[groups.length - 1].items.push(item);
  });
  return groups;
}

/**
 * A button that opens a list of actions. Arrows, Home and End move, Enter and
 * Space choose, Esc closes and gives the focus back to the button. No other
 * shortcut works while it is open.
 */
export function Menu({
  label,
  icon = "more",
  size,
  items,
  align = "end",
}: {
  /** Name of the button. */
  label: string;
  icon?: IconName;
  size?: ButtonSize;
  /** The items, or a function called only while the menu is open. */
  items: MenuItem[] | (() => MenuItem[]);
  /** The edge of the button the list lines up with. */
  align?: "start" | "end";
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [open]);

  function close() {
    trigger.current?.focus();
    setOpen(false);
  }

  return (
    <div className="ui-menu" ref={root}>
      <IconButton
        ref={trigger}
        icon={icon}
        size={size}
        label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (e.key !== "ArrowDown" || open) return;
          e.preventDefault();
          setOpen(true);
        }}
      />
      {open && (
        <MenuList
          label={label}
          items={typeof items === "function" ? items() : items}
          align={align}
          onClose={close}
          onLeave={() => setOpen(false)}
          trigger={trigger}
        />
      )}
    </div>
  );
}

function MenuList({
  label,
  items,
  align,
  onClose,
  onLeave,
  trigger,
}: {
  label: string;
  items: MenuItem[];
  align: "start" | "end";
  /** Close and give the focus back. */
  onClose: () => void;
  /** Close; the focus went elsewhere. */
  onLeave: () => void;
  trigger: RefObject<HTMLButtonElement | null>;
}) {
  const list = useRef<HTMLDivElement>(null);
  const rows = () => [...(list.current?.querySelectorAll<HTMLElement>("[role^=menuitem]") ?? [])];
  useEffect(() => {
    (rows()[0] ?? list.current)?.focus();
  }, []);

  function choose(item: MenuItem) {
    if (item.disabled) return;
    // Closed first: a window it opens gives the focus back to the button.
    onClose();
    item.onSelect();
  }

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === "Tab") return onClose(); // and the browser moves on from the button
    // Handled here whatever it is: the view behind must not take it.
    e.preventDefault();
    const at = rows().indexOf(document.activeElement as HTMLElement);
    const to = menuStep(e.key, at, items.length);
    if (to !== undefined) return rows()[to]?.focus();
    if (e.key === "Escape") return onClose();
    if (e.repeat) return;
    const item = e.key === "Enter" || e.key === " " ? items[at] : items.find((i) => i.keys === combo(e.nativeEvent));
    if (item) choose(item);
  }

  return (
    <div
      ref={list}
      className={`ui-menu__list ui-menu__list--${align}`}
      role="menu"
      aria-label={label}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      onBlur={(e) => {
        const to = e.relatedTarget as Node | null;
        // Without a target the window lost the focus, not the menu.
        if (to && to !== trigger.current && !e.currentTarget.contains(to)) onLeave();
      }}
    >
      {inGroups(items).map(({ heading, separated, items: own }) => (
        <div
          key={own[0].id}
          role={heading ? "group" : "none"}
          aria-label={heading}
          className={separated ? "ui-menu__separated" : undefined}
        >
          {heading && (
            <div className="ui-menu__heading" aria-hidden>
              {heading}
            </div>
          )}
          {own.map((item) => (
            <button
              key={item.id}
              type="button"
              role={item.checked === undefined ? "menuitem" : "menuitemcheckbox"}
              aria-checked={item.checked}
              aria-disabled={item.disabled}
              tabIndex={-1}
              className="ui-menu__item"
              onClick={() => choose(item)}
            >
              <span className="ui-menu__mark">
                {item.checked ? <Icon name="check" /> : item.icon && <Icon name={item.icon} />}
              </span>
              <span className="ui-menu__label">{item.label}</span>
              {item.keys && <Key k={item.keys} />}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
