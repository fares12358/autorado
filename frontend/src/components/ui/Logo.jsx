export function Logo({ className = 'h-8' }) {
  return (
    <span className={`inline-flex items-center gap-2 font-ui font-extrabold ${className}`}>
      <img src="/brand/mark.svg" alt="" className="h-full w-auto" />
      <span className="text-lg">Autorado</span>
    </span>
  );
}
