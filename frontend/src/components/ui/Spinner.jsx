import { motion } from 'framer-motion';

export function Spinner({ size = 22 }) {
  return (
    <motion.span
      role="status" aria-label="Loading"
      className="inline-block rounded-full border-2 border-line border-t-acc"
      style={{ width: size, height: size }}
      animate={{ rotate: 360 }}
      transition={{ repeat: Infinity, ease: 'linear', duration: 0.8 }}
    />
  );
}
