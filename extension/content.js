"use strict";

// Firefox für Android kennt kein tabs.setZoom(). Stattdessen wird das
// Viewport-Meta-Tag der Seite umgeschrieben: Bei 150 % bekommt die Seite einen
// um den Faktor 1,5 schmaleren Bildschirm vorgesetzt und wird entsprechend
// vergrößert. Text bricht also neu um und Media-Queries greifen, genau wie beim
// Zoom am PC. CSS "zoom" springt ein, wo der Viewport nicht ausreicht.

const DESKTOP_WIDTH = 980; // Layoutbreite von Seiten ohne Viewport-Angabe
const MIN_LAYOUT_WIDTH = 200; // schmaler lässt Gecko den Viewport nicht werden

// Mit "Desktop-Website" (und in Firefox am PC) ignoriert Gecko das Viewport-Tag.
const viewportIsIgnored = !/Android|Mobile/.test(navigator.userAgent);

const key = siteKey(location.hostname);
const isPrivate = browser.extension.inIncognitoContext;

let settings = { ...DEFAULTS };
let siteZoom = null; // null = Standard-Zoom verwenden
let overlayOpen = false;

const currentZoom = () => siteZoom ?? settings.defaultZoom;

/* ---------- Viewport ---------- */

const originals = new Map(); // Meta-Element -> { original, written }
let ownMeta = null;
let writtenCssZoom = "";

function parseViewport(content) {
  const props = {};
  for (const [, name, value] of content.matchAll(/([\w-]+)\s*=\s*([^\s,;]+)/g)) {
    props[name.toLowerCase()] = value.toLowerCase();
  }
  return props;
}

/** Liefert den Viewport für den Zoomfaktor und den Rest, den CSS übernehmen muss. */
function scaleViewport(content, zoom) {
  const props = parseViewport(content);
  const fixedWidth = parseFloat(props.width);
  const initialScale = parseFloat(props["initial-scale"]);
  const followsDevice = props.width === "device-width" || (!props.width && initialScale > 0);

  const baseWidth = followsDevice ? window.outerWidth || screen.width : fixedWidth || DESKTOP_WIDTH;
  const factor = zoom > 1 ? Math.max(1, Math.min(zoom, baseWidth / MIN_LAYOUT_WIDTH)) : zoom;

  if (followsDevice) {
    // Ohne "width" leitet Gecko die Breite aus initial-scale ab, auch beim Drehen.
    delete props.width;
    delete props.height;
    props["initial-scale"] = (initialScale || 1) * factor;
  } else {
    props.width = Math.round(baseWidth / factor);
    if (initialScale) props["initial-scale"] = initialScale * factor;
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
    if (root.style.getPropertyValue("zoom") !== value) {
      root.style.setProperty("zoom", value, "important");
    }
  } else if (writtenCssZoom) {
    root.style.removeProperty("zoom");
  }
  writtenCssZoom = value;
}

/**
 * Viele Seiten setzen für <html> oder <body> eine Mindestbreite wie 320px. Bei
 * vergrößerter Seite ist der Bildschirm schmaler und Text ragte rechts hinaus.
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
    // Hat die Seite den Wert selbst geändert, gilt dieser als neues Original.
    if (!entry || entry.written !== meta.content) entry = { original: meta.content };
    const scaled =
      zoom === 1 ? { content: entry.original, rest: 1 } : scaleViewport(entry.original, zoom);
    entry.written = scaled.content;
    originals.set(meta, entry);
    if (meta.content !== scaled.content) meta.content = scaled.content;
    rest = scaled.rest;
  }

  // Erst wenn <body> da ist, steht fest, dass der Seite das Tag wirklich fehlt.
  if (!metas.length && document.body && (ownMeta || zoom !== 1)) {
    const scaled = scaleViewport("", zoom);
    if (!ownMeta) {
      ownMeta = document.createElement("meta");
      ownMeta.name = "viewport";
      ownMeta.content = scaled.content;
      (document.head ?? document.documentElement).append(ownMeta);
    } else if (ownMeta.content !== scaled.content) {
      // Nicht entfernen, auch bei 100 %: Gecko bemerkt nur geänderte Tags.
      ownMeta.content = scaled.content;
    }
    rest = scaled.rest;
  }
  applyCssZoom(rest);
}

/** Zoom ändern, ohne dass der gerade gelesene Absatz wegspringt. */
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

/* ---------- Speichern ---------- */

// Eigene, noch nicht zurückgemeldete Speichervorgänge. Ohne sie würde bei
// schnellem Tippen die Meldung zum vorletzten Wert den neuesten überschreiben.
const ownWrites = [];

