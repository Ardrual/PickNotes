# 🎸 PickNotes

A simple, offline-first PWA for songwriting with inline chord notation.

## Features

- **Natural text editing** — Type lyrics freely, press Enter for new lines
- **Inline chord notation** — Use `[Am]lyrics [G]here` syntax
- **Smart rendering** — Chords appear above lyrics when you move to another line
- **Capo support** — See transposed chord shapes (0-12)
- **Transpose** — Shift all chords up or down
- **Offline-first** — Works without internet after first load
- **Export/Import** — Sync songs as JSON files across devices
- **Mobile-friendly** — Responsive design works on any screen size

## Usage

1. Create a new song
2. Type lyrics with chords inline: `[Am]Amazing [G]grace`
3. Press Enter for new lines
4. Move cursor away from a line to see chords rendered above
5. Use Capo/Transpose controls to adjust chords

## Deployment

### Local Development

```bash
cd songwriting-app
python3 -m http.server 8000
# Open http://localhost:8000
```

### GitHub Pages

```bash
git init
git add .
git commit -m "Initial commit"
gh repo create picknotes --public --push
# Enable Pages in Settings → Pages → Deploy from main branch
```

Your app will be live at `https://[username].github.io/picknotes/`

## Tech Stack

- Pure HTML/CSS/JavaScript (no build step)
- IndexedDB for local storage
- Service Worker for offline support
- PWA manifest for installability

## License

MIT
