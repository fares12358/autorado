// Black side menu + top bar, used by both the user area and the admin area.
import { useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { FiLogOut, FiMenu, FiX } from 'react-icons/fi';
import { Logo } from '../ui/index.js';

export function AppShell({ nav, email, badge, onLogout }) {
  const [open, setOpen] = useState(false);
  const link = ({ isActive }) =>
    `flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition ${isActive ? 'bg-acc text-ink font-semibold' : 'text-white/80 hover:bg-white/10'}`;
  return (
    <div className="min-h-screen md:grid md:grid-cols-[240px_1fr]">
      <aside className={`fixed inset-y-0 start-0 z-40 w-60 bg-side p-4 text-white transition-transform md:static md:translate-x-0 ${open ? 'translate-x-0' : '-translate-x-full rtl:translate-x-full'}`}>
        <div className="mb-6 flex items-center justify-between text-white">
          <Logo className="h-8" tone="dark" />
          <button className="md:hidden cursor-pointer" onClick={() => setOpen(false)} aria-label="Close menu"><FiX /></button>
        </div>
        <nav className="grid gap-1">
          {nav.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} className={link} onClick={() => setOpen(false)}>
              <Icon /> {label}
            </NavLink>
          ))}
        </nav>
      </aside>
      {open && <div className="fixed inset-0 z-30 bg-black/50 md:hidden" onClick={() => setOpen(false)} />}
      <div className="min-w-0">
        <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
          <button className="md:hidden grid size-10 place-items-center rounded-lg border border-line cursor-pointer" onClick={() => setOpen(true)} aria-label="Open menu"><FiMenu /></button>
          <div className="ms-auto flex items-center gap-3">
            {badge}
            <span className="hidden text-sm text-mut sm:inline">{email}</span>
            <button onClick={onLogout} className="flex items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm hover:border-acc-t cursor-pointer"><FiLogOut /> Sign out</button>
          </div>
        </header>
        <main className="w-full p-4 md:p-6"><Outlet /></main>
      </div>
    </div>
  );
}
