// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Galchanskiy Studio

// Pure signal and animation logic, shared by GNOME and the offline preview.
export const SAMPLE_RATE = 16000;
export const FFT_SIZE = 2048;
const BANDS = 18;
const clamp = x => Math.max(0, Math.min(1, x));
const TAU = 2 * Math.PI;

export class Spectrum {
    constructor() {
        this.left = new Float64Array(FFT_SIZE);
        this.right = new Float64Array(FFT_SIZE);
        this.re = new Float64Array(FFT_SIZE);
        this.im = new Float64Array(FFT_SIZE);
        this.power = new Float64Array(FFT_SIZE / 2);
        this.window = Float64Array.from(this.left, (_, i) => .5 - .5 * Math.cos(TAU * i / (FFT_SIZE - 1)));
        this.indices = Uint16Array.from(this.left, (_, i) => {
            let j = 0;
            for (let n = FFT_SIZE; n > 1; n >>>= 1, i >>>= 1)
                j = (j << 1) | (i & 1);
            return j;
        });
        this.bandFor = Int16Array.from(this.power, (_, k) => {
            const f = k * SAMPLE_RATE / FFT_SIZE;
            return Math.floor(BANDS * Math.log(f / 48) / Math.log(7200 / 48));
        });
        this.bandFor[0] = -1;
        this.reset();
    }

    reset() {
        this.cursor = 0;
        this.filled = 0;
        this.pending = 0;
    }

    push(left, right) {
        this.left[this.cursor] = left;
        this.right[this.cursor] = right;
        this.cursor = (this.cursor + 1) & (FFT_SIZE - 1);
        this.filled = Math.min(FFT_SIZE, this.filled + 1);
        this.pending++;
    }

    _accumulate(channel) {
        const {re, im, indices, window, power} = this;
        im.fill(0);
        for (let i = 0; i < FFT_SIZE; i++)
            re[indices[i]] = channel[(this.cursor + i) & (FFT_SIZE - 1)] * window[i];
        for (let size = 2; size <= FFT_SIZE; size *= 2) {
            const half = size / 2;
            for (let j = 0; j < half; j++) {
                const angle = -TAU * j / size;
                const wr = Math.cos(angle), wi = Math.sin(angle);
                for (let k = j; k < FFT_SIZE; k += size) {
                    const n = k + half;
                    const tr = wr * re[n] - wi * im[n];
                    const ti = wr * im[n] + wi * re[n];
                    re[n] = re[k] - tr;
                    im[n] = im[k] - ti;
                    re[k] += tr;
                    im[k] += ti;
                }
            }
        }
        for (let k = 1; k < power.length; k++)
            power[k] += re[k] ** 2 + im[k] ** 2;
    }

    read() {
        if (this.filled < FFT_SIZE || this.pending < 384)
            return null;
        this.pending = 0;
        this.power.fill(0);
        this._accumulate(this.left);
        this._accumulate(this.right);
        const peaks = new Float64Array(BANDS);
        let strongest = 0;
        for (let k = 1; k < this.power.length; k++) {
            const power = this.power[k], band = this.bandFor[k];
            if (band >= 0 && band < BANDS)
                peaks[band] = Math.max(power, peaks[band]);
            if (k >= 8 && k <= 440 && power > this.power[strongest])
                strongest = k;
        }
        const s = strongest;
        const peak = this.power[s];
        let frequency = 0;
        if (s && peak > .20) {
            const a = Math.log(Math.max(1e-20, this.power[s - 1]));
            const b = Math.log(peak);
            const c = Math.log(Math.max(1e-20, this.power[s + 1]));
            const denominator = a - 2 * b + c;
            const offset = denominator < -1e-9 ? Math.max(-.5, Math.min(.5, .5 * (a - c) / denominator)) : 0;
            frequency = (s + offset) * SAMPLE_RATE / FFT_SIZE;
        }
        return {frequency, bands: peaks.map(power => Math.sqrt(power) * 4 / (FFT_SIZE * Math.SQRT2))};
    }
}

