import test from 'node:test';
import assert from 'node:assert/strict';
import {AudioAttack, FFT_SIZE, SAMPLE_RATE, Motion, Spectrum, pitchColor} from '../visualizer.js';
import {cairoPainter} from '../cairoPainter.js';

function signal(f, stereo = (x) => x) {
    const spectrum = new Spectrum();
    for (let i = 0; i < FFT_SIZE; i++) {
        const x = .4 * Math.sin(i * 2 * Math.PI * f / SAMPLE_RATE);
        spectrum.push(x, stereo(x));
    }
    return spectrum.read();
}
const peak = xs => xs.indexOf(Math.max(...xs));

test('dominant frequency follows tone; bass and treble energize different bands', () => {
    let lastBand = -1;
    for (const hz of [110, 220, 440, 880, 1760, 3300]) {
        const s = signal(hz);
        assert.ok(Math.abs(s.frequency - hz) < 2);
        assert.ok(Math.max(...s.bands) > .3);
        assert.ok(peak(s.bands) > lastBand);
        lastBand = peak(s.bands);
    }
    assert.notDeepEqual(pitchColor(110), pitchColor(1760));
});

test('anti-phase and single-channel audio do not disappear', () => {
    assert.ok(Math.abs(signal(440, x => -x).frequency - 440) < 2);
    assert.ok(Math.abs(signal(440, () => 0).frequency - 440) < 2);
});

test('spectrum waits for enough PCM and has no pitch for silence after reset', () => {
    const fft = new Spectrum();
    fft.push(.8, -.8);
    assert.equal(fft.read(), null);
    fft.reset();
    for (let i = 0; i < FFT_SIZE; i++)
        fft.push(0, 0);
    assert.equal(fft.read().frequency, 0);
    assert.equal(fft.read(), null);
});

test('waves originate in the centre, diverge to both edges, and clear in silence', () => {
    const m = new Motion(), audio = signal(440);
    const calls = [];
    const painter = {wave: (...args) => calls.push(args), dot() {}};
    assert.equal(m.step('center-waves', 1, .033, .5, audio, 4, .7), true);
    m.draw(painter, 'center-waves', 1, 1000, 32);
    assert.deepEqual(calls.map(c => c[0]), [500, 500]);
    calls.length = 0;
    m.step('center-waves', 2.53, .033, 0, null, 4, .7);
    m.draw(painter, 'center-waves', 2.53, 1000, 32);
    assert.ok(calls[0][0] < 10 && calls[1][0] > 990);
    for (let n = 0; n < 60; n++)
        m.step('center-waves', 3 + n * .033, .033, 0, null, 4, .7);
    assert.equal(m.waves.length, 0);
    assert.equal(m.step('center-waves', 5.1, .033, 0, null, 4, .7), false);
});

test('equalizer rises from the bottom and fades to invisible, with finite Cairo geometry', () => {
    const m = new Motion(), audio = signal(220), rects = [];
    const cr = new Proxy({}, {get: (_, name) => (...args) => {
        assert.ok(args.every(Number.isFinite));
        if (name === 'rectangle') rects.push(args);
    }});
    for (let n = 0; n < 10; n++)
        m.step('equalizer', 1 + n * .033, .033, .5, audio, 4, .7);
    m.draw(cairoPainter(cr), 'equalizer', 1.4, 1000, 32);
    assert.ok(rects.length > 0);
    assert.ok(rects.filter((_, i) => i % 3 === 0).every(([, y, , h]) => Math.abs(y + h - 31) < .001));
    for (let n = 0; n < 90; n++)
        m.step('equalizer', 2 + n * .033, .033, 0, null, 4, .7);
    assert.equal(m.step('equalizer', 5, .033, 0, null, 4, .7), false);
});

test('sustained tone holds the centre light without spawning periodic waves', () => {
    const motion = new Motion(), tone = signal(220);
    const fired = [];
    for (let i = 0; i < 150; i++) {
        const now = 1 + i * .033;
        motion.step('center-waves', now, .033, .4, tone, 4, .7);
        if (motion.lastWave === now) fired.push(now);
    }
    assert.deepEqual(fired, [1]);
    assert.ok(motion.dot > .40 && motion.dot < .50);
    assert.equal(motion.waves.length, 0);
    const dc = {frequency: 0, bands: new Float64Array(18)};
    for (let i = 0; i < 75; i++)
        motion.step('center-waves', 6 + i * .033, .033, 0, dc, 4, .7);
    assert.ok(motion.dot < .017);
});

