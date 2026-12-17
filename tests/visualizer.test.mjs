import test from 'node:test';
import assert from 'node:assert/strict';
import {FFT_SIZE, SAMPLE_RATE, Motion, Spectrum, pitchColor} from '../visualizer.js';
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
