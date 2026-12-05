# Moe WhatsApp Auto Response (v0.1.1, untested proof of concept (wa-js 4.7.1))

Sends one message to WhatsApp groups you pick, using your own logged-in WhatsApp Web tab.

## Install (Chrome or Edge, version 116+)
1. Unzip this folder.
2. Open `chrome://extensions` (Edge: `edge://extensions`) and turn on Developer mode.
3. Click Load unpacked and choose the unzipped `moe-whatsapp-auto-response` folder.
4. Open https://web.whatsapp.com, scan the QR code (first time only), and keep that tab open.
5. Click the extension icon to open the side panel.

## First run
Turn on Test mode, pick ONE group you control, send a short message, and confirm it arrives.
If the group list is empty or sending fails, reload the WhatsApp Web tab and try again,
then send me the error shown in the panel.

## Notes
- Uses the unofficial wa-js library (bundled in vendor/). WhatsApp does not sanction this;
  an account can be restricted. The queue uses a fixed pause between groups and stops on errors.
- Closing the side panel stops a running broadcast; it never resumes by itself.
- Data stays in the browser (chrome.storage.local). No network requests are made by this extension.
- Recipients: the Groups tab lists your groups; the Personal chats tab lists one-to-one chats that already exist
  in WhatsApp Web (it never creates new chats). Status, broadcast lists and channels are excluded.
- Attachments: one file per broadcast (up to 20 MB). Images and videos are sent as media with your text as the
  caption, or tick "Send as a file" to keep original quality. Other files are sent as documents.
- Wait between messages: set in the composer, while sending, or in Settings (3 to 600 seconds, fixed delay).
- Saved lists: select recipients, press "Save selection", and load them later from the dropdown.
