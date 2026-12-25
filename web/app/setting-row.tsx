import type { ReactNode } from 'react';
import { ChevronDown, type LucideIcon } from 'lucide-react';

/** One line of the Akun menu: name and status when closed, the controls when open. Only one row is open at a time. */
export function SettingRow({ icon: Icon, title, status, on, warn, open, className, children }: {
  icon: LucideIcon; title: string; status: ReactNode; on?: boolean; warn?: boolean; open?: boolean; className?: string; children: ReactNode;
}) {
  return <section className={className}><details name="akun" open={open}>
    <summary><Icon size={20} aria-hidden="true"/><span><h2>{title}</h2>
      <small className={warn ? 'warn' : on ? 'on' : undefined}>{status}</small></span><ChevronDown size={18} aria-hidden="true"/></summary>
    <div className="setting-body">{children}</div>
  </details></section>;
}
