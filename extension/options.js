"use strict";

const $ = (id) => document.getElementById(id);

/** Turns an input into a zoom field; invalid values snap back to the last one. */
function setUpZoomInput(input, value, save) {
  input.type = "number";
  input.inputMode = "numeric";
  input.min = MIN_ZOOM;
  input.step = ZOOM_STEPS[0];
  input.value = value;
  input.onchange = () => {
    const zoom = Math.round(input.valueAsNumber);
    if (isZoom(zoom)) save(zoom);
    else input.value = value;
  };
}

function percent(input) {
  const wrapper = document.createElement("span");
  wrapper.className = "percent";
  wrapper.append(input, " %");
  return wrapper;
}

function siteLine(key, zoom) {
  const host = key.slice(SITE_PREFIX.length);
  const line = document.createElement("li");
  line.className = "line";
  const name = document.createElement("span");
  name.textContent = host;
  const input = document.createElement("input");
  input.setAttribute("aria-label", t("zoomFor", host));
  setUpZoomInput(input, zoom, (next) => browser.storage.local.set({ [key]: next }));
  const remove = document.createElement("button");
  remove.type = "button";
  remove.textContent = "✕";
  remove.setAttribute("aria-label", t("removeSite", host));
  remove.addEventListener("click", () => browser.storage.local.remove(key));
  line.append(name, percent(input), remove);
  return line;
}

async function render() {
  const stored = await browser.storage.local.get(null);
  setUpZoomInput(
    $("defaultZoom"),
    isZoom(stored.defaultZoom) ? stored.defaultZoom : DEFAULTS.defaultZoom,
    (defaultZoom) => browser.storage.local.set({ defaultZoom }),
  );
  $("floatingButton").checked = stored.floatingButton === true;
  $("buttonPerSite").checked = stored.buttonPerSite === true;
  for (const line of document.querySelectorAll(".button-option")) {
    line.hidden = stored.floatingButton !== true;
  }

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
for (const name of ["floatingButton", "buttonPerSite"]) {
  $(name).addEventListener("change", (event) =>
    browser.storage.local.set({ [name]: event.target.checked }),
  );
}
$("resetPosition").addEventListener("click", async () => {
  const names = Object.keys(await browser.storage.local.get(null));
  await browser.storage.local.remove(
    names.filter((name) => name === "buttonPosition" || name.startsWith(BUTTON_PREFIX)),
  );
});
browser.storage.onChanged.addListener(render);
render();