test('irregular attacks in continuous PCM launch at different intervals', () => {
    const rate = SAMPLE_RATE, dt = .025, count = rate * dt, motion = new Motion();
    const fft = new Spectrum();
    const score = [[.24, 110], [.57, 440], [.76, 660], [1.49, 220]];
    const fired = [];
    let lastWave = -Infinity;
    for (let frame = 0; frame < 88; frame++) {
        for (let j = 0; j < count; j++) {
            const t = (frame * count + j) / rate;
            let value = 0;
            for (const [start, hz] of score) {
                const age = t - start;
                if (age >= 0 && age < .14)
                    value += .35 * Math.sin(2 * Math.PI * hz * age) *
                        Math.min(age * 250, 1) * Math.exp(-age * 19);
            }
            fft.push(value, value);
        }
        const now = (frame + 1) * dt;
        motion.step('center-waves', now, dt, .3, fft.read(), 4, .7);
        if (motion.lastWave !== lastWave) fired.push(lastWave = motion.lastWave);
    }
    assert.equal(fired.length, score.length, JSON.stringify(fired));
    for (let i = 0; i < score.length; i++)
        assert.ok(fired[i] >= score[i][0] && fired[i] < score[i][0] + .15, JSON.stringify(fired));
    assert.ok(fired[3] - fired[2] > 2 * (fired[2] - fired[1]));
});

test('wave covers the whole panel height, has a bright core and a fading wake', () => {
    const m = new Motion(), audio = signal(660), waves = [], dots = [], strokes = [];
    m.step('center-waves', 1, .033, .7, audio, 4, .7);
    m.draw({wave: (...args) => waves.push(args), dot: (...args) => dots.push(args)},
        'center-waves', 1.6, 1069, 36);
    assert.equal(waves.length, 2);
    const [x, y, side, tail, h, color, alpha] = waves[1];
    assert.ok(y - h < .6 && y + h > 35.4);
    assert.ok(tail > 100);
    assert.ok(dots[0][2] >= 3.8);
    const cr = {
        setSourceRGBA(_r, _g, _b, a) { this.alpha = a; },
        setLineWidth() {}, moveTo() {}, curveTo() {},
        stroke() { strokes.push(this.alpha); },
    };
    cairoPainter(cr).wave(x, y, side, tail, h, color, alpha);
    assert.equal(strokes.length, 16);
    assert.ok(strokes[1] < strokes[8] && strokes[8] < strokes.at(-1));
});

test('fast PCM attack available before the spectrum window fills; sustained note does not retrigger', () => {
    const transient = new AudioAttack();
    const spectrum = new Spectrum();
    const wave = new Motion();
    const output = [];
    for (let i = 0; i < SAMPLE_RATE; i++) {
        const value = .4 * Math.sin(2 * Math.PI * 440 * i / SAMPLE_RATE);
        transient.push(value, value, 4);
        if (i < FFT_SIZE / 2)
            spectrum.push(value, value);
        const strength = transient.take();
        if (strength) {
            const time = (i + 1) / SAMPLE_RATE;
            output.push(time);
            assert.equal(wave.step('center-waves', time, .016, 0, spectrum.read(), 4, .7, strength), true);
        }
    }
    assert.equal(output.length, 1);
    assert.ok(output[0] <= .0081);
    assert.equal(wave.waves.length, 1);
});

test('fast attack detector catches close uneven hits but stays silent on noise', () => {
    const detector = new AudioAttack();
    const onsets = [.24, .39, .77, .91];
    const hits = [];
    for (let i = 0; i < SAMPLE_RATE * 1.2; i++) {
        const t = i / SAMPLE_RATE;
        let wave = .0004 * Math.sin(2 * Math.PI * 3201.2 * t);
        for (const onset of onsets) {
            const age = t - onset;
            if (age >= 0 && age < .064)
                wave += .4 * Math.sin(2 * Math.PI * 95 * age) * Math.exp(-age * 38);
        }
        detector.push(wave, wave, 4);
        if (detector.take()) hits.push(t);
    }
    assert.equal(hits.length, onsets.length, JSON.stringify(hits));
    hits.forEach((t, i) => assert.ok(t >= onsets[i] - .001 && t - onsets[i] <= .017, JSON.stringify(hits)));
});

test('the later spectrum attack does not replay an already detected hit', () => {
    const m = new Motion();
    const tone = signal(440);
    m.step('center-waves', 1, .016, .3, null, 4, .7, .7);
    m.step('center-waves', 1.12, .016, .3, tone, 4, .7);
    assert.equal(m.waves.length, 1);
    m.step('center-waves', 1.14, .016, .3, null, 4, .7, .7);
    assert.equal(m.waves.length, 2);
});
