/** GPSTorner design tokens – single source of truth for web, desktop (Tauri) and docs. Native apps mirror these in Swift/Kotlin. */
export const tokens = {
  color: {
    bg: '#0D0F12', secondary: '#14171B', surface: '#1A1D22', border: '#292D34',
    text: '#F7F8FA', textSecondary: '#A1A7B3', accent: '#4285FF', success: '#30D158', error: '#FF453A', warning: '#FF9F0A',
  },
  radius: { sm: 8, md: 12, lg: 16, xl: 22 },
  font: { sans: "Inter, Geist, -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI', Roboto, sans-serif", mono: "'Geist Mono', 'SF Mono', ui-monospace, Menlo, Consolas, monospace" },
} as const;
