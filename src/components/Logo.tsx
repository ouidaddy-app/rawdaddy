/**
 * The family wordmark, built the way OuiDaddy's and StripDaddy's are: the first word in ink, "Daddy"
 * on a tag tipped up 2.5°, in Bricolage Grotesque 800 (cut to these letters: src/fonts/brand.woff2).
 * RAWDaddy's tag is chartreuse; OuiDaddy's keeps its red.
 */
export function Logo({ first = "RAW", small, oui }: { first?: string; small?: boolean; oui?: boolean }) {
  return (
    <span className={`logo-mark${small ? " small" : ""}${oui ? " oui" : ""}`} translate="no">
      <span>{first}</span>
      <span className="logo-tag">Daddy</span>
    </span>
  );
}
