---
"@chatpack/client": minor
---

React Native and Expo support. The client no longer throws on React Native, where `window` exists but `window.location` does not: pass an absolute `baseURL` and requests work unchanged. New `@chatpack/client/react-native` entry with `reactNativeEventSource()`, which adapts `react-native-sse` (or any event-emitter EventSource) so mobile apps get the live stream with an `authorization` header instead of polling. Without it, the default `auto` mode polls. See the new React Native and Expo guide.