const palette = [
    [1, .29, .36], [1, .62, .23], [.40, .93, .63],
    [.26, .77, 1], [.69, .50, 1], [1, .43, .83],
];
export function pitchColor(frequency) {
    const index = clamp(Math.log2(Math.max(65, frequency) / 65) / 5.6) * (palette.length - 1);
    const next = Math.min(palette.length - 1, Math.floor(index) + 1);
    const i = Math.floor(index);
    return palette[i].map((value, c) => value + (palette[next][c] - value) * (index - i));
}

export class Motion {
    constructor() {
        this.levels = new Float64Array(BANDS);
        this.waves = [];
        this.reset();
    }

    reset() {
        this.levels.fill(0);
        this.waves.length = 0;
        this.spectrum = null;
        this.lastSpectrum = -1;
        this.lastWave = -Infinity;
        this.bed = 0;
        this.dot = 0;
        this.dotColor = palette[3];
    }

    step(mode, now, dt, envelope, spectrum, gain, smoothing) {
        if (spectrum) {
            this.spectrum = spectrum;
            this.lastSpectrum = now;
        }
        const signal = now - this.lastSpectrum < .16 ? this.spectrum : null;
        const active = envelope > .008 && signal;
        if (mode === 'center-waves') {
            this.waves = this.waves.filter(w => now - w.time < 1.55);
            this.bed += (envelope - this.bed) * (1 - Math.exp(-dt / .26));
            const onset = envelope > this.bed * 1.22 + .018;
            const since = now - this.lastWave;
            if (active && signal.frequency && (since > .32 || (onset && since > .115))) {
                this.dotColor = pitchColor(signal.frequency);
                this.dot = 1;
                this.waves.push({time: now, color: this.dotColor, strength: .15 + .44 * Math.sqrt(clamp(envelope))});
                this.lastWave = now;
            } else {
                this.dot *= Math.exp(-dt / .17);
            }
            return this.waves.length > 0 || this.dot > .015;
        }
        let visible = false;
        this.levels.forEach((value, i) => {
            const target = active ? Math.sqrt(clamp((signal.bands[i] - .0008) * gain * 2.8)) : 0;
            const time = target > value ? .025 + .07 * smoothing : .095 + .26 * smoothing;
            this.levels[i] = value + (target - value) * (1 - Math.exp(-dt / time));
            visible ||= this.levels[i] > .017;
        });
        return visible;
    }

    draw(painter, mode, now, width, height) {
        if (width <= 0 || height <= 0)
            return;
        const middle = width / 2;
        const y = height * .70;
        if (mode === 'center-waves') {
            for (const wave of this.waves) {
                const progress = clamp((now - wave.time) / 1.55);
                const distance = middle * progress;
                const alpha = wave.strength * (1 - .59 * progress) * Math.min(1, (1 - progress) * 18);
                for (const side of [-1, 1]) {
                    const x = middle + side * distance;
                    const tail = Math.min(distance, 38 + width * .024);
                    painter.wave(x, y, side, tail, Math.min(7, height * .26), wave.color, alpha);
                }
            }
            if (this.dot > .015)
                painter.dot(middle, y, 1.35 + 1.05 * this.dot, this.dotColor, .79 * this.dot);
            return;
        }
        const step = Math.min(25, width * .86 / (2 * BANDS));
        const start = middle - step * BANDS;
        for (let i = 0; i < BANDS * 2; i++) {
            const k = i / 2, lo = Math.floor(k), hi = Math.min(lo + 1, BANDS - 1);
            const level = this.levels[lo] + (this.levels[hi] - this.levels[lo]) * (k - lo);
            if (level < .018)
                continue;
            const color = pitchColor(65 * 2 ** (5.6 * k / (BANDS - 1)));
            painter.bar(start + i * step + step * .19, height - 1, step * .62,
                Math.max(1, level * height * .8), color, Math.min(.56, .20 + level * .45));
        }
    }
}
