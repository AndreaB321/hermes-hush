# Hush

<img src="docs/images/hush.png" alt="Hush artwork: a cartoon girl with headphones and colourful sound waves" width="160" align="right">

**Volume control for Hermes Desktop's own sounds.**

Hermes Desktop plays short synthesised cues: the sound when a turn completes, the wake chime and the thinking blips. They are quiet, and the operating system cannot change their volume on their own (macOS has no per-app volume). Hush lets you set their volume from 25% to 800%, mute them, and lower them at night or while you are looking at Hermes.

Hush changes only those cues. The radio, spoken replies (TTS), the microphone and the operating system's notification sound are left untouched.

## Features

- **Volume** from 25% to 800% of the original level, with a soft limiter so loud settings do not distort.
- **Mute** for Hermes's sounds only.
- **Quiet hours**: a time window (22:00–08:00 by default, across midnight) where sounds play at a lower level of your volume, or are silent.
- **Focus rule**: keep the same volume, lower it, or silence it while the Hermes window has focus. Useful when you only want to hear a sound when you are elsewhere.
- **Status bar chip** with a coloured icon: green when sounds are on, yellow during quiet hours, red when muted. Click it for a slider, mute switch and test button.
- **Settings page** under Settings ▸ Plugins ▸ Hush, with the same icons and a full description of the current state.
- **Sync** across every Hermes window open on the same device.

| Status bar panel | Settings page |
| --- | --- |
| <img src="docs/images/status-bar-panel.png" alt="Hush panel opened from the status bar chip" width="270"> | <img src="docs/images/settings-page.png" alt="Hush settings page with volume, quiet hours and focus rule" width="440"> |

## Install

On macOS or Linux, run this in a terminal on the computer that runs Hermes Desktop:

```sh
curl -fsSL https://raw.githubusercontent.com/AndreaB321/hermes-hush/main/install.sh | sh
```

It downloads `plugin.js` from the latest release, checks its SHA-256 against the one published with the release, and puts it in `~/.hermes/desktop-plugins/hush/` (or under `$HERMES_HOME` if set). Run the same command again to update; the previous copy is kept as `~/.hermes/desktop-plugins/hush-plugin.js.bak`. To install a given release, add `-s -- --version 1.0.0` after `sh`.

Then restart Hermes Desktop (or use **Reload desktop plugins**) and open **Settings ▸ Plugins ▸ Hush**. The chip appears in the status bar; right-click the bar to hide or show it.

To install by hand (or on Windows), create the folder `~/.hermes/desktop-plugins/hush/` and put `plugin.js` from the [latest release](https://github.com/AndreaB321/hermes-hush/releases/latest) in it.

To uninstall, run `curl -fsSL https://raw.githubusercontent.com/AndreaB321/hermes-hush/main/install.sh | sh -s -- --uninstall` (or delete the folder) and restart Hermes Desktop. Sounds return to their original volume.

## How it works

Hermes builds its cues with the Web Audio API. Hush wraps `AudioNode.prototype.connect` so that a cue on its way to the speakers passes through an extra gain stage and a soft-clip stage first. Only an audio context that plays synthesised cues (it connects an oscillator or a reverb) is changed. Spoken replies play recorded audio in contexts of their own and are never changed, and neither are contexts that carry media (the radio, the microphone).

Settings are stored with the plugin storage API in the renderer's local storage. Hush makes no network calls, starts no processes, reads no files and collects no telemetry.

## Limits

- Hermes has no official setting or plugin API for the volume of its sounds, so Hush relies on how the app plays them today. A Hermes update can change that; if it does, the cues simply play at their original volume until Hush is updated.
- For the same reason Hush is not listed in the Hermes plugin catalog, whose rules do not allow plugins that patch browser objects. A request for an official volume hook is the way to change that.
- A sound that starts before the plugin loads plays at the original volume.
- "Has focus" means the Hermes window itself is the active window.
- Changing the app language updates the page title and chip name after a restart.

## Compatibility

Built for Hermes Desktop with the current (portal) interface on macOS; the classic interface is supported but has had less use. Text is in English, with Italian included for when Hermes offers it.

## Credits

The artwork is an original illustration inspired by Nous Research's Nous Girl. Hush is not affiliated with or endorsed by Nous Research.

## Changelog

### Unreleased

- `install.sh`: one-line install, update and uninstall on macOS and Linux, with a checksum check.

### 1.0.0

First release.

- Volume from 25% to 800% with a soft limiter, mute, quiet hours, focus rule, status bar chip and settings page.
- Only Hermes's synthesised cues are changed. Spoken replies (TTS) are no longer boosted: before this release they were amplified with the cues and could distort.

## License

MIT. See [LICENSE](LICENSE).
