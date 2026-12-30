import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Logo } from '../ui/index.js';

export function AuthLayout({ title, subtitle, children, footer }) {
  return (
    <div className="grid min-h-screen place-items-center bg-card2 p-4">
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-md">
        <Link to="/" className="mb-6 flex justify-center"><Logo className="h-9" /></Link>
        <div className="rounded-2xl border border-line bg-card p-6 shadow-sm">
          <h1 className="text-xl">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-mut">{subtitle}</p>}
          <div className="mt-5 grid gap-4">{children}</div>
        </div>
        {footer && <div className="mt-4 text-center text-sm text-mut">{footer}</div>}
      </motion.div>
    </div>
  );
}
