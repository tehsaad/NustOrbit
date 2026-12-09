export function OrbitMark({ className = "size-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <ellipse cx="16" cy="16" rx="13.5" ry="6.5" transform="rotate(-28 16 16)" className="fill-none stroke-primary" strokeWidth="1.8" />
      <circle cx="16" cy="16" r="6" fill="var(--marigold)" />
      <circle cx="27.4" cy="10.2" r="2.4" className="fill-primary" />
    </svg>
  );
}
