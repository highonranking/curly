"use client";

import { ScanLine } from "lucide-react";

export function ModeToggle({
  inspector,
  onToggle,
}: {
  inspector: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className="mode-switch"
      onClick={onToggle}
      aria-pressed={inspector}
      aria-label="Toggle Inspector X-ray mode"
    >
      <span className={inspector ? "" : "is-active"}>Editorial</span>
      <span className={inspector ? "is-active" : ""}>
        <ScanLine size={13} />
        Inspector
      </span>
    </button>
  );
}
