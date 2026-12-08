/** The four icons, inlined once; use as <svg><use href="#i-out" /></svg>. */
export function IconSprite() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true" focusable="false">
      <symbol id="i-out" viewBox="0 0 12 12">
        <path d="M3.5 2.5h6v6M9.5 2.5l-7 7" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="square" />
      </symbol>
      <symbol id="i-arrow" viewBox="0 0 16 12">
        <path d="M1 6h13M9.5 1.5 14 6l-4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="square" />
      </symbol>
      <symbol id="i-check" viewBox="0 0 12 12">
        <path d="M2 6.5 5 9.5l5-7" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="square" />
      </symbol>
      <symbol id="i-mark" viewBox="0 0 20 16">
        <path d="M0 12.5h20" fill="none" stroke="currentColor" strokeWidth="1.2" />
        <path d="M12.3 1v14.5" fill="none" stroke="currentColor" strokeWidth="2.4" />
      </symbol>
    </svg>
  );
}
