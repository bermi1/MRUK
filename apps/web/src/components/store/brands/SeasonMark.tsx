/**
 * Christmas lockup beside the header logo (the logo file is untouched): the "doorway of light" glyph,
 * a fine gold arch with a star, and a small label. Decorative; the logo link keeps its own name.
 */
export function SeasonMark({ label }: { label: string }) {
  return (
    <span className="season-mark" data-testid="season-mark" aria-hidden="true">
      <svg viewBox="0 0 28 38" width="15" height="20" focusable="false">
        <path d="M3.5 37.5V14.5a10.5 10.5 0 0 1 21 0v23" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <path fill="currentColor" transform="translate(14 17) scale(.48)" d="M0-12C.55-3.2 1.1-1.1 8.5 0 1.1 1.1.55 3.2 0 12-.55 3.2-1.1 1.1-8.5 0-1.1-1.1-.55-3.2 0-12Z" />
      </svg>
      {label && <span className="season-mark-t">{label}</span>}
    </span>
  );
}
