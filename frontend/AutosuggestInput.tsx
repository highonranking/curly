import { useCallback, useEffect, useState } from "react";
import type { GetV1SearchResponse } from "../.api-scenarios/types.js";

const AUTOSUGGEST_URL =
  "https://geocoding-api.open-meteo.com/v1/search";

type RequestState =
  | { status: "idle" | "loading" }
  | { status: "success"; response: GetV1SearchResponse }
  | { status: "error"; message: string; canRetry: boolean };

export interface AutosuggestInputProps {
  initialQuery?: string;
  scenario?: string;
}

export function AutosuggestInput({
  initialQuery = "Berlin",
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
    url.searchParams.set("name", normalizedQuery);
    url.searchParams.set("count", "3");
    url.searchParams.set("language", "en");
    url.searchParams.set("format", "json");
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
          (await response.json()) as GetV1SearchResponse;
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
    <section aria-label="Location autosuggest">
      <label htmlFor="location-autosuggest">Search locations</label>
      <input
        id="location-autosuggest"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        aria-autocomplete="list"
        aria-controls="location-suggestions"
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

        {state.status === "success" && state.response.results.length === 0 ? (
          <p>No suggestions found.</p>
        ) : null}

        {state.status === "success" && state.response.results.length > 0 ? (
          <ul id="location-suggestions">
            {state.response.results.map((location) => (
              <li key={location.id}>
                <strong>{location.name}</strong>, {location.country}
                <span> — {location.admin1 ?? location.country_code}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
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
    return "The geocoding service failed. Please retry.";
  }
  return `Unable to load suggestions (${status}).`;
}
