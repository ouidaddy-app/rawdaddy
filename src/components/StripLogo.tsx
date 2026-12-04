/**
 * StripDaddy's app icon (the one on the home screen: stacked polaroids on red), served from this
 * site (public/apps/stripdaddy.png, 128 px) so nothing is fetched from StripDaddy's.
 */
export function StripLogo({ size = 40, className = "" }: { size?: number; className?: string }) {
  return (
    <img
      src="/apps/stripdaddy.png"
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      decoding="async"
      className={`rounded-[22%] shadow-[0_1px_2px_rgb(0_0_0/0.18)] ${className}`}
    />
  );
}
