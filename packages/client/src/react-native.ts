/**
 * React Native and Expo helpers (`docs/decisions/0029`).
 *
 * The client itself runs on React Native unchanged: REST goes through the
 * global `fetch`, and without an `EventSource` the default `auto` realtime mode
 * polls. This entry adds one thing a browser gets for free - a streaming
 * transport - by adapting an XHR-based EventSource such as `react-native-sse`
 * to the contract `createChatClient({ eventSource })` expects.
 *
 * Nothing here imports `react-native` or an SSE library: the constructor is
 * passed in, so the client keeps zero runtime dependencies on any platform.
 */
import type { ChatpackEventSource, EventSourceFactory } from "./config";

/** Options a `react-native-sse`-style constructor accepts. */
export interface EmitterEventSourceInit {
  headers?: Record<string, string>;
  withCredentials?: boolean;
  pollingInterval?: number;
}

/**
 * The event-emitter shape of `react-native-sse` and similar libraries: no
 * `onopen` / `onerror` properties and a `status` field instead of
 * `readyState`. A source with a standard `readyState` also works.
 */
export interface EmitterEventSource {
  readonly status?: number;
  readonly readyState?: number;
  // The libraries type listeners with their own event shapes, not DOM `Event`.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  addEventListener(type: string, listener: (event: any) => void): void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  removeEventListener(type: string, listener: (event: any) => void): void;
  close(): void;
}

/** A constructor such as the default export of `react-native-sse`. */
export type EmitterEventSourceConstructor = new (
  url: string,
  init: EmitterEventSourceInit,
) => EmitterEventSource;

/** Options for {@link reactNativeEventSource}. */
export interface ReactNativeEventSourceOptions {
  /**
   * Headers sent when the stream opens, typically `authorization`. A function
   * is called on every (re)connect, so a refreshed token is picked up the next
   * time the client opens the stream. It must be synchronous: keep the current
   * token in memory rather than reading secure storage here.
   */
  headers?: Record<string, string> | (() => Record<string, string>);
  /**
   * Milliseconds the library waits before reopening a stream the server ended
   * cleanly. Passed through unchanged; omit it to keep the library default.
   */
  pollingInterval?: number;
}

const CONNECTING = 0;
const OPEN = 1;
const CLOSED = 2;

/**
 * Build an `eventSource` factory for `createChatClient` from an XHR-based
 * EventSource constructor, so React Native gets the live stream (typing,
 * presence, receipts) instead of polling.
 *
 * ```ts
 * import EventSource from "react-native-sse";
 * import { createChatClient } from "@chatpack/client";
 * import { reactNativeEventSource } from "@chatpack/client/react-native";
 *
 * const chatClient = createChatClient({
 *   baseURL: "https://api.example.com",
 *   headers: () => ({ authorization: `Bearer ${token}` }),
 *   eventSource: reactNativeEventSource(EventSource, {
 *     headers: () => ({ authorization: `Bearer ${token}` }),
 *   }),
 * });
 * ```
 *
 * A failed connection is closed rather than left to the library's own retry,
 * so exactly one stream exists at a time. The client then polls (in `auto`
 * mode) and opens a fresh stream on its next `realtime.connect()`, for example
 * when the app returns to the foreground.
 */
export function reactNativeEventSource(
  EventSourceImpl: EmitterEventSourceConstructor,
  options: ReactNativeEventSourceOptions = {},
): EventSourceFactory {
  return (url, init) => {
    const headers = typeof options.headers === "function" ? options.headers() : options.headers;
    const source = new EventSourceImpl(url, {
      withCredentials: init.withCredentials ?? false,
      ...(headers === undefined ? {} : { headers }),
      ...(options.pollingInterval === undefined
        ? {}
        : { pollingInterval: options.pollingInterval }),
    });
    return adaptEmitterEventSource(source);
  };
}

/**
 * Wrap one event-emitter EventSource in the `ChatpackEventSource` contract.
 * Exported for libraries other than `react-native-sse` whose instances the
 * factory above cannot construct directly.
 */
export function adaptEmitterEventSource(source: EmitterEventSource): ChatpackEventSource {
  let failed = false;
  const adapter: ChatpackEventSource = {
    get readyState() {
      if (failed) return CLOSED;
      const state = source.readyState ?? source.status;
      if (state === OPEN) return OPEN;
      // `react-native-sse` reports errors as -1. Either way the stream is down.
      if (state === CLOSED || (typeof state === "number" && state < 0)) return CLOSED;
      return CONNECTING;
    },
    onopen: null,
    onerror: null,
    addEventListener(type, listener) {
      source.addEventListener(type, listener);
    },
    removeEventListener(type, listener) {
      source.removeEventListener(type, listener);
    },
    close() {
      source.close();
    },
  };
  source.addEventListener("open", (event: unknown) => {
    failed = false;
    adapter.onopen?.(event as Event);
  });
  source.addEventListener("error", (event: unknown) => {
    // Some libraries retry an errored request on their own and some give up;
    // closing here makes it the same everywhere: one stream, owned by the
    // client, which already falls back to polling and reconnects later.
    failed = true;
    source.close();
    adapter.onerror?.(event as Event);
  });
  return adapter;
}
