// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Galchanskiy Studio

function ink(cr, color, alpha) {
    cr.setSourceRGBA(...color, alpha);
}

export function cairoPainter(cr) {
    return {
        dot(x, y, radius, c, a) {
            ink(cr, c, a * .20);
            cr.arc(x, y, radius * 2.5, 0, 2 * Math.PI);
            cr.fill();
            ink(cr, c, a);
            cr.arc(x, y, radius, 0, 2 * Math.PI);
            cr.fill();
        },
        wave(x, y, side, tail, h, c, a) {
            if (tail < 1 || a < .01)
                return;
            // Fine luminous arcs lead; fading echoes trail toward the centre.
            for (let i = 4; i >= 0; i--) {
                const t = i * .14;
                const tip = x - side * tail * t;
                const curl = Math.min(tail * .31, 18) * (1 + t);
                ink(cr, c, a * (1 - t) ** 2 * (i === 0 ? 1 : .46));
                cr.setLineWidth(i === 0 ? 1.55 : 1.1);
                cr.moveTo(tip - side * curl, y - h);
                cr.curveTo(tip + side * curl * .30, y - h * .62,
                    tip + side * curl * .30, y + h * .62, tip - side * curl, y + h);
                cr.stroke();
            }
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
