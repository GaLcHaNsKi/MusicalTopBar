// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Galchanskiy Studio

import {cairoPainter} from './cairoPainter.js';

// The compositor moves small cached surfaces; Cairo paints only on spawn,
// resize or pitch-color changes, not the entire top bar on every frame.
export class WaveLayer {
    constructor(root, createLayer, createArea) {
        this.root = root;
        this.createArea = createArea;
        this.width = this.height = 0;
        this.waves = [new Map(), new Map()];
        this.free = [[], []];
        this.halves = [createLayer(), createLayer()];
        for (const half of this.halves)
            root.add_child(half);
        this.dot = this._sprite(root, 36, 36, (p, color) => p.dot(18, 18, 4.8, color, 1));
        this.dot.area.set_pivot_point(.5, .5);
        this.painter = {wave: (...args) => this._wave(...args), dot: (...args) => this._dot(...args)};
    }

    _sprite(parent, width, height, paint) {
        const area = this.createArea();
        area.set_size(width, height);
        const sprite = {area, color: null};
        area.connect('repaint', () => {
            if (!sprite.color) return;
            const cr = area.get_context();
            try {
                paint(cairoPainter(cr), sprite.color);
            } finally {
                cr.$dispose();
            }
        });
        parent.add_child(area);
        area.hide();
        return sprite;
    }

    _resize(width, height) {
        if (width === this.width && height === this.height)
            return;
        for (let i = 0; i < 2; i++) {
            this.halves[i].destroy_all_children();
            this.waves[i].clear();
            this.free[i].length = 0;
        }
        this.width = width;
        this.height = height;
        this.mid = width / 2;
        this.tail = Math.ceil(Math.min(this.mid, 72 + width * .075));
        this.halves[0].set_size(this.mid, height);
        this.halves[1].set_size(width - this.mid, height);
        this.halves[1].translation_x = this.mid;
    }

    draw(motion, now, width, height) {
        if (width < 2 || height < 2) return;
        this._resize(width, height);
        this.frame = (this.frame ?? 0) + 1;
        motion.draw(this.painter, 'center-waves', now, width, height);
        for (let i = 0; i < 2; i++) {
            for (const [wave, sprite] of this.waves[i]) {
                if (sprite.seen !== this.frame) {
                    sprite.area.hide();
                    this.waves[i].delete(wave);
                    this.free[i].push(sprite);
                }
            }
        }
        if (this.dot.seen !== this.frame)
            this.dot.area.hide();
    }

    _paint(sprite, color) {
        sprite.area.show();
        if (sprite.color !== color) {
            sprite.color = color;
            sprite.area.queue_repaint();
        }
        sprite.seen = this.frame;
    }

    _wave(x, _y, side, tail, _h, color, alpha, wave) {
        if (tail < 1 || alpha < .01) return;
        const i = side === 1 ? 1 : 0;
        const padding = 23;
        const anchor = side === 1 ? this.tail + padding : padding;
        let sprite = this.waves[i].get(wave);
        if (!sprite) {
            const h = this.height / 2;
            const fullTail = this.tail;
            sprite = this.free[i].pop() ?? this._sprite(this.halves[i], fullTail + 2 * padding, this.height,
                (p, c) => p.wave(anchor, h, side, fullTail, h - .45, c, 1));
            this.waves[i].set(wave, sprite);
        }
        sprite.area.translation_x = x - (i ? this.mid : 0) - anchor;
        sprite.area.opacity = Math.round(255 * Math.min(1, alpha));
        this._paint(sprite, color);
    }

    _dot(x, y, radius, color, alpha) {
        const area = this.dot.area;
        area.translation_x = x - 18;
        area.translation_y = y - 18;
        area.scale_x = area.scale_y = radius / 4.8;
        area.opacity = Math.round(255 * Math.min(1, alpha));
        this._paint(this.dot, color);
    }
}
