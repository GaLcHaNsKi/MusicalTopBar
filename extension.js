import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const FRAME_MS = 40;
const RETRY_MS = 2000;

function rgba(hex, alpha) {
    const value = Number.parseInt(hex.slice(1), 16);
    return `rgba(${value >> 16}, ${(value >> 8) & 255}, ${value & 255}, ${alpha.toFixed(3)})`;
}

export default class MusicalTopBar extends Extension {
    enable() {
        const parec = GLib.find_program_in_path('parec');
        if (!parec)
            throw new Error('Musical Top Bar requires parec (pulseaudio-utils on Ubuntu).');

        const settings = this.getSettings();
        const state = {
            settings, parec, panel: Main.panel,
            cancellable: new Gio.Cancellable(),
            process: null, level: 0, envelope: 0, retryAt: 0,
            lastFrame: null, baseStyle: null,
        };
        this._state = state;
        this._readSettings(state);
        state.settingsId = settings.connect('changed', () => this._readSettings(state));
        state.timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, FRAME_MS, () => {
            if (!state.process && GLib.get_monotonic_time() >= state.retryAt)
                this._capture(state);
            this._draw(state);
            return GLib.SOURCE_CONTINUE;
        });
    }

    disable() {
        const state = this._state;
        if (!state)
            return;

        this._state = null;
        GLib.source_remove(state.timer);
        state.settings.disconnect(state.settingsId);
        state.cancellable.cancel();
        state.process?.force_exit();
        this._restore(state);
    }

    _readSettings(state) {
        const {settings} = state;
        state.effect = settings.get_string('effect');
        state.sensitivity = settings.get_double('sensitivity');
        state.smoothing = settings.get_double('smoothing');
        const primary = settings.get_string('primary-color');
        const secondary = settings.get_string('secondary-color');
        state.primary = /^#[a-f\d]{6}$/i.test(primary) ? primary : '#985bff';
        state.secondary = /^#[a-f\d]{6}$/i.test(secondary) ? secondary : '#189ee8';
    }

    async _capture(state) {
        let process;
        try {
            process = Gio.Subprocess.new([
                state.parec, '--device=@DEFAULT_MONITOR@', '--raw', '--format=s16le',
                '--rate=16000', '--channels=2', '--latency-msec=40',
                '--client-name=Musical Top Bar',
            ], Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
            state.process = process;
            const stream = process.get_stdout_pipe();
            let lowByte = null;
            while (!state.cancellable.is_cancelled()) {
                const bytes = await new Promise((resolve, reject) => {
                    stream.read_bytes_async(4096, GLib.PRIORITY_DEFAULT, state.cancellable,
                        (source, result) => {
                            try {
                                resolve(source.read_bytes_finish(result));
                            } catch (error) {
                                reject(error);
                            }
                        });
                });
                if (state.cancellable.is_cancelled() || bytes.get_size() === 0)
                    break;

                let energy = 0;
                let samples = 0;
                for (const byte of bytes.get_data()) {
                    if (lowByte === null) {
                        lowByte = byte;
                        continue;
                    }
                    const sample = ((byte << 24) >> 16) | lowByte;
                    energy += (sample / 32768) ** 2;
                    samples++;
                    lowByte = null;
                }
                if (samples > 0)
                    state.level = Math.max(state.level, Math.sqrt(energy / samples));
            }
        } catch (error) {
            if (!state.cancellable.is_cancelled() && !state.loggedError) {
                console.warn(`Musical Top Bar: ${error.message}`);
                state.loggedError = true;
            }
        } finally {
            if (!state.cancellable.is_cancelled())
                process?.force_exit();
            state.process = null;
            state.level = 0;
            state.retryAt = GLib.get_monotonic_time() + RETRY_MS * 1000;
        }
    }

    _draw(state) {
        const target = Math.min(1, Math.max(0, state.level - 0.0005) * state.sensitivity);
        state.level = 0;
        const weight = target > state.envelope ? state.smoothing / 2 : state.smoothing;
        state.envelope = state.envelope * weight + target * (1 - weight);

        if (state.envelope < 0.003) {
            this._restore(state);
            return;
        }

        const level = Math.min(1, Math.sqrt(state.envelope) * 1.5);
        const primary = rgba(state.primary, 0.82 * level);
        const phase = (1 + Math.sin(GLib.get_monotonic_time() / 380000)) / 2;
        const secondary = rgba(state.secondary, level * (0.48 + 0.34 * phase));
        let effect;
        switch (state.effect) {
        case 'pulse':
            effect = `background-gradient-direction: none; background-color: ${primary};`;
            break;
        case 'edge':
            effect = `box-shadow: inset 0 -${(1 + 4 * level).toFixed(1)}px 0 ${secondary};`;
            break;
        default:
            effect = 'background-gradient-direction: horizontal; ' +
                `background-gradient-start: ${primary}; background-gradient-end: ${secondary};`;
        }

        const current = state.panel.get_style();
        if (state.lastFrame === null || current !== state.lastFrame)
            state.baseStyle = current;
        const baseStyle = state.baseStyle?.trim().replace(/;+$/, '');
        const frame = [baseStyle, 'transition-duration: 0ms', effect]
            .filter(Boolean).join('; ');
        if (current !== frame)
            state.panel.set_style(frame);
        state.lastFrame = frame;
    }

    _restore(state) {
        if (state.lastFrame !== null && state.panel.get_style() === state.lastFrame)
            state.panel.set_style(state.baseStyle);
        state.lastFrame = null;
    }
}
