# Musical Top Bar

A GNOME Shell 46 extension that animates the top bar in response to music, videos, and other system sounds.

- **Center waves** launch glowing full-height waves with fading trails. Spectral attacks (beats and new notes) set the launch timing; dominant frequency sets the color. Sustained notes do not generate a metronome-like stream of waves.
- **Spectrum equalizer** rises from the bottom of the bar, with lows on the left and highs on the right.
- **Color pulse** changes the bar background intensity with the audio level.
- **Animated gradient** blends two colors across the bar and varies their intensity.
- **Edge lighting** lights up the bottom edge of the bar.
- **Aurora** blends your two colors across the bar. Louder passages speed up the color changes.
- **Bass surge** sends a glow up from the bottom edge when the low frequencies spike.
- **Stereo drift** brightens the side of the bar with the louder audio channel.
- Preferences include two colors, sensitivity, and smoothing. The panel returns to its usual appearance during silence.

The extension reads the audio output monitor through `parec`. It processes audio in memory and detects volume from both stereo channels.

## Install

On Ubuntu 24.04, install the dependencies and run the following commands from the repository:

```sh
sudo apt install pulseaudio-utils libglib2.0-bin
gnome-extensions pack --force --extra-source=visualizer.js --extra-source=cairoPainter.js --extra-source=waveLayer.js --extra-source=LICENSE
gnome-extensions install --force musical-top-bar@galchanski.shell-extension.zip
```

Log out and back in so GNOME Shell discovers the extension, then enable and configure it:

```sh
gnome-extensions enable musical-top-bar@galchanski
gnome-extensions prefs musical-top-bar@galchanski
```

Play audio through your default output device. If the bar stays unchanged after switching audio devices, toggle the extension to reconnect to the current output. PulseAudio and PipeWire with its PulseAudio compatibility service are supported.

Open **Animation → Effect** to choose either mode. A new install defaults to Center waves; an existing selection is preserved. Neither mode takes over panel clicks. The spectrum uses the stereo monitor, not the microphone, and does not record or transmit audio.

Run the signal and animation tests with Node.js 22+: `node --test tests/*.test.mjs`.

## License

Copyright (C) 2026 Galchanskiy Studio. Licensed under GPL-3.0-or-later. See [LICENSE](LICENSE).
