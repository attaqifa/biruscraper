'use client';

import { useState } from 'react';
import { Monitor, Moon, Palette, Sun } from 'lucide-react';
import { SettingRow } from './setting-row';

// The boot script in layout.tsx applies the choice; this only stores it and asks for a re-apply.
type Theme = 'system' | 'light' | 'dark';
const choices = [['system', 'Ikuti perangkat', Monitor], ['light', 'Terang', Sun], ['dark', 'Gelap', Moon]] as const;
function saved(): Theme {
  try {
    const value = localStorage.getItem('theme');
    return value === 'system' || value === 'dark' ? value : 'light';
  } catch { return 'light'; }
}

export function ThemeSetting() {
  const [theme, setTheme] = useState(saved);
  function choose(next: Theme) {
    setTheme(next);
    try {
      if (next === 'light') localStorage.removeItem('theme');
      else localStorage.setItem('theme', next);
    } catch { /* Storage blocked: the choice still applies until the page reloads. */ }
    window.dispatchEvent(new CustomEvent('themechange', { detail: next }));
  }
  return <SettingRow icon={Palette} title="Tampilan" status={choices.find(([value]) => value === theme)![1]}>
    <div className="theme-choice" role="radiogroup" aria-label="Tampilan">
      {choices.map(([value, label, Icon]) => <label key={value}>
        <input type="radio" name="theme" value={value} checked={theme === value} onChange={() => choose(value)}/>
        <Icon size={16} aria-hidden="true"/>{label}</label>)}
    </div></SettingRow>;
}
