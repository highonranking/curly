import { useCallback, useEffect, useState } from "react";
import type { GetNearbyServiceAutosuggestResponse } from "../.api-scenarios/types.js";

const AUTOSUGGEST_URL =
  "https://www.yatra.com/nearby-service/autoSuggest";

type RequestState =
  | { status: "idle" | "loading" }
  | { status: "success"; response: GetNearbyServiceAutosuggestResponse }
  | { status: "error"; message: string; canRetry: boolean };

export interface AutosuggestInputProps {
  initialQuery?: string;
  scenario?: string;
}

export function AutosuggestInput({
  initialQuery = "bom",
  scenario,
}: AutosuggestInputProps) {
  const [query, setQuery] = useState(initialQuery);
  const [state, setState] = useState<RequestState>({ status: "idle" });
  const [requestVersion, setRequestVersion] = useState(0);

  const retry = useCallback(() => {
    setRequestVersion((version) => version + 1);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const normalizedQuery = query.trim();
    if (!normalizedQuery) {
      setState({ status: "idle" });
      return () => controller.abort();
    }

    setState({ status: "loading" });
    const url = new URL(AUTOSUGGEST_URL);
    url.searchParams.set("key", normalizedQuery);
    const headers = new Headers({ accept: "application/json" });
    if (scenario !== undefined) {
      headers.set("x-api-scenario", scenario);
    }

    void fetch(url, {
      headers,
      signal: controller.signal,
    }).then(
      async (response) => {
        if (!response.ok) {
          setState({
            status: "error",
            message: errorMessage(response.status),
            canRetry: response.status >= 500,
          });
          return;
        }
        const body =
          (await response.json()) as GetNearbyServiceAutosuggestResponse;
        setState({ status: "success", response: body });
      },
      (error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
        setState({
          status: "error",
          message: "Suggestions are temporarily unavailable.",
          canRetry: true,
        });
      },
    );

    return () => controller.abort();
  }, [query, requestVersion, scenario]);

  return (
    <section aria-label="Airport autosuggest">
      <label htmlFor="airport-autosuggest">Search airports</label>
      <input
        id="airport-autosuggest"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        aria-autocomplete="list"
        aria-controls="airport-suggestions"
      />

      <div aria-live="polite">
        {state.status === "loading" ? (
          <p role="status">Loading suggestions…</p>
        ) : null}

        {state.status === "error" ? (
          <div role="alert">
            <p>{state.message}</p>
            {state.canRetry ? (
              <button type="button" onClick={retry}>
                Retry
              </button>
            ) : null}
          </div>
        ) : null}

        {state.status === "success" && state.response.airports.length === 0 ? (
          <p>No suggestions found.</p>
        ) : null}

        {state.status === "success" && state.response.airports.length > 0 ? (
          <ul id="airport-suggestions">
            {state.response.airports.map((airport) => (
              <li key={airport.esKey}>
                <strong>{airport.city}</strong>, {airport.country}
                <span> — {airport.alias ?? airport.flight[0]?.ac}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      {state.status === "success" &&
      state.response.nearbyAirports.length > 0 ? (
        <aside aria-label="Nearby airports">
          <h2>Nearby airports</h2>
          <ul>
            {state.response.nearbyAirports.flatMap((airport) =>
              airport.flight.map((flight) => (
                <li key={`${airport.esKey}-${flight.ac}`}>
                  {flight.ct} ({flight.ac}) — {flight.dt} km
                </li>
              )),
            )}
          </ul>
        </aside>
      ) : null}
    </section>
  );
}

function errorMessage(status: number): string {
  if (status === 400) {
    return "The search request is invalid.";
  }
  if (status === 401) {
    return "You are not authorized to search.";
  }
  if (status >= 500) {
    return "The suggestion service failed. Please retry.";
  }
  return `Unable to load suggestions (${status}).`;
}
