"use strict";

// Firefox for Android has no tabs.setZoom(). Instead, the page's viewport meta tag
// is rewritten: at 150 % the page is given a screen that is narrower by a factor
// of 1.5 and is magnified accordingly. Text reflows and media queries apply, just
// like zooming on desktop. CSS "zoom" steps in where the viewport is not enough.

const DESKTOP_WIDTH = 980; // layout width of pages without a viewport tag
const MIN_LAYOUT_WIDTH = 200; // Gecko does not go any narrower
const MAX_SHRINK = 4; // nor does it shrink a page to less than a quarter

// Gecko ignores the viewport tag in "Desktop site" mode and in desktop Firefox.
const viewportIsIgnored = !/Android|Mobile/.test(navigator.userAgent);

const site = siteName(location.hostname);
const key = SITE_PREFIX + site;
const buttonKey = BUTTON_PREFIX + site;
const watchedKeys = [key, buttonKey, ...Object.keys(DEFAULTS)];
const isPrivate = browser.extension.inIncognitoContext;

let settings = { ...DEFAULTS };
let siteZoom = null; // null = use the default zoom
let siteButton = null; // null = use the global button position
let overlayOpen = false;

const currentZoom = () => siteZoom ?? settings.defaultZoom;

/* ---------- Viewport ---------- */

const originals = new Map(); // meta element -> { original, written }
let ownMeta = null;
let writtenCssZoom = "";
let readBackCssZoom = ""; // the same value as Gecko rounds it

function parseViewport(content) {
  const props = {};
  for (const [, name, value] of content.matchAll(/([\w-]+)\s*=\s*([^\s,;]+)/g)) {
    props[name.toLowerCase()] = value.toLowerCase();
  }
  return props;
}

/** Returns the viewport for a zoom factor and the remainder CSS has to cover. */
function scaleViewport(content, zoom) {
  const props = parseViewport(content);
  const fixedWidth = parseFloat(props.width);
  const initialScale = parseFloat(props["initial-scale"]);
  const followsDevice = props.width === "device-width" || (!props.width && initialScale > 0);

  const deviceWidth = window.outerWidth || screen.width;
  const baseWidth = followsDevice ? deviceWidth : fixedWidth || DESKTOP_WIDTH;
  const factor =
    zoom > 1
      ? Math.max(1, Math.min(zoom, baseWidth / MIN_LAYOUT_WIDTH))
      : Math.min(1, Math.max(zoom, baseWidth / (deviceWidth * MAX_SHRINK)));

  if (followsDevice) {
    // Without "width", Gecko derives it from initial-scale, also after rotation.
    delete props.width;
    delete props.height;
    props["initial-scale"] = (initialScale || 1) * factor;
  } else {
    props.width = Math.round(baseWidth / factor);
    if (initialScale) props["initial-scale"] = initialScale * factor;
    // Otherwise Gecko shrinks the page to fit wide content, undoing the zoom.
    else if (zoom > 1) props["initial-scale"] = deviceWidth / props.width;
  }
  for (const limit of ["minimum-scale", "maximum-scale"]) {
    const value = parseFloat(props[limit]);
    if (value) props[limit] = value * factor;
  }
  return {
    content: Object.entries(props)
      .map(([name, value]) => `${name}=${typeof value === "number" ? +value.toFixed(4) : value}`)
      .join(", "),
    rest: zoom / factor,
  };
}

function applyCssZoom(factor) {
  const root = document.documentElement;
  const value = Math.abs(factor - 1) < 0.005 ? "" : String(+factor.toFixed(4));
  if (value) {
    if (value !== writtenCssZoom || root.style.getPropertyValue("zoom") !== readBackCssZoom) {
      root.style.setProperty("zoom", value, "important");
      readBackCssZoom = root.style.getPropertyValue("zoom");
    }
  } else if (writtenCssZoom) {
    root.style.removeProperty("zoom");
  }
  writtenCssZoom = value;
}

/**
 * Many pages set a minimum width such as 320px on <html> or <body>. When zoomed in,
 * the screen is narrower than that and text would be cut off on the right.
 */
