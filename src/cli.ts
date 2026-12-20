#!/usr/bin/env node

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { buildProjectManifest } from "./contract.js";
import {
  generateAgentContext,
  generateMswHandlers,
  generateTypeDefinitions,
} from "./generators.js";
import { importHarFile } from "./import.js";
import { createCoverageReport } from "./scenarios.js";
import type { ProjectScenarioManifest } from "./types.js";
import { formatDriftReport, verifyScenarioFixture } from "./verify.js";

interface GenerateOptions {
  output: string;
  responses: string[];
}

async function main(): Promise<void> {
  const [command, ...arguments_] = process.argv.slice(2);
  if (
    command === undefined ||
    command === "--help" ||
    command === "-h" ||
    arguments_.includes("--help") ||
    arguments_.includes("-h")
  ) {
    printHelp();
    return;
  }

  if (command === "generate") {
    const { curlInputs, options } = parseGenerateArguments(arguments_);
    const manifest = await buildProjectManifest(curlInputs, {
      explicitResponses: options.responses,
    });
    await writeArtifacts(manifest, options.output);
    return;
  }

  if (command === "import") {
    const { harFile, output, include } = parseImportArguments(arguments_);
    const manifest = await importHarFile(
      harFile,
      include === undefined ? {} : { include },
    );
    await writeArtifacts(manifest, output);
    return;
  }

  if (command === "verify") {
    const { scenariosFile, responseFile, endpoint, strict } =
      parseVerifyArguments(arguments_);
    const { report, failed } = await verifyScenarioFixture(
      scenariosFile,
      responseFile,
      {
        strict,
        ...(endpoint === undefined ? {} : { endpoint }),
      },
    );
    process.stdout.write(formatDriftReport(report));
    if (failed) {
      process.exitCode = 1;
    }
    return;
  }

  throw new Error(`Unknown command: ${command}`);
}

async function writeArtifacts(
  manifest: ProjectScenarioManifest,
  outputOption: string,
): Promise<void> {
  const coverage = createCoverageReport(manifest);
  const output = path.resolve(outputOption);

  await mkdir(output, { recursive: true });
  await Promise.all([
    writeFile(
      path.join(output, "scenarios.json"),
      `${JSON.stringify(manifest, null, 2)}\n`,
    ),
    writeFile(
      path.join(output, "coverage.json"),
      `${JSON.stringify(coverage, null, 2)}\n`,
    ),
    writeFile(path.join(output, "handlers.ts"), generateMswHandlers(manifest)),
    writeFile(
      path.join(output, "types.ts"),
      generateTypeDefinitions(manifest),
    ),
    writeFile(
      path.join(output, "agent-context.md"),
      generateAgentContext(manifest),
    ),
    writeFile(
      path.join(output, "api-context.md"),
      generateAgentContext(manifest),
    ),
  ]);

  const scenarioCount = manifest.endpoints.reduce(
    (count, endpoint) => count + endpoint.scenarios.length,
    0,
  );
  process.stdout.write(
    `Generated ${scenarioCount} scenarios across ${manifest.endpoints.length} endpoints in ${output}\n`,
  );
}

function parseGenerateArguments(arguments_: string[]): {
  curlInputs: string[];
  options: GenerateOptions;
} {
  let output = ".api-scenarios";
  const responses: string[] = [];
  const curlInputs: string[] = [];

  for (let index = 0; index < arguments_.length; index += 1) {
    const argument = arguments_[index];
    if (argument === undefined) {
      continue;
    }
    if (argument === "--output" || argument === "-o") {
      const value = arguments_[index + 1];
      if (value === undefined) {
        throw new Error(`Missing value after ${argument}.`);
      }
      output = value;
      index += 1;
      continue;
    }
    if (argument === "--response") {
      const value = arguments_[index + 1];
      if (value === undefined) {
        throw new Error(`Missing value after ${argument}.`);
      }
      responses.push(value);
      index += 1;
      continue;
    }
    if (argument.startsWith("-")) {
      throw new Error(`Unknown option: ${argument}`);
    }
    curlInputs.push(argument);
  }

  if (curlInputs.length === 0) {
    throw new Error(
      "Usage: curly generate <request.curl|directory> [...] [--response <file>] [--output <directory>]",
    );
  }

  return { curlInputs, options: { output, responses } };
}

function printHelp(): void {
  process.stdout.write(`curly — deterministic API scenarios for frontend development

Usage:
  curly generate <request.curl|directory> [...] [options]
  curly import <file.har> [--output <dir>] [--include <pattern>]
  curly verify <scenarios.json> <response.json> [options]

Options:
      --response <file>     Response fixture; repeat once per curl input
  -o, --output <directory>  Output directory (default: .api-scenarios)
  -h, --help                Show this help

Verify options:
      --endpoint <METHOD path>  Select an endpoint in multi-endpoint manifests
      --strict                  Fail on additive changes
`);
}

function parseImportArguments(arguments_: string[]): {
  harFile: string;
  output: string;
  include?: string;
} {
  let output = ".api-scenarios";
  let include: string | undefined;
  const inputs: string[] = [];
  for (let index = 0; index < arguments_.length; index += 1) {
    const argument = arguments_[index]!;
    if (argument === "--output" || argument === "-o") {
      const value = arguments_[index + 1];
      if (value === undefined) {
        throw new Error(`Missing value after ${argument}.`);
      }
      output = value;
      index += 1;
    } else if (argument === "--include") {
      const value = arguments_[index + 1];
      if (value === undefined) {
        throw new Error("Missing value after --include.");
      }
      include = value;
      index += 1;
    } else if (argument.startsWith("-")) {
      throw new Error(`Unknown option: ${argument}`);
    } else {
      inputs.push(argument);
    }
  }
  if (inputs.length !== 1) {
    throw new Error("Usage: curly import <file.har> [options]");
  }
  return {
    harFile: inputs[0]!,
    output,
    ...(include === undefined ? {} : { include }),
  };
}

function parseVerifyArguments(arguments_: string[]): {
  scenariosFile: string;
  responseFile: string;
  endpoint?: string;
  strict: boolean;
} {
  let endpoint: string | undefined;
  let strict = false;
  const inputs: string[] = [];
  for (let index = 0; index < arguments_.length; index += 1) {
    const argument = arguments_[index]!;
    if (argument === "--endpoint") {
      const value = arguments_[index + 1];
      if (value === undefined) {
        throw new Error("Missing value after --endpoint.");
      }
      endpoint = value;
      index += 1;
    } else if (argument === "--strict") {
      strict = true;
    } else if (argument.startsWith("-")) {
      throw new Error(`Unknown option: ${argument}`);
    } else {
      inputs.push(argument);
    }
  }
  if (inputs.length !== 2) {
    throw new Error(
      "Usage: curly verify <scenarios.json> <response.json> [options]",
    );
  }
  return {
    scenariosFile: inputs[0]!,
    responseFile: inputs[1]!,
    strict,
    ...(endpoint === undefined ? {} : { endpoint }),
  };
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`Error: ${message}\n`);
  process.exitCode = 1;
});
