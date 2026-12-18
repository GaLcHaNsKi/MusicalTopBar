// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Galchanskiy Studio

import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import St from 'gi://St';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {AudioAttack, Motion, SAMPLE_RATE, Spectrum} from './visualizer.js';
import {cairoPainter} from './cairoPainter.js';
import {WaveLayer} from './waveLayer.js';

const FRAME_MS = 16;
const LEGACY_FRAME_SECONDS = .030;
const VISUAL_MODES = new Set(['center-waves', 'equalizer']);
const RETRY_MS = 2000;

function rgba(hex, alpha) {
    const value = Number.parseInt(hex.slice(1), 16);
    return `rgba(${value >> 16}, ${(value >> 8) & 255}, ${value & 255}, ${alpha.toFixed(3)})`;
}

function mixColors(first, second, amount) {
    return '#' + [1, 3, 5].map(start => {
        const low = Number.parseInt(first.slice(start, start + 2), 16);
        const high = Number.parseInt(second.slice(start, start + 2), 16);
        return Math.round(low + (high - low) * amount).toString(16).padStart(2, '0');
    }).join('');
}

function gradient(left, right) {
    return 'background-gradient-direction: horizontal; ' +
        `background-gradient-start: ${left}; background-gradient-end: ${right};`;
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
            motion: new Motion(), spectrum: new Spectrum(), attack: new AudioAttack(),
            overlay: null, now: 0, lastDrawAt: 0,
            bass: 0, bassAverage: 0, impact: 0, balance: 0, pan: 0, huePhase: 0,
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
        this._removeOverlay(state);
        this._restore(state);
    }

    _readSettings(state) {
        const {settings} = state;
        const effect = settings.get_string('effect');
        if (effect !== state.effect) {
            state.motion.reset();
            state.spectrum.reset();
            state.attack.reset();
            this._removeOverlay(state);
            this._restore(state);
            state.effect = effect;
        }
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
                `--rate=${SAMPLE_RATE}`, '--channels=2', '--latency-msec=20',
                '--client-name=Musical Top Bar',
            ], Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_SILENCE);
            state.process = process;
            const stream = process.get_stdout_pipe();
            let lowByte = null;
            let channel = 0;
            let left = 0;
            const bassFilter = [0, 0];
            while (!state.cancellable.is_cancelled()) {
                const bytes = await new Promise((resolve, reject) => {
                    stream.read_bytes_async(2048, GLib.PRIORITY_DEFAULT, state.cancellable,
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

                const analyze = VISUAL_MODES.has(state.effect) && !Main.sessionMode.isLocked;
                const detectAttacks = analyze && state.effect === 'center-waves';
                const gain = state.sensitivity;
                const energy = [0, 0];
                let bassEnergy = 0;
                let samples = 0;
                for (const byte of bytes.get_data()) {
                    if (lowByte === null) {
                        lowByte = byte;
                        continue;
                    }
                    const sample = (((byte << 24) >> 16) | lowByte) / 32768;
                    energy[channel] += sample ** 2;
                    if (state.effect === 'bass-surge') {
                        // One-pole low-pass filter near 140 Hz at 16 kHz.
                        bassFilter[channel] += 0.054 * (sample - bassFilter[channel]);
                        bassEnergy += bassFilter[channel] ** 2;
                    }
                    if (channel === 0)
                        left = sample;
                    else if (analyze) {
                        state.spectrum.push(left, sample);
                        if (detectAttacks)
                            state.attack.push(left, sample, gain);
                    }
                    channel ^= 1;
                    samples++;
                    lowByte = null;
                }
                if (samples > 0) {
                    const total = energy[0] + energy[1];
                    const level = Math.sqrt(total / samples);
                    if (level > state.level)
                        state.balance = (energy[1] - energy[0]) / total;
                    state.level = Math.max(state.level, level);
                    state.bass = Math.max(state.bass, Math.sqrt(bassEnergy / samples));
                }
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
            state.spectrum.reset();
            state.attack.reset();
            state.retryAt = GLib.get_monotonic_time() + RETRY_MS * 1000;
        }
    }

    _draw(state) {
        const now = GLib.get_monotonic_time() / 1000000;
        if (state.effect !== 'center-waves' && now - state.lastDrawAt < LEGACY_FRAME_SECONDS)
            return;
        const dt = state.lastDrawAt ? Math.min(.10, now - state.lastDrawAt) : FRAME_MS / 1000;
        state.lastDrawAt = now;
        const target = Math.min(1, Math.max(0, state.level - 0.0005) * state.sensitivity);
        state.pan = state.pan * 0.72 + (target > 0 ? state.balance : 0) * 0.28;
        const bassRise = Math.max(0, state.bass - state.bassAverage * 1.3 - 0.001);
        state.bassAverage += (state.bass - state.bassAverage) * 0.12;
        state.impact = Math.max(state.impact * 0.83, Math.min(1, bassRise * state.sensitivity * 8));
        state.level = 0;
        state.bass = 0;
        const weight = target > state.envelope ? state.smoothing / 2 : state.smoothing;
        state.envelope = state.envelope * weight + target * (1 - weight);

        if (VISUAL_MODES.has(state.effect)) {
            this._drawVisualizer(state, now, dt);
            return;
        }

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
        case 'aurora': {
            state.huePhase = (state.huePhase + 0.04 + level * 0.16) % (2 * Math.PI);
            const left = (1 + Math.sin(state.huePhase)) / 2;
            const right = (1 + Math.sin(state.huePhase + 2.4)) / 2;
            effect = gradient(
                rgba(mixColors(state.primary, state.secondary, left), level * 0.84),
                rgba(mixColors(state.primary, state.secondary, right), level * 0.68));
            break;
        }
        case 'bass-surge': {
            const glow = Math.sqrt(state.impact);
            const streak = rgba(state.secondary, level * (0.25 + 0.75 * glow));
            effect = 'background-gradient-direction: vertical; ' +
                `background-gradient-start: ${rgba(state.primary, level * 0.38)}; ` +
                `background-gradient-end: ${streak}; ` +
                `box-shadow: inset 0 -${(1 + 6 * glow).toFixed(1)}px 0 ${streak};`;
            break;
        }
        case 'stereo':
            effect = gradient(
                rgba(state.primary, level * (0.52 - 0.43 * state.pan)),
                rgba(state.secondary, level * (0.52 + 0.43 * state.pan)));
            break;
        default:
            effect = gradient(primary, secondary);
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

    _drawVisualizer(state, now, dt) {
        const panelBox = Main.layoutManager.panelBox;
        const parent = panelBox.get_parent();
        if (!panelBox.mapped || !state.panel.mapped || !parent ||
            Main.sessionMode.isLocked || Main.sessionMode.isGreeter) {
            state.overlay?.hide();
            state.motion.reset();
            state.spectrum.reset();
            state.attack.reset();
            return;
        }
        const waves = state.effect === 'center-waves';
        const sample = state.spectrum.read();
        const attack = waves ? state.attack.take() : 0;
        if (!state.motion.step(state.effect, now, dt, state.envelope, sample,
            state.sensitivity, state.smoothing, attack)) {
            state.overlay?.hide();
            return;
        }

        if (!state.overlay) {
            // Sister of panelBox: the panel's custom allocator only lays out its own boxes.
            // No input events, no struts, no alteration of the panel's CSS or size.
            const passive = {reactive: false, can_focus: false, clip_to_allocation: true};
            const layer = () => new St.Widget({...passive, layout_manager: new Clutter.FixedLayout()});
            const area = () => new St.DrawingArea(passive);
            const overlay = waves ? layer() : area();
            overlay.add_constraint(new Clutter.BindConstraint({
                source: panelBox, coordinate: Clutter.BindCoordinate.ALL,
            }));
            if (waves) {
                state.waveLayer = new WaveLayer(overlay, layer, area);
            } else {
                overlay.connect('repaint', drawing => {
                    const cr = drawing.get_context();
                    try {
                        const [width, height] = drawing.get_surface_size();
                        state.motion.draw(cairoPainter(cr), state.effect, state.now, width, height);
                    } finally {
                        cr.$dispose();
                    }
                });
            }
            parent.insert_child_above(overlay, panelBox);
            state.overlay = overlay;
            const flags = GObject.BindingFlags.SYNC_CREATE;
            state.overlayBindings = ['translation-x', 'translation-y', 'opacity'].map(
                name => panelBox.bind_property(name, overlay, name, flags));
        }

        state.now = now;
        state.overlay.show();
        if (waves)
            state.waveLayer.draw(state.motion, now, panelBox.width, panelBox.height);
        else
            state.overlay.queue_repaint();
    }

    _removeOverlay(state) {
        for (const binding of state.overlayBindings ?? [])
            binding.unbind();
        state.overlayBindings = [];
        state.overlay?.destroy();
        state.overlay = null;
        state.waveLayer = null;
    }

    _restore(state) {
        if (state.lastFrame !== null && state.panel.get_style() === state.lastFrame)
            state.panel.set_style(state.baseStyle);
        state.lastFrame = null;
    }
}
