# Chrome Web Store Publishing

This repository packages and publishes the extension with GitHub Actions.

## One-time setup

1. Register and configure the extension in the [Chrome Web Store Developer Dashboard](https://chrome.google.com/webstore/devconsole).
2. Create a Google Cloud OAuth 2.0 client for a desktop application.
3. Enable the Chrome Web Store API for the Google Cloud project.
4. Use the OAuth consent flow to obtain a refresh token with the
   `https://www.googleapis.com/auth/chromewebstore` scope.
5. Add these GitHub Actions repository secrets:

   | Secret | Value |
   |---|---|
   | `CHROME_EXTENSION_ID` | The 32-character extension ID |
   | `CHROME_CLIENT_ID` | OAuth 2.0 desktop client ID |
   | `CHROME_CLIENT_SECRET` | OAuth 2.0 desktop client secret |
   | `CHROME_REFRESH_TOKEN` | OAuth refresh token |

The store listing, privacy policy, screenshots, and reviewer notes must be configured separately in the
Developer Dashboard. Chrome may require a review and can reject or delay publication.

## Publish from a version tag

1. Update `manifest.json` to the intended three-part version, for example `0.3.0`.
2. Commit and push the change.
3. Create and push a matching tag:

   ```powershell
   git tag v0.3.0
   git push origin v0.3.0
   ```

The workflow validates the tag against `manifest.json`, packages runtime files, creates or updates the
GitHub release, uploads the ZIP as a workflow artifact, and submits the package to the Chrome Web Store.

Publishing only succeeds when all four GitHub secrets are present and the OAuth credentials remain valid.

## Publish manually

Open **Actions > Package and publish Chrome extension**, choose **Run workflow**, and enable
**Publish to the Chrome Web Store**. Manual runs package the current branch. A manual run that does not
enable publishing still produces a downloadable ZIP artifact.

## Publish from a GitHub release

Publishing a GitHub Release for a repository tag runs the workflow and submits the tagged package. The
tag must match `manifest.json` for tag-push releases.

## Local validation and package check

```powershell
node scripts/validate-extension.mjs
```

Create the same runtime ZIP manually with a tool that supports ZIP archives. The package must contain
`manifest.json` at the ZIP root, plus `src`, `panel`, `vendor`, and `icons`.
