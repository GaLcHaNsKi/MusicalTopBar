// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Galchanskiy Studio

import Adw from 'gi://Adw';
import Gdk from 'gi://Gdk?version=4.0';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk?version=4.0';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

const EFFECTS = [
    ['center-waves', 'Center waves'],
    ['equalizer', 'Spectrum equalizer'],
    ['pulse', 'Color pulse'],
    ['gradient', 'Animated gradient'],
    ['edge', 'Edge lighting'],
    ['aurora', 'Aurora'],
    ['bass-surge', 'Bass surge'],
    ['stereo', 'Stereo drift'],
];

export default class MusicalTopBarPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        const page = new Adw.PreferencesPage({title: 'Musical Top Bar'});
        const appearance = new Adw.PreferencesGroup({title: 'Animation'});
        const response = new Adw.PreferencesGroup({title: 'Audio response'});
        page.add(appearance);
        page.add(response);
        window.add(page);

        const mode = new Adw.ComboRow({
            title: 'Effect',
            subtitle: 'Center waves use the strongest frequency; the equalizer shows frequency bands.',
            model: Gtk.StringList.new(EFFECTS.map(([, label]) => label)),
            selected: EFFECTS.findIndex(([value]) => value === settings.get_string('effect')),
        });
        mode.connect('notify::selected', () => {
            if (EFFECTS[mode.selected])
                settings.set_string('effect', EFFECTS[mode.selected][0]);
        });
        appearance.add(mode);

        for (const [key, title, fallback] of [
            ['primary-color', 'Primary color', '#985bff'],
            ['secondary-color', 'Secondary color', '#189ee8'],
        ]) {
            const color = new Gdk.RGBA();
            if (!color.parse(settings.get_string(key)))
                color.parse(fallback);
            const button = new Gtk.ColorButton({rgba: color, valign: Gtk.Align.CENTER, title});
            button.connect('color-set', () => {
                const {red, green, blue} = button.get_rgba();
                const hex = [red, green, blue].map(channel =>
                    Math.round(channel * 255).toString(16).padStart(2, '0')).join('');
                settings.set_string(key, `#${hex}`);
            });
            const row = new Adw.ActionRow({title, activatable_widget: button});
            row.add_suffix(button);
            appearance.add(row);
        }

        for (const [key, title, subtitle, min, max, step, digits] of [
            ['sensitivity', 'Sensitivity', 'Increase for quieter audio.', 0.5, 12, 0.5, 1],
            ['smoothing', 'Smoothing', 'Increase for slower changes.', 0.05, 0.95, 0.05, 2],
        ]) {
            const adjustment = new Gtk.Adjustment({
                lower: min, upper: max, step_increment: step, page_increment: step,
            });
            const row = new Adw.SpinRow({title, subtitle, adjustment, digits});
            settings.bind(key, row, 'value', Gio.SettingsBindFlags.DEFAULT);
            response.add(row);
        }
    }
}