async function setSiteZoom(zoom) {
  const next = zoom === settings.defaultZoom ? null : zoom;
  if (next === siteZoom) return;
  siteZoom = next;
  applyZoomKeepingPosition();
  if (isPrivate) return; // keine Spuren aus privaten Tabs, wie am PC
  ownWrites.push(next);
  if (next === null) await browser.storage.local.remove(key);
  else await browser.storage.local.set({ [key]: next });
}

function step(direction) {
  const zoom = currentZoom();
  const next =
    direction > 0 ? ZOOM_STEPS.find((s) => s > zoom) : ZOOM_STEPS.findLast((s) => s < zoom);
  if (next) setSiteZoom(next);
}

async function loadSettings() {
  const stored = await browser.storage.local.get([key, ...Object.keys(DEFAULTS)]);
  settings = {
    defaultZoom: isZoom(stored.defaultZoom) ? stored.defaultZoom : DEFAULTS.defaultZoom,
    floatingButton: stored.floatingButton === true,
  };
  if (!isPrivate || siteZoom === null) siteZoom = isZoom(stored[key]) ? stored[key] : null;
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
  .zoom button { flex: 1; border: 1px solid var(--line); }
  .zoom .value { flex: 1.6; font-weight: 600; font-size: 18px; font-variant-numeric: tabular-nums; }
  .fab { position: absolute; right: 10px; bottom: 25%; border-radius: 50%;
    background: var(--bg); border: 1px solid var(--line); opacity: .75;
    box-shadow: 0 2px 10px rgb(0 0 0 / .3); }
`;

const ICONS = {
  minus: "M5 12h14",
  plus: "M5 12h14M12 5v14",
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
  // Die Bedienung darf nicht zugleich die Seite darunter auslösen.
  for (const type of ["click", "pointerdown", "pointerup", "touchstart", "touchend", "mousedown", "mouseup"]) {
    host.addEventListener(type, (event) => event.stopPropagation());
  }
  const style = document.createElement("style");
  style.textContent = OVERLAY_CSS;

  const toggle = (open) => () => {
    overlayOpen = open;
    renderOverlay();
  };
  const note = el("div", "note");
  const minus = iconButton("minus", t("zoomOut"), () => step(-1));
  const plus = iconButton("plus", t("zoomIn"), () => step(1));
  const value = el("button", "value");
  value.type = "button";
  value.addEventListener("click", () => setSiteZoom(settings.defaultZoom));

  const panel = el(
    "div",
    "panel",
    el(
      "div",
      "row",
      el("div", "info", el("div", "host", key.slice(SITE_PREFIX.length)), note),
      iconButton("settings", t("settings"), () =>
        browser.runtime.sendMessage({ type: "open-options" }),
      ),
      iconButton("close", t("close"), toggle(false)),
    ),
    el("div", "row zoom", minus, value, plus),
  );
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", t("name"));
  note.setAttribute("role", "status");
  const fab = iconButton("zoom", t("name"), toggle(true), "fab");

  host.attachShadow({ mode: "closed" }).append(style, el("div", "layer", panel, fab));
  return { host, panel, fab, note, value, minus, plus };
}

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
  ui.minus.disabled = zoom <= ZOOM_STEPS[0];
  ui.plus.disabled = zoom >= ZOOM_STEPS.at(-1);
  ui.note.textContent =
    siteZoom === null ? t("noteDefault") : isPrivate ? t("notePrivate") : t("noteSaved");

  if (!ui.host.isConnected) {
    ui.host.setAttribute("popover", "manual");
    document.body.append(ui.host); // außerhalb von <body> für TalkBack unsichtbar
    ui.host.showPopover(); // oberste Ebene, über allen z-index der Seite
  }
  positionOverlay();
}

/** Hält das Overlay unabhängig von Seitenzoom und Fingerzoom gleich groß. */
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
}

/* ---------- Start ---------- */

function start() {
  // Überbleibsel einer Vorversion nach einem Addon-Update entfernen.
  document.querySelectorAll("seitenzoom-overlay").forEach((node) => node.remove());

  // Beim Laden das ganze Dokument beobachten, danach nur noch <head>.
  const observer = new MutationObserver(applyZoom);
  // Manche Seiten tauschen <body> samt Overlay aus; dann wieder einsetzen. Die
  // Obergrenze verhindert ein Tauziehen mit Seiten, die Fremdes sofort entfernen.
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
    if (event.persisted) loadSettings(); // Zurück-Taste: Seite kommt aus dem Cache
  });

  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (key in changes && ownWrites.length && (changes[key].newValue ?? null) === ownWrites[0]) {
      ownWrites.shift();
      return;
    }
    if ([key, ...Object.keys(DEFAULTS)].some((name) => name in changes)) loadSettings();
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
