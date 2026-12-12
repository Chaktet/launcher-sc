# Signed desktop layouts (1.21.0+)

Use this route for presentation changes within the supported components. Keep login, credentials, download logic, commands and new behavior in reviewed app releases.

1. Edit servidor/ui/layout.json. Increment revision for every publication, including reverts. Use schema 1. See the target map, units, colors and labels in app/assets/js/sclive.js.
2. Run node tools/firma-ui.js with the existing distribution signing setup. This only signs local input, with a separate message prefix. Keep the signing key outside the repository.
3. Set SC_UI_PREVIEW to the absolute path of servidor/ui/current.json in a development launch. The preview checks every five seconds, accepts re-signed local edits, and leaves the production layout cache alone. Check the affected views, hover, selected and disabled states at 900×540 and larger windows. Run npm run comprueba.
4. Commit the source, signed current.json and any new PNGs under servidor/ui. Publish both branches together. Check the raw GitHub copy on main against the local signature and test one open launcher. The visible client polls every minute and on return. CDN propagation can take longer.
5. To revert globally, sign the previous source with a higher revision. Keep any referenced assets. Local clients retain two signed layouts and the bundled defaults. Critical control overflow can trigger a local revert. Visual judgment, including contrast and overlap, still requires preview.

Example input

    {
      "schema": 1, "revision": 2,
      "styles": {
        "skinTabs": {"fontSize": 15, "gap": 4},
        "play": {"face": "play", "animation": "lift"},
        "eventsTab": {"order": 2}
      },
      "labels": {"kicker": "Especial de invierno"},
      "hints": {"SC-03": "Cierra el juego antes de volver a intentarlo."},
      "off": ["motion"]
    }

Use ice, blue, play, paper or plain faces. For a replacement image use the lowercase SHA-256 of a PNG as the image value and name the file HASH.png. Up to eight images per layout, 2 MiB per file and 4096 pixels per side. Use one surface per target. Supported switches are motion, reminders, eventCard, landscapes and featured. Remove a switch in a new revision to restore it. No remote selectors, markup, scripts, links or raw styles are evaluated.

Repair always requests the signed distribution before validating files. With no online response it offers retry. Play retains its existing offline fallback. The repair worker bypasses the stat cache. After downloading it verifies the profile-specific SC-Pack.zip against the signed list, normalizes duplicate pack rows, checks game state and confirms priority before success. Missing options.txt comes from the normal profile download. Never generate partial options in the pack checker.
