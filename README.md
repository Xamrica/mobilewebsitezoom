<img src="extension/icons/icon.svg" width="64" height="64" alt="">

# Page Zoom

Firefox for Android add-on that sets the zoom level per website and remembers it,
just like on desktop.

<a href="https://addons.mozilla.org/de/firefox/addon/mobile-page-zoom/"><img src="assets/get-the-addon.svg" height="60" alt="Get the add-on for Firefox"></a>

*(approval pending)*

## Install from file

Until the store listing is approved, install the signed `.xpi` manually:

1. Download the `.xpi` from the [latest release](https://github.com/Xamrica/mobilewebsitezoom/releases/latest).
2. In Firefox, open **⋮ → Settings → About Firefox** and tap the logo five times. This unlocks
   Firefox's hidden debug menu, which adds the option to install add-ons from a file.
3. Go back to **Settings**, tap **Install extension from file** and pick the `.xpi`.

Requires Firefox for Android 142 or later.

## Usage

Open **⋮ → Extensions → Page Zoom** to show the overlay. Change the zoom in steps of 5 or
50 % and tap the percentage to reset it. The sliders icon opens the settings: default zoom,
saved websites and an optional floating button that you can drag anywhere.

## Build

```sh
python3 build.py
```

This creates `dist/page-zoom-<version>.xpi`.

## License

[AGPL-3.0](LICENSE)