let minWidthLifted = false;
function liftMinWidth(lift) {
  if (!lift && !minWidthLifted) return;
  for (const node of [document.documentElement, document.body]) {
    if (!node) continue;
    if (!lift) node.style.removeProperty("min-width");
    else if (node.style.getPropertyPriority("min-width") !== "important") {
      node.style.setProperty("min-width", "0", "important");
    }
  }
  minWidthLifted = lift;
}

function applyZoom() {
  if (!document.documentElement) return;
  const zoom = currentZoom() / 100;

  if (viewportIsIgnored) {
    applyCssZoom(zoom);
    return;
  }

  liftMinWidth(zoom > 1);

  const metas = [...document.querySelectorAll('meta[name="viewport" i]')].filter(
    (meta) => meta !== ownMeta,
  );
  if (metas.length && ownMeta) {
    ownMeta.remove();
    ownMeta = null;
  }

  let rest = 1;
  for (const meta of metas) {
    let entry = originals.get(meta);
    if (!entry && zoom === 1) continue;
    // If the page changed the value itself, treat that as the new original.
    if (!entry || entry.written !== meta.content) entry = { original: meta.content };
    const scaled =
      zoom === 1 ? { content: entry.original, rest: 1 } : scaleViewport(entry.original, zoom);
    entry.written = scaled.content;
    originals.set(meta, entry);
    if (meta.content !== scaled.content) meta.content = scaled.content;
    rest = scaled.rest;
  }

  // Only once <body> exists is it certain that the page has no viewport tag.
  if (!metas.length && document.body && (ownMeta || zoom !== 1)) {
    const scaled = scaleViewport("", zoom);
    if (!ownMeta) {
      ownMeta = document.createElement("meta");
      ownMeta.name = "viewport";
      ownMeta.content = scaled.content;
      (document.head ?? document.documentElement).append(ownMeta);
    } else if (ownMeta.content !== scaled.content) {
      // Do not remove it, even at 100 %: Gecko only notices changed tags.
      ownMeta.content = scaled.content;
    }
    rest = scaled.rest;
  }
  applyCssZoom(rest);
}

/** Changes the zoom while keeping the paragraph being read in place. */
function applyZoomKeepingPosition() {
  const vv = window.visualViewport;
  const anchor =
    window.scrollY > 0
      ? document.elementFromPoint(vv.offsetLeft + vv.width / 2, vv.offsetTop + vv.height / 3)
      : null;
  const share = (rect) => (rect.top - vv.offsetTop) / vv.height;
  const before = anchor && share(anchor.getBoundingClientRect());

  applyZoom();
  renderOverlay();

  if (!anchor || anchor === document.documentElement || anchor === document.body) return;
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const delta = (share(anchor.getBoundingClientRect()) - before) * vv.height;
      if (Math.abs(delta) > 1) window.scrollBy({ top: delta, behavior: "instant" });
    }),
  );
}

/* ---------- Storage ---------- */

// Own writes whose change events are still pending. Without this, the event for an
// earlier value would overwrite the latest one when tapping quickly.
const ownWrites = [];

async function setSiteZoom(zoom) {
  const next = zoom === settings.defaultZoom ? null : zoom;
  if (next === siteZoom) return;
  siteZoom = next;
  applyZoomKeepingPosition();
  if (isPrivate) return; // leave no traces of private tabs, as on desktop
  ownWrites.push(next);
  if (next === null) await browser.storage.local.remove(key);
  else await browser.storage.local.set({ [key]: next });
}

async function saveButtonPosition(position) {
  if (!settings.buttonPerSite) {
    settings.buttonPosition = position;
    await browser.storage.local.set({ buttonPosition: position });
    return;
  }
  siteButton = position;
  if (!isPrivate) await browser.storage.local.set({ [buttonKey]: position });
}

async function loadSettings() {
  const stored = await browser.storage.local.get(watchedKeys);
  settings = {
    defaultZoom: isZoom(stored.defaultZoom) ? stored.defaultZoom : DEFAULTS.defaultZoom,
    floatingButton: stored.floatingButton === true,
    buttonPerSite: stored.buttonPerSite === true,
    buttonPosition: isPosition(stored.buttonPosition)
      ? stored.buttonPosition
      : DEFAULTS.buttonPosition,
  };
  if (!isPrivate || siteZoom === null) siteZoom = isZoom(stored[key]) ? stored[key] : null;
  if (!isPrivate || siteButton === null) {
    siteButton = isPosition(stored[buttonKey]) ? stored[buttonKey] : null;
  }
  applyZoom();
  renderOverlay();
}

