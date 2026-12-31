"use strict";

// Gemeinsame Konstanten und Speicher-Helfer für Inhaltsskript und Einstellungen.
// Zoomstufen sind ganze Prozentwerte, dieselben wie in Firefox am PC.
const ZOOM_STEPS = [30, 50, 67, 80, 90, 100, 110, 120, 133, 150, 170, 200, 240, 300];
const SITE_PREFIX = "site:";
const DEFAULTS = { defaultZoom: 100, floatingButton: false };

const t = (key, ...args) => browser.i18n.getMessage(key, args);

/** "www.example.com" und "example.com" teilen sich eine Einstellung. */
const siteKey = (hostname) => SITE_PREFIX + hostname.toLowerCase().replace(/^www\./, "");

const isZoom = (value) =>
  Number.isFinite(value) && value >= ZOOM_STEPS[0] && value <= ZOOM_STEPS.at(-1);
