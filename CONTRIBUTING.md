# Contributing

Bug reports and pull requests are welcome.

## Issues

Open one at https://github.com/aaronpenne/move-completed-tasks/issues. For bugs, include the note text before and after, your Obsidian version, and the plugin version.

## Development

```sh
npm install
npm run dev     # watch build into main.js
npm test        # jest
npm run lint    # eslint
npm run build   # typecheck + production build
```

To try it in Obsidian, copy or symlink `main.js`, `manifest.json` and `styles.css` into `<vault>/.obsidian/plugins/move-completed-tasks/`, then reload the plugin.

## Pull requests

- Keep changes focused; one fix or feature per PR.
- Add or update tests in `src/*.test.ts` for behavior changes.
- `npm test`, `npm run lint` and `npm run build` must pass.
