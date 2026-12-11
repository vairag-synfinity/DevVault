# DevVault — Project Password Manager (v0.7.0)

An unpacked Chrome Manifest V3 extension for development accounts that share the same URL, on localhost or a remote development host. No npm install, build, server, or cloud account required for local use. Optional Chrome Sync uses Chrome’s account infrastructure.

## Installation
1. Extract the ZIP to a permanent folder.
2. Open `chrome://extensions` in Chrome (or `edge://extensions` in Edge).
3. Enable Developer mode, choose **Load unpacked**, and select the extracted `devvault-extension` folder containing `manifest.json`.
4. Pin DevVault in the browser toolbar. Open its popup and create a unique master password of 12+ characters. Do not reuse a site's password. The master password cannot be recovered.
5. Reload any already-open login tabs. For initial testing, disable competing browser/password-manager autofill if it covers the DevVault suggestions.

## How to use
- With the vault unlocked, type a username and password into a conventional login form and sign in normally. Choose **Save** in the DevVault prompt only if the login is correct. Choose **Not now** to discard the request.
- On subsequent visits to the same host with the same page title, click a username or password field; choose an account from DevVault's suggestions. The port and the login path may differ. It fills the fields but never submits the form.
- The toolbar's **Current site** view lists accounts matching the current host and page title; **All logins** supports search, editing, deletion and selecting accounts for sharing. Use **+ Add** to manually create an account. Changing a saved password and signing in offers **Update**.
- Lock manually in the toolbar. It also locks after a period without explicit vault activity — 15 minutes by default, selectable from 1 minute to 4 hours in **Settings → Auto-lock** — and whenever the browser session ends. Opening the popup, filling a login or saving one resets the countdown; merely browsing a login page does not. If the vault is locked when you sign in, DevVault says so on the page and holds the captured login in memory for 2 minutes: unlock within that window and the save prompt appears by itself, with nothing written to disk until you choose Save. Locking manually discards anything held.

## Project identification
Matching uses **scheme + hostname + normalized document.title**. The port, the pathname, query parameters and URL fragments are all ignored, so one project is one entry no matter which port the dev server picked or which path the login form lives on: a credential saved at `http://localhost:3000/login` is offered at `http://localhost:3020/auth/sign-in` when the page title is the same. Titles are case-insensitive and whitespace-normalized.

The page title is therefore what distinguishes one project from another. Use distinct, stable titles such as `Project One — Login` and `Project Two — Login`. Two projects sharing a title on the same hostname cannot be told apart and will share credentials. An unstable or dynamic title requires a separate save.

**One project on several hosts.** The same project running on localhost and on a remote development server has a different hostname in each place, so by default it needs a separate entry per host. To use one credential in both, open the DevVault popup on the second site: **Current site** offers **Use here** for any login with the same page title saved elsewhere, which links that host to the existing entry. Linked hosts are listed in the login's editor and can be unlinked there; the host the login was first saved on cannot be removed. Links are per login and explicit — an unlinked host never matches, so this does not widen matching for anything else — and they survive backup, import and sharing.

Scheme and hostname remain hard boundaries, which is what limits the damage of a title collision. `localhost` and `127.0.0.1` are distinct hosts; `http` and `https` are distinct schemes. A credential saved on localhost is never offered to a remote site, and a credential saved on a remote site is never offered to another host. Within one hostname, however, titles are website-controlled and not cryptographic identities: a page that can set its own title can present itself as any project on that same host.

