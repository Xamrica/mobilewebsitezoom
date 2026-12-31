<img src="extension/icons/icon.svg" width="64" height="64" alt="">

# Page Zoom

Firefox for Android add-on that sets the zoom level per website and remembers it,
just like on desktop.

<a href="https://addons.mozilla.org/de/firefox/addon/mobile-page-zoom/"><img src="assets/get-the-addon.svg" height="60" alt="Get the add-on for Firefox"></a>

## Usage

Open **⋮ → Extensions → Page Zoom** to show the overlay. Tap **−** / **+** to change the
zoom and the percentage to reset it. The sliders icon opens the settings: default zoom,
floating button and saved websites.

## Build

```sh
python3 build.py
```

This creates `dist/page-zoom-<version>.xpi`.

## License

[AGPL-3.0](LICENSE)
