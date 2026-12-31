"use strict";

// Constants and storage helpers shared by the content script and the settings page.
// Zoom levels are whole percentages. There is no upper limit.
const MIN_ZOOM = 5; // a page at 0 % would be gone
const ZOOM_STEPS = [5, 50];
const SITE_PREFIX = "site:";
const BUTTON_PREFIX = "button:"; // position of the floating button on one site

// buttonPosition: share of the free space from the left and top edge (0 to 1), so
// that it still fits after rotating the screen.
const DEFAULTS = {
  defaultZoom: 100,
  floatingButton: false,
  buttonPerSite: false,
  buttonPosition: { x: 1, y: 0.75 },
};

const t = (key, ...args) => browser.i18n.getMessage(key, args);

/** "www.example.com" and "example.com" share their settings. */
const siteName = (hostname) => hostname.toLowerCase().replace(/^www\./, "");

const isZoom = (value) => Number.isFinite(value) && value >= MIN_ZOOM;

const isPosition = (value) =>
  [value?.x, value?.y].every((share) => Number.isFinite(share) && share >= 0 && share <= 1);