## Scope and security
- **HTTP and HTTPS are both supported, on any host.** Other schemes are rejected, because `file:`, `chrome:`, `data:` and `blob:` pages have no usable origin to identify a project by. The extension runs in top-level pages only. The browser will ask for access to all sites so automatic detection can work; restrict site access in extension settings if you only need specific development hosts.
- **Plain HTTP is insecure by nature.** On an `http://` page other than localhost, anything DevVault fills, and anything you type and save, crosses the network readable by anyone on the path, and an attacker who can spoof DNS or the network can serve a fake `http://` page to collect it. DevVault shows a warning on the suggestion panel, the save prompt and the popup's Current site view for such pages, but it cannot make them safe. Credentials saved over HTTPS are never offered on the `http://` version of the same host, so a spoofed plaintext page cannot harvest them. Use disposable development credentials on plain-HTTP hosts, and prefer HTTPS or an SSH tunnel to localhost for anything that matters.
- AES-256-GCM encrypted local vault with random IVs and PBKDF2-SHA256 (600,000 iterations, random salt). All saved credential data, including account names, is encrypted at rest. The unlocked key is in trusted extension session storage; content scripts do not have direct storage access. Pending capture is encrypted in session storage and expires after 2 minutes. No plaintext passwords are sent to a remote service by DevVault. Optional Chrome Sync uploads only the encrypted snapshot. Once deliberately filled, the website can read those fields, as with normal autofill.
- No plaintext vault export or master password recovery. Encrypted file backup/import, password rotation, selected-account sharing, and optional manual Chrome Sync snapshots are included. Removing the extension can delete your saved vault. The source is unaudited; use dummy/development accounts only until independently reviewed.
- Detection is based on the form, not the URL: any page with exactly one visible password field and a username, email or telephone field qualifies, whatever its path. A save prompt is offered on form submit, on a recognized login button, on Enter in either field, and as a fallback when the page navigates away or a single-page app removes the form after you typed into it. Pages with two visible password fields, such as signup or change-password forms, are deliberately ignored, as are fields marked `autocomplete="new-password"`. Does not guarantee detection of custom widgets, multi-step logins, cross-origin iframes, shadow-root forms, passkeys or SSO. It detects a login attempt, not whether the server accepted credentials; confirm success yourself before saving. Save prompts can survive same-origin navigation, subject to timing and expiry. It does not save credentials while locked.

## Verification
Run `npm test` with Node.js 22+ (no dependencies) for matching, crypto, and mocked service-worker workflow tests. `node --check background.js`, `node --check content.js`, and `node --check popup.js` check syntax. Browser end-to-end verification is still required: the Chromium environment used to generate the ZIP could not initialize the unpacked extension service worker. Do not treat the tests as an independent security audit.

### Manual acceptance test
1. Open a local login page titled `Project A — Login` at `http://localhost:3000/login`. Unlock DevVault, sign in with a disposable development account, choose Save.
2. Reload and focus the email field. Check that only Project A is suggested and that clicking it fills both fields.
3. Restart the same project on a different port, `http://localhost:3020/login`, keeping the title `Project A — Login`. Focus the email field and verify the same account is still suggested and fills correctly, and that the vault still holds one entry for it rather than two.
4. Stop A and run a different project on the exact same URL with title `Project B — Login`. Verify that A's login is not offered. Save B's account and reload; verify B alone is suggested.
5. Open `http://127.0.0.1:3000/login` with title `Project A — Login` and verify that nothing is suggested, since the hostname differs.
6. Switch back to A and repeat. Change a dummy password to test Update. Lock the vault and verify that autofill no longer works.

Files: `manifest.json`, `background.js`, `content.js`, `vault.js`, `popup.html`, `popup.css`, `popup.js`, and tests. Plain JS, HTML, CSS; no external libraries.

## Branding (v0.1.1)
Custom shield-and-keyhole icon in `icons/`, with PNG sizes for Chrome toolbar, extension management, and popup. The SVG master is included.

## Vault tools — Created by VAIRAG-DEV
- **Update:** extract into the existing unpacked extension directory (the one Chrome already loads), then click Reload. Do not remove the extension or change its ID, or the local vault may be lost. Existing vault format remains compatible. Export an encrypted backup before updating. Delete the obsolete update.js file from the extension directory, if present.
- **Backup:** Settings → Export vault. Keep the encrypted JSON and the master password used at export time. To restore, unlock or create a local vault, Settings → Import file, select the JSON, enter its original password. Imports add missing entries only; duplicates of host + title + username are skipped, including if the password or the port differs.
- **Linked sites:** open the popup on the second host and choose **Use here** in Current site to let one login cover another scheme+host, for a project deployed to both localhost and a remote server. Unlink from the login's editor. Up to 20 linked sites per login. Linking refuses anything that is not http or https, and refuses to create two logins claiming the same host, title and username.
- **Auto-lock:** Settings → Auto-lock. Choose 1, 5, 15, 30, 60, 120 or 240 minutes of inactivity; 15 is the default. The change takes effect on the current session straight away. Shorter is safer on a shared machine; longer is convenient during a long debugging session. The vault always locks when the browser closes, regardless of this setting.
- **Master password:** Settings → Change master password. This re-encrypts the local vault and locks it. Previously exported or synced copies retain the old passphrase; delete or replace them separately.
- **Team sharing:** All logins → select accounts → Share selected. Use a separate strong passphrase and communicate it via a separate channel. Recipients import the encrypted JSON into their own vault. No live shared database, revocation, user roles or company access controls.
- **Cloud snapshots:** Settings → Enable Chrome Sync snapshots → Upload. Manual upload replaces the previous snapshot. Restore imports missing entries and never overwrites existing matching entries. Requires Chrome Sync enabled, the same Chrome account and extension ID. Maximum serialized snapshot size including key: 8192 bytes; larger vaults must use file backup. Disabling the feature does not remove the remote copy; use Delete cloud copy. Chrome manages remote delivery and deletion. No automatic synchronization or conflict resolution.
- **Verification:** Automated tests cover the original matching and encryption, mocked background messaging, manual add/edit, backup, sharing, rotation and sync snapshot workflows. Actual browser UI, remote Chrome Sync and store review have not been verified. Use disposable development credentials until security review.

