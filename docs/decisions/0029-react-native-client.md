# ADR 0029: React Native and Expo support in `@chatpack/client`

## Status

Accepted for `@chatpack/client` 0.10.

## Context

`@chatpack/client` was written for browsers and Node. On React Native it failed
on the first request: React Native defines a global `window` but no
`window.location`, and the requester resolved every URL against
`window.location.origin` whenever `window` existed. React Native also has no
`EventSource`. The polling fallback (ADR 0016) already covered the missing
stream, but ephemeral events (typing, presence, receipts) only travel over the
stream, and the usual React Native SSE libraries (`react-native-sse` and
similar) expose an event-emitter shape: a `status` field instead of
`readyState`, and `addEventListener("open" | "error")` instead of `onopen` /
`onerror`.

Two designs were possible: a separate `@chatpack/expo` package wrapping the
client, or making the client itself React Native safe.

## Decision

Make the client React Native safe and add no new package.

- The requester resolves relative URLs against `window.location.origin` only
  when it is a real origin string; otherwise it falls back to the existing
  placeholder origin. Mobile apps pass an absolute `baseURL`, so the fallback
  is never used for a real request there.
- A new `@chatpack/client/react-native` entry exports
  `reactNativeEventSource(EventSourceConstructor, { headers })`, which builds an
  `eventSource` factory from an injected constructor, and
  `adaptEmitterEventSource(source)` for libraries the factory cannot construct.
  The client still imports neither `react-native` nor an SSE library, so it
  keeps zero runtime dependencies and one build for every platform.
- The adapter closes the underlying source on its first error instead of
  leaving retries to the library. Libraries differ (`react-native-sse` retries
  an HTTP error but not a network error), and two live streams for one client
  would double-deliver. After an error the client polls (in `auto` mode) and
  opens a new stream on its next `realtime.connect()`; the guide shows calling
  it from an `AppState` listener.
- Authentication on mobile is a header (`authorization: Bearer ...`) on both
  REST (`headers`, may be async) and the stream (the adapter's `headers`,
  synchronous because it runs inside the EventSource constructor).

A separate package was rejected: it would duplicate the client's surface for
two small differences, split documentation, and need its own first publish and
release wiring, while the hooks, cache and plugins are identical on both
platforms.

## Consequences

- Expo and React Native apps install `@chatpack/client` (and optionally
  `react-native-sse`) and use the same API and hooks as the web.
- `@chatpack/ui` stays web-only; it renders DOM and ships CSS.
- The client relies on WHATWG `URL` / `URLSearchParams`; Expo provides them,
  bare React Native may need `react-native-url-polyfill`.
- Verified with Expo SDK 58 (React Native 0.88, Hermes) on the iOS simulator:
  REST with bearer auth, unread counts, `useConversations` / `useMessages`,
  the `react-native-sse` stream including typing indicators, and the polling
  fallback when no EventSource is configured.
