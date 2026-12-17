# Musical Top Bar release 4

Released for GNOME Shell 46 on Ubuntu 24.04. The UUID is
`musical-top-bar@galchanski`.

## Verification

Verified on 2026-12-17 with GNOME Shell 46.0 and PipeWire 1.0.5
using its PulseAudio compatibility service.

- `node --test tests/*.test.mjs` passed all six tests.
- `glib-compile-schemas --strict --dry-run schemas` passed.
- A separate GNOME 46 compositor loaded the release source with an isolated
  settings backend. Test tones played through the real default system output.
- Center waves and Spectrum equalizer both rendered on the 1280 × 32 panel.
- Switching between modes worked. Both effects faded after playback stopped.
- Pointer clicks through both effects opened the real GNOME calendar menu.
- Disabling the extension removed its state and overlay, restored the panel
  style, and terminated its exact `parec` PID.
- Screenshots on the project website are from this test session.

The user's desktop session was kept running. Its previously loaded extension
code is refreshed at the user's next login. Other GNOME versions have not
been tested. Output device changes currently require toggling the extension.

## Distribution

The website archive is built with `gnome-extensions pack` from a clean
`git archive` export of the release commit. Extra sources are
`visualizer.js`, `cairoPainter.js`, and `LICENSE`.

The separate GNOME Extensions candidate has the same runtime sources and
license. Its metadata omits `version`, which the catalogue assigns.
The candidate excludes tests, development tools, screenshots and compiled
executables. Both packages contain the GSettings schema.

Copyright (C) 2026 Galchanskiy Studio.
The author approved GPL-3.0-or-later for this release.

## GNOME Extensions listing draft

Name — Musical Top Bar

UUID — musical-top-bar@galchanski

Supported GNOME Shell — 46

Website — https://github.com/GaLcHaNsKi/MusicalTopBar

License — GPL-3.0-or-later

Description

Animate the GNOME top bar with system audio.

Center waves travel from the middle of the panel toward its edges. Their
color follows the strongest frequency, while volume and audio onsets drive
their strength and timing. Spectrum equalizer displays low frequencies
on the left and high frequencies on the right.

Also includes six color effects, adjustable sensitivity and smoothing,
and color controls for the color effects.

Requires parec from pulseaudio-utils. On Ubuntu 24.04, install it with
sudo apt install pulseaudio-utils. Works with PulseAudio or PipeWire-Pulse
and listens to the default output monitor. After changing the output
device, toggle the extension to reconnect.

Audio is processed locally in memory. The microphone is not used and
audio is not stored or transmitted. GNOME may display a recording
indicator while the output monitor is active.

Tested on GNOME Shell 46. Licensed under GPL-3.0-or-later.

## Notes for the reviewer

The extension uses the distro-provided `parec` to obtain raw PCM from
`@DEFAULT_MONITOR@`. GNOME Shell's mixer API does not expose the PCM
samples needed for frequency analysis. The executable is located with
`GLib.find_program_in_path`. Arguments are passed directly to
`Gio.Subprocess`; there is no shell interpolation, downloading or
automatic dependency installation.

`disable()` removes the GLib timer, disconnects settings, cancels
the asynchronous read, terminates the subprocess, unbinds the overlay
properties, destroys the overlay, and restores the owned panel style.
The process cleanup was verified against its PID in an actual GNOME
46 session.

The package contains readable JavaScript and the agreed GPL license.
The runtime supports only the normal user session. No clipboard,
network or privileged subprocess APIs are used.

Rules checked on 2026-12-17
https://gjs.guide/extensions/review-guidelines/review-guidelines.html

External executable usage is subject to reviewer approval. The catalogue
requires developers to understand and explain submitted code, including
code produced with AI assistance. The author should review the signal
analysis and lifecycle before confirming submission.

Submission is pending the author's confirmation and catalogue login.
