import { LEVEL, LOGO_WIDTH, STROKE, VALLEY, WORDMARK, WORDMARK_BASELINE, WORDMARK_X } from "./logo-paths";

/* The QalaAir mark: a cross section of the Almaty basin with the layer of air it holds.
   Drawn inline so the inks follow the theme. Geometry: docs/brand/BRAND.md. */

function Mark() {
  return (
    <g fill="none" strokeWidth={STROKE} strokeLinejoin="miter" strokeLinecap="butt">
      <path d={VALLEY} stroke="var(--primary)" />
      <path d={LEVEL} stroke="var(--secondary)" />
    </g>
  );
}

export function LogoMark({ size = 32, title }: { size?: number; title?: string }) {
  return (
    <svg data-logo="mark" width={size} height={size} viewBox="0 0 48 48" role={title ? "img" : undefined} aria-label={title}
      aria-hidden={title ? undefined : true} focusable="false">
      <Mark />
    </svg>
  );
}

export function LogoFull({ height = 28, title }: { height?: number; title?: string }) {
  return (
    <svg data-logo="full" height={height} width={(height * LOGO_WIDTH) / 48} viewBox={`0 0 ${LOGO_WIDTH} 48`} role={title ? "img" : undefined}
      aria-label={title} aria-hidden={title ? undefined : true} focusable="false">
      <Mark />
      <path fill="var(--primary)" transform={`translate(${WORDMARK_X} ${WORDMARK_BASELINE})`} d={WORDMARK} />
    </svg>
  );
}
