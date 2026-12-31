"use strict";

// Tapping the add-on in the Firefox menu toggles the overlay on the page.
browser.action.onClicked.addListener(async (tab) => {
  try {
    await browser.tabs.sendMessage(tab.id, { type: "toggle-overlay" });
  } catch {
    // Add-ons cannot run on internal Firefox pages or addons.mozilla.org.
    await browser.tabs.create({ url: browser.runtime.getURL("options.html?blocked") });
  }
});

browser.runtime.onMessage.addListener((message) => {
  if (message.type === "open-options") return browser.runtime.openOptionsPage();
});
