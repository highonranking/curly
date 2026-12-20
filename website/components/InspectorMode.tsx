"use client";

import { useEffect, useRef, useState } from "react";
import { ModeToggle } from "./ModeToggle";

type Region = { name: string; width: number; height: number; left: number; top: number };

export function InspectorMode() {
  const [active, setActive] = useState(false);
  const [regions, setRegions] = useState<Region[]>([]);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [fps, setFps] = useState<number | null>(null);
  const [fcp, setFcp] = useState<number | null>(null);
  const [domReady, setDomReady] = useState<number | null>(null);
  const frame = useRef<number | null>(null);
  const observer = useRef<ResizeObserver | null>(null);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key.toLowerCase() === "x" && !event.metaKey && !event.ctrlKey && !(event.target instanceof HTMLInputElement) && !(event.target instanceof HTMLTextAreaElement)) {
        setActive((value) => !value);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!active) {
      observer.current?.disconnect();
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      setRegions([]);
      setFps(null);
      return;
    }

    document.documentElement.classList.add("inspector-active");
    const measure = () => {
      setViewport({ width: window.innerWidth, height: window.innerHeight });
      setRegions(
        Array.from(document.querySelectorAll<HTMLElement>("[data-inspect]")).map((element) => {
          const rect = element.getBoundingClientRect();
          return {
            name: element.dataset.inspectName ?? element.dataset.inspect ?? "Region",
            width: Math.round(rect.width),
            height: Math.round(rect.height),
            left: Math.round(rect.left),
            top: Math.round(rect.top + window.scrollY),
          };
        }),
      );
    };
    observer.current = new ResizeObserver(measure);
    document.querySelectorAll("[data-inspect]").forEach((element) => observer.current?.observe(element));
    window.addEventListener("resize", measure);
    let queued = false;
    const onScroll = () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        measure();
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    measure();

    const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    setDomReady(nav ? Math.round(nav.domContentLoadedEventEnd) : Math.round(performance.now()));
    const paint = performance
      .getEntriesByType("paint")
      .find((entry) => entry.name === "first-contentful-paint");
    setFcp(paint ? Math.round(paint.startTime) : null);
    let last = performance.now();
    let samples = 0;
    let elapsed = 0;
    const tick = (time: number) => {
      elapsed += time - last;
      last = time;
      samples += 1;
      if (elapsed >= 1000) {
        setFps(Math.round((samples * 1000) / elapsed));
        elapsed = 0;
        samples = 0;
      }
      frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);

    return () => {
      document.documentElement.classList.remove("inspector-active");
      observer.current?.disconnect();
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", onScroll);
    };
  }, [active]);

  const breakpoint = viewport.width < 640 ? "XS" : viewport.width < 1024 ? "MD" : "XL";
  return (
    <>
      <div className="inspector-toggle">
        <ModeToggle inspector={active} onToggle={() => setActive((value) => !value)} />
      </div>
      {active ? (
        <>
          <div className="inspector-strip">
            <span>INSPECTOR / X</span>
            <span>{viewport.width}×{viewport.height}</span>
            <span>BP {breakpoint}</span>
            <span>FCP {fcp === null ? "—" : `${fcp}ms`}</span>
            <span>DOM {domReady ?? "—"}ms</span>
            <span>{fps ?? "—"} FPS</span>
          </div>
          <div className="inspector-overlays" aria-hidden="true">
            {regions.map((region) => (
              <div key={`${region.name}-${region.top}`} className="inspector-region" style={{ left: region.left, top: region.top, width: region.width, height: region.height }}>
                <span>{region.name} · {region.width}×{region.height}</span>
              </div>
            ))}
          </div>
        </>
      ) : null}
    </>
  );
}
