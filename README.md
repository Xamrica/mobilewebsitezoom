<img src="extension/icons/icon.svg" width="64" height="64" alt="">

# Seitenzoom

Addon für Firefox auf Android: Zoomstufe für jede Webseite einzeln einstellen.
Firefox merkt sie sich, wie am PC.

## Bedienung

- **Menü ⋮ → Erweiterungen → Seitenzoom** blendet das Overlay über der Seite ein.
- **−** und **+** wechseln die Zoomstufe (30 bis 300 %), ein Tipp auf die Prozentzahl
  stellt den Standard wieder her.
- Das Regler-Symbol öffnet die Einstellungen: Standard-Zoom für alle Seiten,
  schwebender Zoom-Knopf und die Liste der gespeicherten Webseiten.

Gespeichert wird pro Domain, `www.` zählt nicht als eigene Domain. In privaten Tabs
wird nichts gespeichert.

## Installieren

Firefox und Fennec F-Droid nehmen nur von Mozilla signierte Addons dauerhaft an.
Die Signatur ist kostenlos und das Addon muss dafür nicht öffentlich sein:

1. `python3 build.py` erzeugt `dist/seitenzoom-<version>.xpi`.
2. Auf <https://addons.mozilla.org/developers/> anmelden, das Addon hochladen und als
   Verbreitungsweg **„On your own“** wählen. Danach die signierte `.xpi` herunterladen.
3. Die Datei aufs Handy kopieren. In Firefox unter **Einstellungen → Über Firefox**
   fünfmal auf das Logo tippen, danach in den Einstellungen
   **Erweiterung aus Datei installieren** wählen.

Für ein Update die `version` in `extension/manifest.json` erhöhen und erneut signieren.

Zum Ausprobieren ohne Signatur (nur bis zum Beenden von Firefox): in Firefox
**Externes Debugging über USB** einschalten und
`npx web-ext run -s extension -t firefox-android --adb-device <id> --firefox-apk <paket>`
starten. Das beendet ein laufendes Firefox.

## Funktionsweise

Firefox für Android bietet Addons keine Zoom-Schnittstelle (`tabs.setZoom` fehlt).
Das Addon schreibt deshalb das Viewport-Meta-Tag der Seite um. Text bricht neu um und
Media-Queries greifen, wie beim Zoom am PC. CSS `zoom` übernimmt, wo der Viewport nicht
reicht: im Desktop-Modus und wenn die Seite schmaler als 200 Pixel würde.

## Grenzen

- Addons können keinen eigenen Punkt in den Firefox-Einstellungen anlegen. Die Seite
  des Addons ist über das Overlay und die Erweiterungsverwaltung erreichbar.
- Auf Firefox-internen Seiten, addons.mozilla.org und in PDFs wirkt der Zoom nicht.
- Elemente mit fester Breite können bei starkem Zoom rechts hinausragen.