/* ---------- Overlay ---------- */

const OVERLAY_CSS = `
  .layer { position: absolute; inset: 0; pointer-events: none; overflow: hidden;
    font: 16px/1.3 system-ui, sans-serif; color-scheme: light dark;
    --bg: #fff; --fg: #15141a; --muted: #5b5b66; --line: #d8d8df; --press: #e7e7ee;
    -webkit-text-size-adjust: none; text-size-adjust: none; }
  @media (prefers-color-scheme: dark) {
    .layer { --bg: #2b2a33; --fg: #fbfbfe; --muted: #b5b5c0; --line: #52525e; --press: #42414d; }
  }
  .layer > * { pointer-events: auto; }
  [hidden] { display: none !important; }
  button { all: unset; box-sizing: border-box; display: grid; place-items: center;
    min-width: 48px; height: 48px; border-radius: 12px; cursor: pointer; color: var(--fg);
    user-select: none; -moz-user-select: none; touch-action: manipulation; }
  button:active { background: var(--press); }
  button:focus-visible { outline: 2px solid #2563eb; outline-offset: -2px; }
  button:disabled { opacity: .35; }
  svg { width: 24px; height: 24px; fill: none; stroke: currentColor; stroke-width: 2;
    stroke-linecap: round; stroke-linejoin: round; }
  .panel { position: absolute; left: 12px; right: 12px; bottom: 16px; max-width: 420px;
    margin: 0 auto; box-sizing: border-box; padding: 6px 8px 8px; border-radius: 18px;
    background: var(--bg); color: var(--fg); border: 1px solid var(--line);
    box-shadow: 0 6px 24px rgb(0 0 0 / .3); }
  .row { display: flex; align-items: center; gap: 6px; }
  .info { flex: 1; min-width: 0; padding-left: 8px; }
  .host { font-weight: 600; font-size: 15px; overflow: hidden; text-overflow: ellipsis;
    white-space: nowrap; }
  .note { font-size: 13px; color: var(--muted); }
  .zoom button { flex: 1 1 0; min-width: 0; border: 1px solid var(--line);
    font-variant-numeric: tabular-nums; white-space: nowrap; }
  .zoom .value { flex: 1.5 1 0; font-weight: 600; font-size: 17px; }
  .fab { position: absolute; left: 0; top: 0; border-radius: 50%; touch-action: none;
    background: var(--bg); border: 1px solid var(--line); opacity: .75;
    box-shadow: 0 2px 10px rgb(0 0 0 / .3); }
  .fab.dragging { opacity: 1; box-shadow: 0 6px 20px rgb(0 0 0 / .45); }
`;

const ICONS = {
  close: "M6 6l12 12M18 6 6 18",
  settings: "M4 7h9M19 7h1M4 17h1M11 17h9M16 4.5v5M8 14.5v5",
  zoom: "M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13M15.5 15.5 20 20M10.5 8v5M8 10.5h5",
};

let ui = null;

