/**
 * Links that stay in the page's language. Pass a page id ("lut") instead of a path:
 *   <Link to="lut">LUT Studio</Link>  ->  /lut, /fr/lut or /zh/lut
 */
import type { ComponentProps } from "react";
import { Link as RLink, NavLink as RNavLink, useNavigate } from "react-router-dom";
import { pathFor, useLocale, type PageId } from ".";

type LinkProps = Omit<ComponentProps<typeof RLink>, "to"> & { to: PageId; search?: string };
type NavProps = Omit<ComponentProps<typeof RNavLink>, "to"> & { to: PageId };

export function Link({ to, search, ...rest }: LinkProps) {
  const l = useLocale();
  return <RLink to={pathFor(to, l) + (search ?? "")} {...rest} />;
}

export function NavLink({ to, ...rest }: NavProps) {
  const l = useLocale();
  return <RNavLink to={pathFor(to, l)} end={to === "home"} {...rest} />;
}

export function useGo() {
  const l = useLocale();
  const nav = useNavigate();
  return (to: PageId, search = "") => nav(pathFor(to, l) + search);
}
