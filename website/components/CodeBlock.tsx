"use client";

import { CopyButton } from "./CopyButton";

export function CodeBlock({
  code,
  label,
  language,
}: {
  code: string;
  label: string;
  language: string;
}) {
  return (
    <div className="code-block" data-language={language} aria-label={label}>
      <div className="code-head">
        <span>{label}</span>
        <CopyButton value={code} label="Copy code" />
      </div>
      <pre><code>{code}</code></pre>
    </div>
  );
}
