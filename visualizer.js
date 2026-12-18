// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Galchanskiy Studio

// Pure signal and animation logic, shared by GNOME and the offline preview.
export const SAMPLE_RATE = 16000;
export const FFT_SIZE = 2048;
const BANDS = 18;
const clamp = x => Math.max(0, Math.min(1, x));
const TAU = 2 * Math.PI;
const RIPPLE_SECONDS = 1.55;
const MIN_ONSET_GAP = .105;

// A short PCM envelope catches transients without waiting for the FFT window.
export class AudioAttack {
    constructor() {
        this.reset();
    }

    reset() {
        this.energy = this.peak = this.count = this.samples = this.slow = this.previous = this.event = 0;
        this.lastAttack = -Infinity;
    }

    push(left, right, gain) {
        this.energy += .5 * (left * left + right * right);
        this.peak = Math.max(this.peak, Math.abs(left), Math.abs(right));
        if (++this.count !== 128) return;
        const level = (.82 * Math.sqrt(this.energy / this.count) + .18 * this.peak) * gain;
        this.samples += this.count;
        this.energy = this.peak = this.count = 0;
        if (level > .029 && level > this.slow * 1.45 + .012 &&
            level > this.previous * 1.10 + .004 && this.samples - this.lastAttack >= 1600) {
            this.event = Math.max(this.event, Math.min(1, level));
            this.lastAttack = this.samples;
        }
        this.slow += (level - this.slow) * (level > this.slow ? .081 : .057);
        this.previous = level;
    }

    take() {
        const event = this.event;
        this.event = 0;
        return event;
    }
}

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
        this.cos = Float64Array.from(this.power, (_, k) => Math.cos(-TAU * k / FFT_SIZE));
        this.sin = Float64Array.from(this.power, (_, k) => Math.sin(-TAU * k / FFT_SIZE));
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

    _transform() {
        const {re, im, indices, window, power, cos, sin} = this;
        // Pack both stereo channels into one complex FFT. For each pair of
        // conjugate bins their combined energy equals stereo power, even in antiphase.
        for (let i = 0; i < FFT_SIZE; i++) {
            const n = (this.cursor + i) & (FFT_SIZE - 1);
            re[indices[i]] = this.left[n] * window[i];
            im[indices[i]] = this.right[n] * window[i];
        }
        for (let size = 2; size <= FFT_SIZE; size *= 2) {
            const half = size / 2;
            const stride = FFT_SIZE / size;
            for (let j = 0; j < half; j++) {
                const wr = cos[j * stride], wi = sin[j * stride];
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
        for (let k = 1; k < power.length; k++) {
            const p = FFT_SIZE - k;
            power[k] = .5 * (re[k] ** 2 + im[k] ** 2 + re[p] ** 2 + im[p] ** 2);
        }
    }

    read() {
        if (this.filled < FFT_SIZE || this.pending < 384)
            return null;
        this.pending = 0;
        this._transform();
        const peaks = new Float64Array(BANDS);
        let strongest = 0;
        for (let k = 1; k < this.power.length; k++) {
            const power = this.power[k], band = this.bandFor[k];
            if (band >= 0 && band < BANDS)
                peaks[band] = Math.max(power, peaks[band]);
            if (k >= 6 && k <= 560 && power > this.power[strongest])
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
        this.lastFastAttack = -Infinity;
        this.previousBands = null;
        this.fluxAverage = 0;
        this.lastFlux = 0;
        this.previousAudible = false;
        this.sounding = false;
        this.dot = 0;
        this.dotColor = palette[3];
    }

    step(mode, now, dt, envelope, spectrum, gain, smoothing, fastAttack = 0) {
        if (spectrum) {
            this.spectrum = spectrum;
            this.lastSpectrum = now;
        }
        const signal = now - this.lastSpectrum < .16 ? this.spectrum : null;
        const active = envelope > .008 && signal;
        if (mode === 'center-waves') {
            this.waves = this.waves.filter(w => now - w.time < RIPPLE_SECONDS);
            let spectralAttack = false;
            let spectralStrength = 0;
            if (spectrum) {
                let power = 0, positive = 0, previousPower = 0, peak = 0;
                for (let i = 0; i < BANDS; i++) {
                    const weight = i < 6 ? 1.4 : 1;
                    const level = spectrum.bands[i];
                    const previous = this.previousBands?.[i] ?? 0;
                    power += level * weight;
                    previousPower += previous * weight;
                    positive += Math.max(0, level - previous) * weight;
                    peak = Math.max(peak, level);
                }
                // Spectral flux measures attacks and new notes, including quieter notes
                // on top of a sustained sound. There is no periodic spawn fallback.
                const audible = peak * gain > .024 && power * gain > .031;
                const flux = positive / (.05 / Math.max(.5, gain) + previousPower);
                const threshold = Math.max(.15, .065 + 2.45 * this.fluxAverage);
                const newAttack = !this.previousAudible ||
                    (flux > threshold && flux > this.lastFlux * 1.12 + .016 &&
                        positive * gain > .020);
                spectralAttack = audible && newAttack;
                spectralStrength = clamp(peak * gain);
                this.sounding = audible;
                this.previousAudible = audible;
                this.previousBands = spectrum.bands;
                this.lastFlux = Math.min(2, flux);
                this.fluxAverage += (Math.min(1.5, flux) - this.fluxAverage) * .14;
            } else if (!signal) {
                this.sounding = this.previousAudible = false;
                this.previousBands = null;
                this.lastFlux = this.fluxAverage = 0;
            }
            if (fastAttack > 0)
                this.lastFastAttack = now;
            // The pitch spectrum updates after the short attack detector. Treat
            // its follow-up as the same hit, but do not throttle new fast hits.
            const spectralOnly = spectralAttack && now - this.lastFastAttack > .16;
            if ((fastAttack > 0 || spectralOnly) && now - this.lastWave >= MIN_ONSET_GAP) {
                if (signal?.frequency)
                    this.dotColor = pitchColor(signal.frequency);
                this.dot = 1;
                const strength = .58 + .38 * Math.sqrt(clamp(Math.max(envelope, spectralStrength, fastAttack)));
                this.waves.push({time: now, color: this.dotColor, strength});
                this.lastWave = now;
            }
            const rest = this.sounding ? .46 : 0;
            this.dot = rest + (this.dot - rest) * Math.exp(-dt / .15);
            return this.waves.length > 0 || this.dot > .017;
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
        if (mode === 'center-waves') {
            const y = height / 2;
            for (const wave of this.waves) {
                const progress = clamp((now - wave.time) / RIPPLE_SECONDS);
                const distance = middle * progress;
                // The front reaches both edges. A short fade keeps its arrival visible.
                const alpha = wave.strength * (1 - .43 * progress) *
                    (1 - .55 * clamp((progress - .94) / .06));
                for (const side of [-1, 1]) {
                    const x = middle + side * distance;
                    const tail = Math.min(distance, 72 + width * .075);
                    painter.wave(x, y, side, tail, Math.max(.5, y - .45), wave.color, alpha, wave);
                }
            }
            if (this.dot > .017) {
                const radius = Math.min(4.8, height * .17) * (.78 + .30 * this.dot);
                // The luminous source sits just under GNOME's centred date label.
                painter.dot(middle, height - radius - .65, radius, this.dotColor, Math.min(1, 1.35 * this.dot));
            }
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
