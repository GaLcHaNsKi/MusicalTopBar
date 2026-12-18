// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Galchanskiy Studio

function ink(cr, color, alpha) {
    cr.setSourceRGBA(...color, alpha);
}

export function cairoPainter(cr) {
    return {
        dot(x, y, radius, c, a) {
            for (const [multiplier, opacity] of [[2.7, .065], [1.9, .13], [1.38, .27], [1, .94]]) {
                ink(cr, c, a * opacity);
                cr.arc(x, y, radius * multiplier, 0, 2 * Math.PI);
                cr.fill();
            }
            ink(cr, c.map(value => .67 + .33 * value), a * .94);
            cr.arc(x - radius * .12, y - radius * .14, radius * .63, 0, 2 * Math.PI);
            cr.fill();
        },
        wave(x, y, side, tail, h, c, a) {
            if (tail < 1 || a < .01)
                return;
            const bend = Math.min(21, h * .78, tail * .58);
            const arc = (tip, height, width, color, opacity) => {
                ink(cr, color, opacity * a);
                cr.setLineWidth(width);
                const back = tip - side * bend;
                const forward = tip + side * bend / 3;
                cr.moveTo(back, y - height);
                cr.curveTo(forward, y - height * .62, forward, y + height * .62, back, y + height);
                cr.stroke();
            };
            // A sequence of increasingly transparent arches makes a soft wake.
            for (let i = 12; i > 0; i--) {
                const t = i / 12;
                const tip = x - side * tail * t;
                arc(tip, h * (1 - t * .26), 2 + 4 * t, c, .31 * (1 - t) ** 1.65);
            }
            // Wide glow, saturated rim, then a pale sharp leading edge.
            arc(x, h, 13, c, .10);
            arc(x, h, 7, c, .28);
            arc(x, h, 3.5, c, .72);
            arc(x, h, 1.25, c.map(value => .46 + .54 * value), .98);
        },
        bar(x, bottom, w, h, c, a) {
            ink(cr, c, a * .3);
            cr.rectangle(x, bottom - h, w, h);
            cr.fill();
            ink(cr, c, a * .63);
            cr.rectangle(x, bottom - h, w, Math.min(h, 3.5));
            cr.fill();
            ink(cr, c, a);
            cr.rectangle(x, bottom - h, w, Math.min(h, 1.3));
            cr.fill();
        },
    };
}
