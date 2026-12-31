"use strict";

const $ = (id) => document.getElementById(id);

function fillZoomSelect(select, value) {
  const steps = [...new Set([...ZOOM_STEPS, value])].sort((a, b) => a - b);
  select.replaceChildren(...steps.map((s) => new Option(`${s} %`, s, false, s === value)));
}

function siteLine(key, zoom) {
  const host = key.slice(SITE_PREFIX.length);
  const line = document.createElement("li");
  line.className = "line";
  const name = document.createElement("span");
  name.textContent = host;
  const select = document.createElement("select");
  select.setAttribute("aria-label", t("zoomFor", host));
  fillZoomSelect(select, zoom);
  select.addEventListener("change", () =>
    browser.storage.local.set({ [key]: Number(select.value) }),
  );
  const remove = document.createElement("button");
  remove.type = "button";
  remove.textContent = "✕";
  remove.setAttribute("aria-label", t("removeSite", host));
  remove.addEventListener("click", () => browser.storage.local.remove(key));
  line.append(name, select, remove);
  return line;
}

async function render() {
  const stored = await browser.storage.local.get(null);
  fillZoomSelect(
    $("defaultZoom"),
    isZoom(stored.defaultZoom) ? stored.defaultZoom : DEFAULTS.defaultZoom,
  );
  $("floatingButton").checked = stored.floatingButton === true;

  const sites = Object.entries(stored)
    .filter(([key, zoom]) => key.startsWith(SITE_PREFIX) && isZoom(zoom))
    .sort(([a], [b]) => a.localeCompare(b));
  $("sites").replaceChildren(...sites.map(([key, zoom]) => siteLine(key, zoom)));
  $("sites").hidden = sites.length === 0;
  $("empty").hidden = sites.length > 0;
}

document.documentElement.lang = browser.i18n.getUILanguage();
document.title = t("name");
for (const node of document.querySelectorAll("[data-i18n]")) {
  node.textContent = t(node.dataset.i18n);
}
$("blocked").hidden = location.search !== "?blocked";
$("defaultZoom").addEventListener("change", (event) =>
  browser.storage.local.set({ defaultZoom: Number(event.target.value) }),
);
$("floatingButton").addEventListener("change", (event) =>
  browser.storage.local.set({ floatingButton: event.target.checked }),
);
browser.storage.onChanged.addListener(render);
render();
