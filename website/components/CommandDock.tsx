"use client";

import { ArrowDown, Command, ExternalLink, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

const install = "npx --package=curly-api-scenarios curly";

type Action = { label: string; detail: string; shortcut: string; run: () => void };

export function CommandDock() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState(0);
  const [copied, setCopied] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const actions = useMemo<Action[]>(() => [
    { label: "Copy npx command", detail: install, shortcut: "C", run: copyInstall },
    { label: "Open Quickstart", detail: "Jump to Why Curly", shortcut: "1", run: () => jump("why-curly") },
    { label: "Open Playground", detail: "Run scenario states", shortcut: "2", run: () => jump("playground") },
    { label: "Open Verify Lab", detail: "Simulate CI drift", shortcut: "3", run: () => jump("verify-lab") },
    { label: "Toggle Inspector", detail: "Technical X-ray mode", shortcut: "X", run: () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "x" })) },
    { label: "View on npm", detail: "curly-api-scenarios", shortcut: "N", run: () => window.open("https://www.npmjs.com/package/curly-api-scenarios", "_blank", "noopener") },
    { label: "View on GitHub", detail: "highonranking/curly", shortcut: "G", run: () => window.open("https://github.com/highonranking/curly", "_blank", "noopener") },
  ], []);
  const filtered = actions.filter((action) => `${action.label} ${action.detail}`.toLowerCase().includes(query.toLowerCase()));

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((value) => !value);
      } else if (event.key === "/" && !(event.target instanceof HTMLInputElement) && !(event.target instanceof HTMLTextAreaElement)) {
        event.preventDefault();
        setOpen(true);
      } else if (event.key === "Escape") {
        setOpen(false);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (open) {
      setQuery("");
      setSelected(0);
      window.setTimeout(() => input.current?.focus(), 0);
    }
  }, [open]);

  async function copyInstall() {
    try {
      await navigator.clipboard.writeText(install);
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = install;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      textarea.remove();
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  }

  function execute(index: number) {
    filtered[index]?.run();
    setOpen(false);
  }

  return (
    <>
      <nav className="command-dock" aria-label="Quick navigation">
        <button type="button" onClick={() => setOpen(true)}><Command size={13} /> <span className="desktop-label">Command palette</span><kbd>⌘K</kbd></button>
        <a href="#why-curly">Quickstart</a>
        <a href="#playground">Playground</a>
        <a href="#verify-lab">Verify Lab</a>
        <a href="https://www.npmjs.com/package/curly-api-scenarios" target="_blank" rel="noreferrer">npm</a>
        <a href="https://github.com/highonranking/curly" target="_blank" rel="noreferrer">GitHub</a>
      </nav>
      {open ? (
        <div className="palette-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setOpen(false); }}>
          <div className="palette" role="dialog" aria-modal="true" aria-label="Command palette">
            <div className="palette-search">
              <Search size={17} />
              <input ref={input} value={query} onChange={(event) => { setQuery(event.target.value); setSelected(0); }} onKeyDown={(event) => {
                if (event.key === "ArrowDown") { event.preventDefault(); setSelected((index) => Math.min(index + 1, filtered.length - 1)); }
                if (event.key === "ArrowUp") { event.preventDefault(); setSelected((index) => Math.max(index - 1, 0)); }
                if (event.key === "Enter") { event.preventDefault(); execute(selected); }
              }} placeholder="Type a command or section…" aria-label="Search commands" />
              <button type="button" onClick={() => setOpen(false)} aria-label="Close command palette"><X size={16} /></button>
            </div>
            <div className="palette-list">
              {filtered.length === 0 ? <p>No commands found.</p> : filtered.map((action, index) => (
                <button type="button" key={action.label} className={selected === index ? "selected" : ""} onMouseEnter={() => setSelected(index)} onClick={() => execute(index)}>
                  <span><strong>{action.label}</strong><small>{action.detail}</small></span><kbd>{action.shortcut}</kbd>
                </button>
              ))}
            </div>
            <div className="palette-footer"><span><ArrowDown size={12} /> Navigate</span><span>Enter Run</span><span>Esc Close</span></div>
          </div>
        </div>
      ) : null}
      {copied ? <div className="global-toast" role="status">Copied npx command</div> : null}
    </>
  );
}

function jump(id: string) {
  document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
}
