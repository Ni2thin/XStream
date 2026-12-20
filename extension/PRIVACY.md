# XStream extension privacy policy

This policy covers the XStream Chrome extension. The [XStream website has its own privacy policy](https://xstream-v1.vercel.app/privacy.html).

## Post links

When you click the extension’s toolbar action, XStream reads the current tab’s URL on supported X and Twitter domains. Its site permission lets it use the destination URL during navigation, before the post finishes loading. For a supported public post, the extension removes tracking parameters and fills in the link in the side panel. The link may contain a public account handle and post ID. The extension keeps the selected link and results in memory and does not create a separate browsing history.

Opening the panel makes a health check to the XStream API to start the downloader. The health check does not include a post link. Selecting **Find video** sends the public post link to the API. Preview and download requests also include the information needed to deliver the selected media, such as the source URL, clip, quality, or chosen MP4 filename. The extension applies your chosen MP3 filename in Chrome. Chrome can retain a record of files you download.

**Open full site** opens the website in a new browser tab. When the panel has a valid post link, the link is included in the new tab’s address fragment. Chrome may retain this address in its browsing history.

## Services and data use

Render hosts the API and processes requests and the associated network information. The API uses IP addresses in memory to enforce request limits. Application request logs record operational details such as response status, elapsed time, and size, and omit submitted URLs and filenames. Temporary files used for MP3 conversion are cleaned up after delivery or failure. X and its media hosts receive requests to retrieve the public posts, thumbnails, and media you choose. Vercel hosts the full website.

XStream uses data from Chrome APIs to deliver the requested previews and downloads. XStream does not sell that data or use it for advertising or credit decisions. XStream handles data from Chrome APIs in accordance with the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/policies#protecting-user-privacy), including its Limited Use requirements.

## Contact

Send privacy questions through the [XStream issue tracker](https://github.com/Ni2thin/XStream/issues). Leave personal information out of public reports.
