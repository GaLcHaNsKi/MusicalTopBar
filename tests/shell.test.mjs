import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

test('extension shows an input-transparent overlay and removes it on switch, lock and disable', async () => {
    let style = 'custom-style', now = 1, timer, settingCallback;
    const created = [];
    let repaintCount = 0;
    class DrawingArea {
        constructor(props) {
            Object.assign(this, props);
            this.children = [];
            created.push(this);
        }
        add_constraint(constraint) { this.constraint = constraint; }
        connect(_, cb) { this.repaint = cb; }
        hide() { this.visible = false; }
        show() { this.visible = true; }
        queue_repaint() { repaintCount++; this.repaint(this); }
        set_size(width, height) { Object.assign(this, {width, height}); }
        set_pivot_point() {}
        add_child(child) { this.children.push(child); }
        destroy_all_children() { this.children.forEach(child => child.destroy()); this.children = []; }
        get_context() { return new Proxy({}, {get: () => () => {}}); }
        get_surface_size() { return [800, 32]; }
        destroy() { this.destroyed = true; this.destroy_all_children(); }
    }
    const parent = {insert_child_above(child, sibling) { assert.equal(sibling, panelBox); }};
    const panelBox = {mapped: true, width: 800, height: 32, get_parent: () => parent, bind_property() { return {unbind() {}}; }};
    const Main = {
        layoutManager: {panelBox},
        sessionMode: {isLocked: false, isGreeter: false},
        panel: {mapped: true, get_style: () => style, set_style: value => { style = value; }},
    };
    const values = {'effect': 'center-waves', 'primary-color': '#985bff', 'secondary-color': '#189ee8', sensitivity: 4, smoothing: .7};
    const settings = {
        get_string: key => values[key], get_double: key => values[key],
        connect: (_, f) => { settingCallback = f; return 2; }, disconnect: () => {},
    };
    class Extension { getSettings() { return settings; } }
    const bindings = {
        Main, Extension,
        Gio: {Cancellable: class { cancel() {} }},
        GLib: {
            find_program_in_path: () => '/usr/bin/parec', get_monotonic_time: () => now * 1e6,
            timeout_add: (_, __, f) => { timer = f; return 1; }, source_remove: () => {},
        },
        St: {DrawingArea, Widget: DrawingArea},
        Clutter: {FixedLayout: class {}, BindConstraint: class {constructor(input) { Object.assign(this, input); }}, BindCoordinate: {ALL: 1}},
        GObject: {BindingFlags: {SYNC_CREATE: 1}},
    };
    globalThis.testGnome = bindings;
    try {
        let code = await readFile(new URL('../extension.js', import.meta.url), 'utf8');
        code = code.replace(/^import .*?(?:'gi:.*?'|'resource:.*?');\n/gm, '');
        code = code.replace(/'\.\/([^']+)'/g, (_, name) => JSON.stringify(new URL('../' + name, import.meta.url).href));
        code = 'const {Main, Extension, Gio, GLib, St, Clutter, GObject} = globalThis.testGnome;\n' + code;
        const {default: TopBar} = await import('data:text/javascript,' + encodeURIComponent(code));
        const ext = new TopBar();
        ext.enable();
        const state = ext._state;
        state.process = {force_exit() {}};
        function tone(f) {
            for (let i = 0; i < 2048; i++) {
                const s = .4 * Math.sin(2 * Math.PI * f * i / 16000);
                state.spectrum.push(s, s);
            }
            now += .033;
            state.level = .3;
            timer();
        }
        tone(440);
        assert.equal(created.length, 4);
        now += .033;
        timer();
        assert.equal(created.length, 6); // paired textures created on the first visible frame
        const totalAfterPaint = repaintCount;
        const before = created[4].translation_x;
        for (let i = 0; i < 12; i++) { now += .016; timer(); }
        assert.equal(repaintCount, totalAfterPaint);
        assert.notEqual(created[4].translation_x, before);
        assert.equal(created[0].reactive, false);
        assert.equal(created[0].visible, true);
        assert.equal(style, 'custom-style');
        Main.sessionMode.isLocked = true;
        timer();
        assert.equal(created[0].visible, false);
        Main.sessionMode.isLocked = false;
        values.effect = 'equalizer';
        settingCallback();
        assert.equal(created[0].destroyed, true);
        tone(220);
        assert.equal(created.at(-1).visible, true);
        ext.disable();
        assert.ok(created.every(actor => actor.destroyed));
        assert.equal(style, 'custom-style');
    } finally {
        delete globalThis.testGnome;
    }
});
