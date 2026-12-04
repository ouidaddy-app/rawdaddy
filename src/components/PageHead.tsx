import type { ReactNode } from "react";
import { useT } from "../i18n";
import { Link } from "../i18n/link";
import { Icon, type IconName } from "./icons";

/** The family's tool-page header: breadcrumb, icon tile, title and a one-line description. */
export function PageHead({
  icon,
  title,
  blurb,
  section,
  actions,
}: {
  icon: IconName;
  title: string;
  blurb: ReactNode;
  section?: string;
  actions?: ReactNode;
}) {
  const t = useT();
  return (
    <header className="mb-6">
      <nav aria-label={t("Breadcrumb")} className="crumbs">
        <Link to="home">{t("Home")}</Link>
        <Icon name="chevronRight" size={14} />
        <span>{section ?? t("Tools")}</span>
      </nav>
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-3">
        <span className="ws-icon">
          <Icon name={icon} size={24} />
        </span>
        <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-0.5">
          <h1 className="m-0 text-[clamp(1.6rem,3vw,2.15rem)] font-bold leading-[1.15] tracking-[-0.02em]">{title}</h1>
          <p className="m-0 text-[1.02rem] text-ink-2">{blurb}</p>
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
    </header>
  );
}