## Version 0.7.0 — One login across hosts, and saves that survive a locked vault

**Linked sites.** A project deployed to both localhost and a remote development server used to need two separate entries, because the hostname is part of the project identity and the page title alone does not cross hosts. Open the popup on the second site and **Current site** now offers **Use here** for any login with the same page title saved elsewhere, linking that host to the existing entry. One login, one password to update, both sites.

Links are explicit and per login, so nothing else gets easier to match: a host you did not link still never matches, and the page title alone still never reaches a host that is not on the entry's list. Linked hosts appear in the login's editor and can be unlinked; the host the login was first saved on cannot be removed. Up to 20 per login, re-validated on import so a crafted backup cannot inject a malformed list, and refused outright if the link would make two logins claim the same host, title and username.

**A locked vault no longer loses the login.** When the vault is locked there is no key to encrypt a capture with, so DevVault previously discarded it and asked you to sign in again. It now holds the captured login in the service worker's memory for up to 2 minutes and turns it into the normal encrypted save prompt the moment you unlock — the prompt appears on the page by itself. Nothing is written to disk until you choose Save; the held value is dropped when you lock manually, when the tab closes, when the 2 minutes pass, or if the service worker stops. For those 2 minutes the password does sit unencrypted in extension memory, where the page's own DOM already holds it.

Testing: 20 automated tests, including linking and unlinking, port independence on a linked host, rejection of non-HTTP links and of linking from a page context, survival of a backup round trip, and the full locked-capture-then-unlock flow.

## Version 0.6.0 — Reliability: no more reloading the page

Four distinct causes of "it works, then it randomly doesn't until I reload the page":

- **Saves were rejected while the page was navigating.** The service worker compared the pathname Chrome had for the tab against the one the content script reported, and threw `Invalid page` when they differed — which is the normal state during a page transition or just after a single-page app pushes state, exactly when a save is captured. The pathname has played no part in matching since 0.3.0, so the check is removed. The **origin** is still compared, so a page still cannot claim another site's identity, and subframes are still excluded.
- **Reloading or updating the extension left open tabs dead.** Chrome detaches the content script from pages that are already open, so DevVault did nothing on them until each tab was reloaded by hand. The service worker now re-injects itself into matching tabs on install and update. This needs the new `scripting` permission and declared host permissions; `content.js` guards against running twice in one frame.
- **A single failed storage initialization broke everything until the worker restarted.** The access-level setup was cached as one promise, so if it ever rejected, every later request rejected too. It is now retried on the next request.
- **Failures were silent.** Suggestions returned nothing and said nothing on any error. DevVault now shows the reason on the page, including "Extension unavailable; reload this page" when the content script has been orphaned by an extension reload.

Permissions: adds `scripting`, and declares `http://*/*` and `https://*/*` as host permissions. Chrome already requested all-site access for the content script in 0.5.0, so the prompt is not materially wider, but **you must approve it again after updating**.

Vault format, encryption, matching and the auto-lock setting are unchanged. Testing: 19 automated tests, including the navigating-tab save, origin enforcement and subframe exclusion.

## Version 0.5.0 — Any HTTP or HTTPS host

DevVault previously ignored plain HTTP everywhere except localhost and 127.0.0.1, so a remote development server such as `http://ec2-…compute.amazonaws.com/login` got no suggestions and no save prompt at all — the content script was never even injected there, which is why nothing appeared, not even an error.

Both `http://` and `https://` are now supported on **any** host. Schemes with no usable origin — `file:`, `chrome:`, `data:`, `blob:`, `about:` — are still rejected, since a project identity cannot be derived from them. Browser-internal pages remain uninjectable regardless.

