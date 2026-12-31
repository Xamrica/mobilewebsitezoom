"use strict";

// Tippen auf das Addon im Firefox-Menü blendet das Overlay auf der Seite ein.
browser.action.onClicked.addListener(async (tab) => {
  try {
    await browser.tabs.sendMessage(tab.id, { type: "toggle-overlay" });
  } catch {
    // Auf Firefox-internen Seiten und addons.mozilla.org laufen keine Addons.
    await browser.tabs.create({ url: browser.runtime.getURL("options.html?blocked") });
  }
});

browser.runtime.onMessage.addListener((message) => {
  if (message.type === "open-options") return browser.runtime.openOptionsPage();
});
