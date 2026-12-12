export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <path d="M32 5C20.1 5 10.5 14.4 10.5 26.1 10.5 41.6 32 59 32 59S53.5 41.6 53.5 26.1C53.5 14.4 43.9 5 32 5Z" fill="#4285FF" />
      <path d="M20.5 18.5H28.6L32 12.5L35.4 18.5H43.5V25H35.6V39.5L32 45.5L28.4 39.5V25H20.5Z" fill="#F7F8FA" />
    </svg>
  );
}

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2 select-none" aria-label="GPSTorner">
      <LogoMark />
      {!compact && <span className="text-[15px] font-semibold tracking-[-0.02em]">GPS<span className="text-muted font-medium">Torner</span></span>}
    </span>
  );
}
