import { useEffect, useRef } from "react";
import { useT } from "../i18n";

export function ChartCanvas({ img, label, smooth = false }: { img: ImageData; label?: string; smooth?: boolean }) {
  const t = useT();
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    c.width = img.width;
    c.height = img.height;
    c.getContext("2d")?.putImageData(img, 0, 0);
  }, [img]);
  return <canvas ref={ref} role="img" aria-label={label ?? t("The blank colour chart")} className={`block w-full ${smooth ? "" : "pixelated aspect-square"}`}
      style={smooth ? { aspectRatio: `${img.width} / ${img.height}` } : undefined} />;
}
