"use client";

import { useState } from "react";

type DriftOption = "remove" | "type" | "add";

export function VerifyLab() {
  const [changes, setChanges] = useState<Record<DriftOption, boolean>>({
    remove: false,
    type: false,
    add: false,
  });
  const [strict, setStrict] = useState(false);
  const breaking = changes.remove || changes.type;
  const additive = changes.add;
  const exitCode = breaking || (strict && additive) ? 1 : 0;
  const toggle = (key: DriftOption) => setChanges((state) => ({ ...state, [key]: !state[key] }));

  return (
    <div className="verify-lab" data-inspect="Schema drift simulator" data-inspect-name="Verify Lab">
      <div className="verify-controls">
        <span className="mono-label">MUTATE RESPONSE</span>
        <Toggle checked={changes.remove} onChange={() => toggle("remove")} label="Remove required field (airports)" kind="breaking" />
        <Toggle checked={changes.type} onChange={() => toggle("type")} label="Change field type (code: string → number)" kind="breaking" />
        <Toggle checked={changes.add} onChange={() => toggle("add")} label="Add optional field (timezone)" kind="additive" />
        <div className="strict-rule" />
        <button type="button" className={`strict-toggle ${strict ? "on" : ""}`} onClick={() => setStrict((value) => !value)} aria-pressed={strict}>
          <span>--strict</span><i><b /></i>
        </button>
      </div>
      <div className="terminal">
        <div className="terminal-head">
          <div><i /><i /><i /></div>
          <span>curly verify — contract gate</span>
          <b className={exitCode === 0 ? "clean" : "failed"}>exit {exitCode}</b>
        </div>
        <pre>
          <span className="prompt">$</span> curly verify scenarios.json response.json{strict ? " --strict" : ""}{"\n\n"}
          {!breaking && !additive ? <span>GET /nearby-service/autoSuggest: clean{"\n"}✓ No schema changes detected.</span> : null}
          {changes.remove ? <span className="breaking">BREAKING $.airports: required field was removed{"\n"}</span> : null}
          {changes.type ? <span className="breaking">BREAKING $.code: type changed from string to number{"\n"}</span> : null}
          {changes.add ? <span className="additive">ADDITIVE $.timezone: new field was added{"\n"}</span> : null}
          {breaking || additive ? <span className={exitCode === 1 ? "breaking" : "additive"}>{"\n"}Process exited with code {exitCode}{strict && additive && !breaking ? " (--strict promoted additive drift)" : ""}</span> : null}
        </pre>
      </div>
    </div>
  );
}

function Toggle({ checked, onChange, label, kind }: { checked: boolean; onChange: () => void; label: string; kind: "breaking" | "additive" }) {
  return (
    <button type="button" className="drift-toggle" aria-pressed={checked} onClick={onChange}>
      <i className={checked ? `checked ${kind}` : ""}>{checked ? "×" : ""}</i>
      <span>{label}</span>
    </button>
  );
}
