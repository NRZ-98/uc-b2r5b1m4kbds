# Us Clock (v1)

Static web app. No build step. Upload these files as-is to any static host.

Files: index.html, sw.js, manifest.webmanifest, icon-192.png, icon-512.png, icon-maskable-512.png, apple-touch-icon.png

## Host on GitHub Pages
1. Create a new repo with a random name (e.g. `uc-` + 10 random letters/digits). Don't use names, places or dates.
2. Put these files in the repo root and push to `main`.
3. Settings → Pages → Deploy from branch → `main` / root.
4. The site is `https://<user>.github.io/<random-name>/`.

Note: free GitHub Pages sites are public even from a private repo. The page has noindex and holds only first names and cities.

## On the iPhone
Open the link in Safari → Share → Add to Home Screen (keep "Open as Web App" on). Open the icon once while online; after that it works offline.

## Share my setup
Settings → Share my setup sends a link with the settings in the part after `#`. That part never reaches the server. Opening it on the other phone loads the setup and flips "Viewing as".

When you change sw.js or index.html later, bump `CACHE` in sw.js (usclock-v1 → v2) so phones pick up the update.
