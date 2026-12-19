# Wickstorm

A trading simulator with play money. The prices are made up and everyone sees the same ones. It runs at https://wickstorm.vercel.app.

- `site/` is the website: the download page, the trading app in `site/app/`, and server functions in `site/api/`. There is no build step.
- `desktop/` is the desktop app for Windows, Mac and Linux: an Electron window around the trading app.
- `app.test.js` tests the market, the accounts and the download list. Run it with `node --test`.

## Run it

Deploy `site/` with Vercel and set DATABASE_URL to a Neon Postgres connection string in the server environment. Use a separate development database for testing. The sign-in API requires HTTPS and the same origin. Run `npm ci` and `npm test` in `tests/` for the offline account tests. For the desktop app, run `npm ci` and `npm start` in `desktop/`.

## Release a new version

1. Raise `version` in `desktop/package.json` (and run `npm install` there, so the lock file follows).
2. Commit, then push a tag with the same number, such as `v1.0.1`.
3. GitHub Actions builds and starts the app on Windows, Mac and Linux, and makes a draft release.
4. Check the draft and publish it. The download page and the installed apps pick it up by themselves.

On Windows, build in a folder with a short path. The installer tool can't handle very long ones.

## First deployment

Keep both domains on the existing Vercel project and deploy only site/. Set WICKSTORM_REPO in Vercel to the public GitHub owner/name and redeploy once the release repository exists. Without that variable or a published asset, the website displays Coming soon. No access token is needed.

The desktop app needs the production /app/ route. The smoke test serves the checked-out trading app in an isolated test session to work before deployment. Verify the production URL before publishing installers.

Run the workflow manually to inspect all three platforms before tagging. Keep the repository stable because release builds use it for updates. Windows and Linux release builds use electron-updater. Local builds without a feed do not update. The Mac build notifies users of new downloads. The trading interface updates from the site on all platforms.
