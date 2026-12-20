import { ArrowDownRight, ArrowRight, Code2 } from "lucide-react";
import { Architecture } from "./Architecture";
import { CommandDock } from "./CommandDock";
import { CopyButton } from "./CopyButton";
import { InspectorMode } from "./InspectorMode";
import { PointerCard } from "./PointerCard";
import { Reveal } from "./Reveal";
import { VerifyLab } from "./VerifyLab";
import { Workbench } from "./Workbench";

const install = "npx --package=curly-api-scenarios curly";

export default function CurlySite() {
  return (
    <main className="site-shell">
      <div className="grain" aria-hidden="true" />
      <div className="viewport-frame" aria-hidden="true"><i /><i /><i /><i /></div>
      <InspectorMode />
      <CommandDock />

      <section className="hero section" aria-labelledby="hero-title">
        <header className="hero-nav">
          <a className="wordmark" href="#top" aria-label="Curly home">CURLY <span>v0.1.0</span></a>
          <div className="top-meta">DETERMINISTIC CLI / ENGINEERING DOSSIER 001</div>
        </header>

        <div id="top" className="hero-body" data-inspect="Hero editorial" data-inspect-name="Hero">
          <p className="eyebrow hero-reveal">
            ZERO LLM <b>·</b> DETERMINISTIC <b>·</b> OPEN SOURCE <b>·</b> MIT
          </p>
          <h1 id="hero-title" className="hero-reveal hero-reveal-title">
            Turn real traffic into<br /><em>deterministic contracts</em><br />before mocks rot.
          </h1>
          <div className="hero-lower hero-reveal hero-reveal-lower">
            <p>Generate typed scenarios from curl. Import real browser traffic. Verify every response against the contract—without a model, API key, or network service.</p>
            <div className="hero-actions">
              <div className="install-pill"><code>{install}</code><CopyButton value={install} /></div>
              <a className="text-link" href="#playground">Try the live workbench <ArrowDownRight size={17} /></a>
              <a className="text-link muted" href="https://github.com/highonranking/curly" target="_blank" rel="noreferrer">GitHub <Code2 size={16} /></a>
            </div>
          </div>
        </div>

        <div className="telemetry-rail" data-inspect="Release metrics" data-inspect-name="Telemetry">
          <span><strong>0</strong> LLM calls</span>
          <span><strong>3</strong> CLI subcommands</span>
          <span><strong>23</strong> core tests</span>
          <span><strong>5</strong> Vitest / MSW tests</span>
          <a href="#why-curly" aria-label="Scroll to workflow">SCROLL <ArrowDownRight size={14} /></a>
        </div>
      </section>

      <section id="why-curly" className="section dossier-section">
        <SectionHeading index="01" kicker="WHY CURLY" title="Mocking is a copied shape. Contracts are a discipline." />
        <div className="comparison-labels"><span>MANUAL MOCKING</span><span>CURLY PIPELINE</span></div>
        <Reveal className="comparison-grid">
          <div className="manual-panel">
            <p>A response pasted once, edited forever.</p>
            <ol>
              <li><span>Capture</span> Screenshot, curl, or half-remembered payload</li>
              <li><span>Guess</span> Optional fields and undocumented error states</li>
              <li><span>Drift</span> Frontend fixtures outlive backend behavior</li>
              <li><span>Repair</span> Debug the mock instead of the product</li>
            </ol>
          </div>
          <div className="pipeline-panel">
            <WorkflowCard number="01" command="generate" description="curl + JSON fixtures become typed unions, MSW handlers, and agent context." receipt={"$ curly generate request.curl --response response.json\n→ scenarios.json · types.ts · handlers.ts · agent-context.md"} />
            <WorkflowCard number="02" command="import" description="HAR traffic is filtered, grouped, deduplicated, and scrubbed into one contract." receipt={"$ curly import network.har --include \"/api/\" --output .api-scenarios\n→ static assets skipped · identical variants deduplicated"} />
            <WorkflowCard number="03" command="verify" description="Fresh responses meet the stored schema—or break CI with an exact diff." receipt={"$ curly verify scenarios.json response.json --strict\nBREAKING $.airports: required field was removed\nexit 1"} />
            <WorkflowCard number="04" command="redaction" description="Sensitive headers, request bodies, queries, and responses never leave as raw fixture data." receipt={"authorization · cookie · set-cookie → [REDACTED]\npassword · token · api_key → {{PLACEHOLDER}}"} />
          </div>
        </Reveal>
      </section>

      <section id="architecture" className="section architecture-section">
        <SectionHeading index="02" kicker="SYSTEM ARCHITECTURE" title="A compiler, not a mock generator." />
        <Reveal><Architecture /></Reveal>
        <Reveal className="engineering-notes">
          <Note label="CONSTRAINT" title="No model. No service.">Every transformation is a deterministic local function. A fixture produces the same schema and scenario IDs on every machine.</Note>
          <Note label="DECISION" title="One shared pipeline.">Curl and HAR import converge on request variants before grouping, inference, and artifact generation.</Note>
          <Note label="TRADEOFFS" title="Observed truth, not invention.">Curly infers only from committed fixtures. Undocumented domain rules remain explicit additions.</Note>
          <Note label="FAILURE HANDLING" title="Exit codes are the contract.">Verify exits 0 for clean/additive drift and 1 for breaking drift—or additive drift under strict mode.</Note>
          <Note label="MEASURED IMPACT" title="0 round trips. 3 commands.">A generated contract can be consumed by browsers, tests, agents, and CI without network access.</Note>
        </Reveal>
      </section>

      <section id="playground" className="section">
        <SectionHeading index="03" kicker="LIVE PLAYGROUND" title="See one capture become a working contract." />
        <Reveal><Workbench /></Reveal>
      </section>

      <section id="verify-lab" className="section">
        <SectionHeading index="04" kicker="VERIFY LAB" title="Turn API drift into a deterministic CI signal." />
        <Reveal><VerifyLab /></Reveal>
      </section>

      <footer className="section closing" id="ship-it">
        <div className="section-code">05 / SHIP IT</div>
        <h2>Stop guessing<br /><em>mock shapes.</em></h2>
        <div className="closing-command">
          <code>npx --package=curly-api-scenarios curly --help</code>
          <CopyButton value="npx --package=curly-api-scenarios curly --help" />
        </div>
        <div className="footer-links">
          <a href="https://www.npmjs.com/package/curly-api-scenarios" target="_blank" rel="noreferrer">npm / package <ArrowRight size={14} /></a>
          <a href="https://github.com/highonranking/curly" target="_blank" rel="noreferrer">GitHub / source <ArrowRight size={14} /></a>
          <a href="https://github.com/highonranking/curly/blob/main/CHANGELOG.md#010" target="_blank" rel="noreferrer">v0.1.0 / changelog <ArrowRight size={14} /></a>
        </div>
        <div className="footer-meta"><span>CURLY · MIT</span><span>ZERO LLM. ZERO GUESSWORK.</span><span>2026</span></div>
      </footer>
    </main>
  );
}

function SectionHeading({ index, kicker, title }: { index: string; kicker: string; title: string }) {
  return <div className="section-heading"><span>{index} / {kicker}</span><h2>{title}</h2><div /></div>;
}

function WorkflowCard({ number, command, description, receipt }: { number: string; command: string; description: string; receipt: string }) {
  return (
    <PointerCard className="workflow-card" >
      <div className="workflow-top"><span>{number}</span><code>{command}</code></div>
      <p>{description}</p>
      <details><summary>Technical receipt <ArrowDownRight size={14} /></summary><pre>{receipt}</pre></details>
    </PointerCard>
  );
}

function Note({ label, title, children }: { label: string; title: string; children: React.ReactNode }) {
  return <article className="engineering-note"><span>{label}</span><h3>{title}</h3><p>{children}</p></article>;
}
