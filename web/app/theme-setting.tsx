'use client';

import { useState } from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';

// The boot script in layout.tsx applies the choice; this only stores it and asks for a re-apply.
type Theme = 'system' | 'light' | 'dark';
const choices = [['system', 'Ikuti perangkat', Monitor], ['light', 'Terang', Sun], ['dark', 'Gelap', Moon]] as const;
function saved(): Theme {
  try {
    const value = localStorage.getItem('theme');
    return value === 'light' || value === 'dark' ? value : 'system';
  } catch { return 'system'; }
}

export function ThemeSetting() {
  const [theme, setTheme] = useState(saved);
  function choose(next: Theme) {
    setTheme(next);
    try {
      if (next === 'system') localStorage.removeItem('theme');
      else localStorage.setItem('theme', next);
    } catch { /* Storage blocked: the choice still applies until the page reloads. */ }
    window.dispatchEvent(new CustomEvent('themechange', { detail: next }));
  }
  return <section><h2 id="theme-heading">Tampilan</h2>
    <p>Tema mengikuti pengaturan perangkat kecuali kamu memilih terang atau gelap.</p>
    <div className="theme-choice" role="radiogroup" aria-labelledby="theme-heading">
      {choices.map(([value, label, Icon]) => <label key={value}>
        <input type="radio" name="theme" value={value} checked={theme === value} onChange={() => choose(value)}/>
        <Icon size={16} aria-hidden="true"/>{label}</label>)}
    </div></section>;
}