**This is a deliberate reduction in safety, requested for remote development servers.** On a plain-HTTP page, a filled or typed password crosses the network in cleartext, and anyone able to spoof DNS or the network path can serve a fake `http://` page to collect it. Two mitigations are in place:

- A warning appears on the suggestion panel, on the save prompt, and in the popup's Current site view whenever the page is remote plain HTTP.
- Scheme stays part of the project identity, so a credential saved on `https://host` is never offered on `http://host`. A spoofed plaintext page cannot harvest an HTTPS credential.

Chrome will now ask for access to all sites rather than all HTTPS sites. Narrow it per host in the extension's site-access settings if you prefer. Existing vault entries, format, encryption and matching are unchanged; no migration is needed. For anything beyond disposable development accounts, serve the host over HTTPS or tunnel it to localhost over SSH instead.

Testing: 18 automated tests, including acceptance of remote plain-HTTP hosts, rejection of origin-less schemes, and proof that HTTP and HTTPS identities stay separate.

## Version 0.4.0 — Reliable save prompts and a configurable auto-lock

**Missed save prompts.** A detected login no longer fails silently. Three gaps are closed:

- **Locked vault.** Signing in with the vault locked previously did nothing at all, which was the most common cause of a missing prompt because browsing a login page does not reset the auto-lock countdown. DevVault now shows a notice on the page explaining that it is locked. The typed password is not retained, so unlock and sign in again to save it.
- **Unrecognized login buttons.** The button-label match covered only log in, sign in and log on. It now also covers continue, submit, next, proceed, access, authenticate, verify, unlock and enter, and reads `aria-label`, `title`, `name` and `id` in addition to the visible text.
- **Logins with no submit event.** Two navigation fallbacks capture the credentials when the page unloads, or when a single-page app changes route and removes the login form, provided you typed into the fields. Values that DevVault filled itself are ignored, since only trusted input events count. The prompt then appears on the page you land on.

A page with no title still cannot be saved, because the title is the project identity — but it now says so instead of doing nothing.

**Configurable auto-lock.** Settings → Auto-lock chooses 1, 5, 15, 30, 60, 120 or 240 minutes; the default stays 15. A change applies to the open session immediately, not only at the next unlock. Only those values are accepted, so a stored value cannot disable locking or set an absurd window, and an unrecognized one falls back to 15 minutes. Locking on browser close is unconditional and not configurable.

Vault format, encryption, matching, backups, sharing and sync snapshots are unchanged. Testing: 17 automated tests. The new content-script detection paths are covered by the manual acceptance test only — `content.js` still has no automated coverage.

## Version 0.3.0 — Port-independent project matching
Credentials now follow a project across ports and login paths. Matching dropped the port and the pathname from the identity key and is now scheme + hostname + normalized title, so a dev server restarted on `localhost:3020` still offers the account saved at `localhost:3000`, and a login form that moved from `/login` to `/auth/sign-in` still matches. Re-entering the same credentials on a new port no longer creates a duplicate: it is recognized as already saved, and a changed password offers **Update** on the existing entry instead of a second one.

Hostname and scheme are unchanged as hard boundaries — `localhost` and `127.0.0.1` stay separate, as do `http` and `https` — so this does not widen matching beyond a single host. The consequence to be aware of is that two projects sharing one title on the same hostname now also share credentials regardless of port; keep titles distinct.

No migration or re-import is needed. Vaults written by 0.2.x match under the new rule as-is, because the host is derived from the stored origin. The vault format, encryption, backup files, sharing and sync snapshots are unchanged, and 0.2.x backups import normally. An entry's displayed URL updates to whichever port you most recently saved from; matching ignores it either way. Downgrading to 0.2.x reverts to strict per-port matching, which would stop offering entries last saved on a different port.

Testing: 16 automated tests, including a new suite covering port and path independence, hostname and scheme isolation, title collisions, malformed origins, and 0.2.x vault compatibility.

## Version 0.2.6 — Maintenance release
Retains the v0.2.5 graphite interface, vault format, matching, encryption, backup/restore, manual credential management, optional Chrome Sync snapshots and encrypted file sharing. Removes the ZIP update panel, ZIP parser, native messaging permission, native updater endpoints and companion from the distribution. No Python, companion, signing key or build step is required. Future updates are applied manually in the original installation folder or through Chrome's official store update mechanism if published. Previously installed native companions are not automatically unregistered; the extension no longer calls them. Existing backup files should be retained. The old companion can be removed separately if it is no longer needed.

Testing: automated tests cover core workflows and rejection of retired native updater requests. Full installed-browser tests and independent security review remain pending.
