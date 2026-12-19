# Moe WhatsApp Auto Response (v0.2.0)

Sends one message (and optionally one file) to the WhatsApp groups and chats you pick, using your own
logged-in WhatsApp Web tab. Uses the unofficial wa-js library (bundled in vendor/, currently 4.8.6).
WhatsApp does not sanction this; accounts can be restricted. Keep delays conservative.

## Install (Chrome or Edge 116+)
1. Unzip. Open `chrome://extensions` (Edge: `edge://extensions`), turn on Developer mode.
2. Load unpacked, choose this folder. Open https://web.whatsapp.com, scan the QR once, keep the tab open.
3. Click the extension icon to open the side panel. First run: Test mode, one chat you control.

## When it stops working after a WhatsApp update
WhatsApp changes its internals every few weeks, which can break wa-js. The extension now protects you:
- A compatibility check runs on connect and before every send. If it fails, sending is turned off.
- If a send breaks mid-broadcast, it pauses at the FIRST failure and leaves everyone else untouched.
- History > "Retry unsent" reloads the recipients that did not get the message (your draft text is kept).

To fix it: run `update-wa-js.bat` (or `node update-wa-js.mjs`) in this folder. It downloads the newest wa-js from
npm, verifies its integrity hash and replaces vendor/wppconnect-wa.js (Node 18+ required). Then press Reload on the
extension in `chrome://extensions`, reload the WhatsApp Web tab, and run Settings > Compatibility > Run check.
If the newest wa-js is already installed, wait for the library team to publish a fix (usually a day or two).

## Notes
- The only network request the extension makes is the optional update check to registry.npmjs.org.
- Attachments: one file per broadcast (max 20 MB). Closing the side panel stops a running broadcast; it never resumes by itself.
- Data stays in the browser (chrome.storage.local).

## Publishing

See [Chrome Web Store publishing](./README-chrome-web-store-publishing.md) for GitHub Actions setup,
OAuth secrets, tagged releases, and manual publication.
