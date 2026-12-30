import { AnimatePresence, motion } from 'framer-motion';
import { FiX } from 'react-icons/fi';

export function Modal({ open, title, onClose, children }) {
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
          <motion.div role="dialog" aria-modal="true" aria-label={title}
            className="max-h-[90vh] w-full max-w-lg overflow-auto rounded-2xl border border-line bg-card p-5 shadow-2xl"
            initial={{ y: 16, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 16, opacity: 0 }} onClick={(e) => e.stopPropagation()}>
            <header className="mb-4 flex items-center justify-between">
              <h2 className="text-lg">{title}</h2>
              <button onClick={onClose} aria-label="Close" className="grid size-9 place-items-center rounded-lg hover:bg-card2 cursor-pointer"><FiX /></button>
            </header>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
