"use client";

import { motion, useReducedMotion } from "framer-motion";

const nodes = [
  { label: "INPUT", title: "curl / .har", detail: "real captures" },
  { label: "SANITIZE", title: "Parser & Redactor", detail: "tokens erased" },
  { label: "MODEL", title: "Endpoint Grouper", detail: "schema inferred" },
  { label: "EMIT", title: "Artifact Set", detail: "typed · mocked" },
  { label: "GATE", title: "verify / CI", detail: "drift classified" },
];

export function Architecture() {
  const reduced = useReducedMotion();
  return (
    <div className="architecture" data-inspect="Pipeline architecture" data-inspect-name="Pipeline">
      <div className="architecture-grid">
        {nodes.map((node, index) => (
          <div className="architecture-node" key={node.title}>
            <span>{String(index + 1).padStart(2, "0")} / {node.label}</span>
            <strong>{node.title}</strong>
            <small>{node.detail}</small>
            {index < nodes.length - 1 ? (
              <div className="connector" aria-hidden="true">
                <div />
                {!reduced ? (
                  <motion.i
                    animate={{ left: ["0%", "100%"] }}
                    transition={{ duration: 2.4, repeat: Infinity, ease: "linear", delay: index * 0.2 }}
                  />
                ) : null}
              </div>
            ) : null}
          </div>
        ))}
      </div>
      <div className="artifact-strip">
        <span>types.ts</span>
        <span>handlers.ts</span>
        <span>agent-context.md</span>
        <span>scenarios.json</span>
      </div>
    </div>
  );
}
