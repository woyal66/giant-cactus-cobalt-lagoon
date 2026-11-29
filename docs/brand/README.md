# App icon

`app-icon.svg` is the master: a classic anchor inside the dashed swing circle, with a small boat on
the circle, on a deep-water gradient. `app-icon-android-foreground.svg` is the same design scaled
for Android's adaptive-icon safe zone (the gradient is `assets/icon-background.png`).
`favicon.svg` (also `public/favicon.svg` and `site/favicon.svg`) drops the circle so the anchor stays
clear at 16–32 px.

To change the icon: edit the SVGs, export 1024 px PNGs to `assets/icon-only.png`,
`assets/icon-foreground.png` (transparent) and `assets/icon-background.png`, then `npm run assets`.
Web: `public/apple-touch-icon.png` (180), `public/icon-192.png`, `public/icon-512.png`
(`public/manifest.webmanifest`); Play listing: `store/google-play/icon-512.png`.
