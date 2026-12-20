"use client";

import { type CSSProperties, type ReactNode, useRef } from "react";

export function PointerCard({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  const element = useRef<HTMLDivElement>(null);

  return (
    <div
      ref={element}
      className={`pointer-card ${className}`}
      onPointerMove={(event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        event.currentTarget.style.setProperty("--pointer-x", `${event.clientX - rect.left}px`);
        event.currentTarget.style.setProperty("--pointer-y", `${event.clientY - rect.top}px`);
      }}
      style={{ "--pointer-x": "50%", "--pointer-y": "50%" } as CSSProperties}
    >
      {children}
    </div>
  );
}
