/* QalaAir mark. A ridge line (the Ile Alatau behind Almaty), a horizontal lid above it (the winter
   temperature inversion that traps the city's air), and one measuring point beneath the lid.
   Drawn as strokes so it holds at 16px and prints in one colour. */
export function LogoMark({ size = 30, title = "QalaAir" }: { size?: number; title?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" role="img" aria-label={title} fill="none">
      <rect x="1" y="1" width="30" height="30" stroke="currentColor" strokeWidth="1.5" />
      <path d="M5 11.5H27" stroke="currentColor" strokeWidth="2.25" strokeLinecap="square" />
      <path d="M4 25.5L10.5 17.5L14 21L19.5 14.5L28 25.5" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="miter" />
      <circle cx="14" cy="27" r="1.6" fill="currentColor" />
    </svg>
  );
}
