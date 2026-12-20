import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { handlers } from "../.api-scenarios/handlers.js";
import { AutosuggestInput } from "./AutosuggestInput.js";

const server = setupServer(...handlers);

beforeAll(() => server.listen({ onUnhandledFrame: "error" }));
afterEach(() => {
  cleanup();
  server.resetHandlers();
});
afterAll(() => server.close());

describe("AutosuggestInput", () => {
  it("renders loading and default success results", async () => {
    render(<AutosuggestInput />);

    expect(screen.getByRole("status")).toHaveTextContent("Loading suggestions");
    expect(await screen.findAllByText("Berlin")).toHaveLength(2);
    expect(screen.getByText(/Germany/)).toBeInTheDocument();
    expect(screen.getByText(/United States/)).toBeInTheDocument();
  });

  it("renders an empty state for the empty-list scenario", async () => {
    render(<AutosuggestInput scenario="empty-list-results" />);

    expect(await screen.findByText("No suggestions found.")).toBeInTheDocument();
  });

  it("renders unauthorized errors selected by scenario header", async () => {
    render(<AutosuggestInput scenario="unauthorized" />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "You are not authorized to search.",
    );
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });

  it("renders a non-retryable 400 error", async () => {
    render(<AutosuggestInput scenario="bad-request" />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The search request is invalid.",
    );
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });

  it("retries retry-succeeds and then renders results", async () => {
    render(<AutosuggestInput scenario="retry-succeeds" />);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The geocoding service failed. Please retry.",
    );

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() => {
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(screen.getAllByText("Berlin")).toHaveLength(2);
    });
  });
});
