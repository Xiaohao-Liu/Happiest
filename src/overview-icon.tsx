// Designed on a 16 px grid for the Space strip. The sparkle shares the bars' fill.
export function OverviewIcon() {
  return <svg viewBox="0 0 16 16" className="overview-icon" aria-hidden="true" focusable="false">
    <g fill="currentColor" stroke="none">
      <rect x="1" y="9" width="3" height="6" rx="1.35" />
      <rect x="6.5" y="6" width="3" height="9" rx="1.35" />
      <rect x="12" y="1" width="3" height="14" rx="1.35" />
      <path d="M3.6.5C4.1 2.9 4.7 3.5 7 4c-2.3.5-2.9 1.1-3.4 3.5C3.1 5.1 2.5 4.5.2 4 2.5 3.5 3.1 2.9 3.6.5Z" />
    </g>
  </svg>;
}