function el(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

function iconButton(icon, label, onClick, className) {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  const path = document.createElementNS(NS, "path");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  path.setAttribute("d", ICONS[icon]);
  svg.append(path);
  const button = el("button", className, svg);
  button.type = "button";
  button.setAttribute("aria-label", label);
  button.addEventListener("click", onClick);
  return button;
}

function buildOverlay() {
  const host = document.createElement("seitenzoom-overlay");
  // Using the controls must not trigger the page underneath.
  const types = ["click", "contextmenu"];
  for (const action of ["down", "move", "up"]) types.push(`pointer${action}`, `mouse${action}`);
  for (const action of ["start", "move", "end"]) types.push(`touch${action}`);
  for (const type of types) {
    host.addEventListener(type, (event) => event.stopPropagation());
  }
  const style = document.createElement("style");
  style.textContent = OVERLAY_CSS;

  const toggle = (open) => () => {
    overlayOpen = open;
    renderOverlay();
  };
  const note = el("div", "note");
  const stepButton = (delta) => {
    const amount = Math.abs(delta);
    const button = el("button", "", `${delta < 0 ? "−" : "+"}${amount}`);
    button.type = "button";
    button.setAttribute("aria-label", t(delta < 0 ? "zoomOut" : "zoomIn", String(amount)));
    button.addEventListener("click", () => setSiteZoom(Math.max(MIN_ZOOM, currentZoom() + delta)));
    return button;
  };
  const minus = ZOOM_STEPS.toReversed().map((amount) => stepButton(-amount));
  const plus = ZOOM_STEPS.map((amount) => stepButton(amount));
  const value = el("button", "value");
  value.type = "button";
  value.addEventListener("click", () => setSiteZoom(settings.defaultZoom));

  const panel = el(
    "div",
    "panel",
    el(
      "div",
      "row",
      el("div", "info", el("div", "host", site), note),
      iconButton("settings", t("settings"), () =>
        browser.runtime.sendMessage({ type: "open-options" }),
      ),
      iconButton("close", t("close"), toggle(false)),
    ),
    el("div", "row zoom", ...minus, value, ...plus),
  );
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", t("name"));
  note.setAttribute("role", "status");
  const fab = iconButton("zoom", t("name"), toggle(true), "fab");
  const layer = el("div", "layer", panel, fab);
  makeDraggable(fab, layer);

  host.attachShadow({ mode: "closed" }).append(style, layer);
  return { host, layer, panel, fab, note, value, minus };
}

/* ---------- Floating button ---------- */

const BUTTON_SIZE = 48;
const BUTTON_MARGIN = 8;
const DRAG_THRESHOLD = 8; // below that it is a tap
let dragging = false;

const freeSpace = (layer) => ({
  x: Math.max(1, layer.offsetWidth - BUTTON_SIZE - 2 * BUTTON_MARGIN),
  y: Math.max(1, layer.offsetHeight - BUTTON_SIZE - 2 * BUTTON_MARGIN),
});

function placeButton({ fab, layer }, position) {
  const free = freeSpace(layer);
  fab.style.left = `${BUTTON_MARGIN + position.x * free.x}px`;
  fab.style.top = `${BUTTON_MARGIN + position.y * free.y}px`;
}

function makeDraggable(fab, layer) {
  let start = null;
  let position = null;
  let suppressClick = false;

  // Page zoom and pinch zoom scale the layer, so convert to its own pixels.
  const toLayer = (event) => {
    const rect = layer.getBoundingClientRect();
    const scale = layer.offsetWidth / rect.width;
    return { x: (event.clientX - rect.left) * scale, y: (event.clientY - rect.top) * scale };
  };
  const share = (pixels, free) => +Math.min(1, Math.max(0, pixels / free)).toFixed(4);

  fab.addEventListener("pointerdown", (event) => {
    suppressClick = false;
    if (!event.isPrimary || event.button !== 0) return;
    fab.setPointerCapture(event.pointerId);
    const point = toLayer(event);
    start = { ...point, left: fab.offsetLeft, top: fab.offsetTop };
  });
  fab.addEventListener("pointermove", (event) => {
    if (!start || !event.isPrimary) return;
    const point = toLayer(event);
    const dx = point.x - start.x;
    const dy = point.y - start.y;
    if (!dragging && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    dragging = true;
    fab.classList.add("dragging");
    const free = freeSpace(layer);
    position = {
      x: share(start.left + dx - BUTTON_MARGIN, free.x),
      y: share(start.top + dy - BUTTON_MARGIN, free.y),
    };
    placeButton({ fab, layer }, position);
  });
  const finish = (save) => (event) => {
    if (!event.isPrimary) return;
    if (dragging && save) {
      suppressClick = true;
      saveButtonPosition(position);
    }
    start = null;
    dragging = false;
    fab.classList.remove("dragging");
    positionOverlay();
  };
  fab.addEventListener("pointerup", finish(true));
  fab.addEventListener("pointercancel", finish(false));
  fab.addEventListener("contextmenu", (event) => event.preventDefault());
  // Runs before the button's own click handler, which would open the panel.
  layer.addEventListener(
    "click",
    (event) => {
      if (suppressClick) event.stopPropagation();
      suppressClick = false;
    },
    { capture: true },
  );
}

/* ---------- Rendering ---------- */

function renderOverlay() {
  const visible = overlayOpen || settings.floatingButton;
  if (!visible || !document.body) {
    ui?.host.remove();
    return;
  }
  ui ??= buildOverlay();

  const zoom = currentZoom();
  ui.panel.hidden = !overlayOpen;
  ui.fab.hidden = overlayOpen;
  ui.value.textContent = `${zoom} %`;
  ui.value.setAttribute("aria-label", t("resetTo", String(zoom), String(settings.defaultZoom)));
  for (const button of ui.minus) button.disabled = zoom <= MIN_ZOOM;
  ui.note.textContent =
    siteZoom === null ? t("noteDefault") : isPrivate ? t("notePrivate") : t("noteSaved");

  if (!ui.host.isConnected) {
    ui.host.setAttribute("popover", "manual");
    document.body.append(ui.host); // outside <body> it is invisible to TalkBack
    ui.host.showPopover(); // top layer, above any z-index on the page
  }
  positionOverlay();
}

/** Keeps the overlay the same size regardless of page zoom and pinch zoom. */
function positionOverlay() {
  if (!ui?.host.isConnected) return;
  const vv = window.visualViewport;
  const cssZoom = ui.host.parentElement.currentCSSZoom || 1;
  const style = {
    all: "initial",
    display: "block",
    position: "fixed",
    inset: "0 auto auto 0",
    margin: "0",
    padding: "0",
    border: "0",
    background: "transparent",
    overflow: "visible",
    "pointer-events": "none",
    "max-width": "none",
    "max-height": "none",
    "z-index": "2147483647",
    zoom: String(1 / cssZoom),
    width: `${vv.width * vv.scale}px`,
    height: `${vv.height * vv.scale}px`,
    "transform-origin": "0 0",
    transform: `translate(${vv.offsetLeft}px, ${vv.offsetTop}px) scale(${1 / vv.scale})`,
  };
  for (const [name, value] of Object.entries(style)) {
    ui.host.style.setProperty(name, value, "important");
  }
  if (!dragging) {
    placeButton(ui, (settings.buttonPerSite && siteButton) || settings.buttonPosition);
  }
}

/* ---------- Start ---------- */

function start() {
  // Remove leftovers of a previous version after an add-on update.
  document.querySelectorAll("seitenzoom-overlay").forEach((node) => node.remove());

  // Observe the whole document while loading, afterwards only <head>.
  const observer = new MutationObserver(applyZoom);
  // Some pages replace <body> including the overlay; put it back then. The limit
  // prevents a tug-of-war with pages that remove foreign elements right away.
  let reinserts = 0;
  const bodyObserver = new MutationObserver(() => {
    if (!(overlayOpen || settings.floatingButton) || ui?.host.isConnected) return;
    if (reinserts++ < 20) renderOverlay();
    watchBody();
  });
  const watchBody = () => {
    bodyObserver.disconnect();
    bodyObserver.observe(document.documentElement, { childList: true });
    if (document.body) bodyObserver.observe(document.body, { childList: true });
  };
  const watchHead = () => {
    observer.disconnect();
    watchBody();
    const attributes = { attributes: true, subtree: true };
    if (document.head) {
      observer.observe(document.head, {
        ...attributes,
        childList: true,
        attributeFilter: ["content", "name"],
      });
    }
    observer.observe(document.documentElement, { attributeFilter: ["style"] });
    applyZoom();
    renderOverlay();
  };
  if (document.readyState === "loading") {
    observer.observe(document, { childList: true, subtree: true });
    document.addEventListener("DOMContentLoaded", watchHead, { once: true });
  } else {
    watchHead();
  }

  window.addEventListener("resize", () => {
    applyZoom();
    positionOverlay();
  });
  window.visualViewport.addEventListener("resize", positionOverlay);
  window.visualViewport.addEventListener("scroll", positionOverlay);
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) loadSettings(); // back button: page comes from the cache
  });

  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (key in changes && ownWrites.length && (changes[key].newValue ?? null) === ownWrites[0]) {
      ownWrites.shift();
      return;
    }
    if (watchedKeys.some((name) => name in changes)) loadSettings();
  });
  browser.runtime.onMessage.addListener((message) => {
    if (message.type !== "toggle-overlay") return;
    overlayOpen = !overlayOpen;
    renderOverlay();
    return Promise.resolve(true);
  });

  loadSettings();
}

if (document.contentType === "text/html" || document.contentType === "application/xhtml+xml") {
  start();
}
