---
title: Save web pages with Lode Web Clipper
description: Save web pages and selected passages as Markdown notes, and keep PDFs and marked-up screenshots as Lode project attachments.
sidebar:
  label: Lode Web Clipper
---

Lode Web Clipper is a browser extension that turns web pages into editable Markdown drafts. Save a draft in your [Lode project folder](../start/projects.md) to open, edit, link, and search it like any other note. No Lode plugin, account, or Sync subscription is required.

## Install from a browser store

<!-- Firefox icon © Mozilla. Licensed under MPL 2.0 (https://mozilla.org/MPL/2.0/). -->

- [![](../../../assets/firefox.png) Firefox Add-ons](https://addons.mozilla.org/addon/lode-web-clipper/)
- [Chrome Web Store](https://chromewebstore.google.com/detail/lode-web-clipper/cnabdafhljmbbknampjiiefcipiejmng)

## Install from GitHub

For a manual installation, download the ZIP for your browser from [GitHub Releases](https://github.com/lode-notes/lode-web-clipper/releases/latest).

| Browser | Manual installation |
| --- | --- |
| Chrome | Unzip the Chrome package. Open `chrome://extensions`, turn on **Developer mode**, then choose **Load unpacked** and select the folder containing `manifest.json`. |
| Edge | Unzip the Edge package. Open `edge://extensions`, turn on **Developer mode**, then choose **Load unpacked** and select the folder containing `manifest.json`. |
| Firefox 140+ on desktop | Open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on**, and select the Firefox ZIP. Repeat this after restarting Firefox. |
| Safari on macOS (beta) | The GitHub build is unsigned and untested. Follow [Apple’s temporary installation instructions](https://developer.apple.com/documentation/safariservices/running-your-safari-web-extension#Temporarily-install-a-web-extension-folder-in-macOS-Safari) where available, or [package the extension with Xcode](https://developer.apple.com/documentation/safariservices/packaging-a-web-extension-for-safari). |

## Save a clip in Lode

1. Open a local project in Lode Desktop. If you need to find it on disk, run **Open project folder** from the command palette.
2. Open a web page and click **Lode Web Clipper** in your browser. Choose **Article**, **Selection** (select text on the page first), or **Link only**. Use **Highlights only** for quotes you previously highlighted with the extension.
3. Review the filename and Markdown in the popup. Click **Save to Lode Notes…** and choose the same project folder in the browser’s save dialog. If the draft specifies a **Project subfolder**, select that subfolder in the dialog.
4. Return to Lode and open the new note when it appears in **Files**. If it is missing, check where your browser saved the `.md` file.

If the browser downloads the note without opening a save dialog, as on Safari or Firefox for Android, move the `.md` file into the project folder yourself. **Download .md** also lets you keep a standalone copy.

Web Clipper 0.2.0 adds full-page capture, section picking, folder and tag suggestions, PDF saving, screenshot markup, and video captions.

## Capture full pages and multiple sections

- **Full page** converts the page’s loaded content to Markdown. To omit site headers, navigation, and footers outside the main content, open **Settings → Capture and attachments** in the clipper.
- **Pick sections** opens a toolbar on the page. Select a passage and choose **Add selection** for each part you want to keep. Choose **Done**, reopen the clipper, and choose **Clip sections** to create a draft with the passages in the order you picked them.
- **Suggested folders** and **Suggested tags** appear in drafts as you save or export clips. Choose a suggestion to apply it. The clipper favors previous saves from the same site. You can turn suggestions off or clear their local history in **Settings → Capture and attachments**.

## Save PDFs and marked-up screenshots

- Open a PDF in the browser and choose **Save PDF → Load PDF from browser tab**. Allow site access when prompted. For a local file or a PDF that requires sign-in, download it in the browser first and use **Choose a PDF file**.
- Choose **Markup screenshot** to capture the visible part of the active tab. Use the pen to mark up the screenshot, then save it as a PNG. You can change the pen color and width or undo strokes before saving.

Choose an attachment folder inside your Lode project in the browser’s save dialog. Set a suggested attachment subfolder and default pen color in **Settings → Capture and attachments**. If the browser downloads the file directly, move it into your project afterward.

## Save and search video captions

Caption capture was added after Web Clipper v0.1.2. Use a newer build that includes **Captions**. Opening timestamped matches from Project Search requires [Lode 1.6.0 or later](../start/in-development.md#search-links-and-journals).

Open the clipper on a video page. If it finds captions, choose **Captions** and select a video or track if prompted. On YouTube, try opening **Show transcript** on the video page first if **Captions** is missing. The clipper saves one Markdown note with the video title, a source link, and linked timestamps.

Search for a phrase in **Project Search** and click its timestamped match to open the video in your browser. YouTube watch links and direct video files can seek to the timestamp; some other players open only the source page. Caption text stays searchable offline.

## Keep images or customize your clips

- **Images:** Choose **More save options → ZIP with images** and allow access to the image hosts when prompted. Extract the ZIP at the project root to preserve relative links. Images that couldn't be downloaded keep their original URLs.
- **Templates:** Open **Settings → Clip templates** in the extension to customize the filename, suggested folder, YAML frontmatter, and Markdown. Use **Capture options** to override the template for a page.
- **Highlights:** Choose **Highlight selection** to keep a quote on the current page. Use **Manage highlights** to remove or restore quotes, or allow automatic restoration on that site.

Page extraction and screenshot editing happen in the browser. Drafts, highlights, clip history, and clipper settings stay in local browser storage. See the [clipper privacy policy](https://lodenotes.com/privacy/#lode-web-clipper) for details.
