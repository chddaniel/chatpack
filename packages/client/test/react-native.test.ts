import { afterEach, describe, expect, it, vi } from "vitest";
import { memoryAdapter } from "@chatpack/adapter-memory";
import { chatpack } from "@chatpack/core";
import { createChatClient } from "../src/client";
import {
  adaptEmitterEventSource,
  reactNativeEventSource,
  type EmitterEventSourceInit,
} from "../src/react-native";

afterEach(() => {
  vi.unstubAllGlobals();
});

type Listener = (event: unknown) => void;

/**
 * Mirrors `react-native-sse`: an emitter with a numeric `status` (-1 on error),
 * no `readyState`, no `onopen` / `onerror`, and plain-object events.
 */
class FakeReactNativeEventSource {
  static instances: FakeReactNativeEventSource[] = [];
  status = 0;
  closed = false;
  private readonly handlers = new Map<string, Listener[]>();

  constructor(
    readonly url: string,
    readonly init: EmitterEventSourceInit,
  ) {
    FakeReactNativeEventSource.instances.push(this);
  }

  addEventListener(type: string, listener: Listener): void {
    this.handlers.set(type, [...(this.handlers.get(type) ?? []), listener]);
  }

  removeEventListener(type: string, listener: Listener): void {
    this.handlers.set(
      type,
      (this.handlers.get(type) ?? []).filter((entry) => entry !== listener),
    );
  }

  close(): void {
    if (this.status !== 2) {
      this.status = 2;
      this.dispatch("close", { type: "close" });
    }
    this.closed = true;
  }

  dispatch(type: string, event: unknown): void {
    for (const listener of this.handlers.get(type) ?? []) listener(event);
  }

  open(): void {
    this.status = 1;
    this.dispatch("open", { type: "open" });
  }

  fail(): void {
    this.status = -1;
    this.dispatch("error", { type: "error", message: "offline", xhrStatus: 0, xhrState: 4 });
  }
}

function backend() {
  const chat = chatpack({
    storage: memoryAdapter(),
    auth: (request) => {
      const header = request.headers.get("authorization");
      return header === null ? null : { id: header.replace(/^Bearer /, "") };
    },
  });
  const handler = chat.handler({ heartbeatIntervalMs: 0 });
  return async (input: RequestInfo | URL, init?: RequestInit) => {
    const requestURL = new URL(input instanceof Request ? input.url : String(input));
    return handler.fetch(
      new Request("http://chatpack.invalid" + requestURL.pathname + requestURL.search, init),
    );
  };
}

describe("reactNativeEventSource", () => {
  it("opens the stream with the configured headers on every connect", () => {
    FakeReactNativeEventSource.instances = [];
    let token = "first";
    const factory = reactNativeEventSource(FakeReactNativeEventSource, {
      headers: () => ({ authorization: "Bearer " + token }),
      pollingInterval: 0,
    });

    factory("https://api.example.com/api/chat/stream", { withCredentials: false });
    token = "second";
    factory("https://api.example.com/api/chat/stream", { withCredentials: true });

    const [first, second] = FakeReactNativeEventSource.instances;
    expect(first?.url).toBe("https://api.example.com/api/chat/stream");
    expect(first?.init).toEqual({
      withCredentials: false,
      headers: { authorization: "Bearer first" },
      pollingInterval: 0,
    });
    expect(second?.init.headers).toEqual({ authorization: "Bearer second" });
    expect(second?.init.withCredentials).toBe(true);
  });

  it("maps status to readyState and forwards open and error", () => {
    const raw = new FakeReactNativeEventSource("u", {});
    const source = adaptEmitterEventSource(raw);
    const onopen = vi.fn();
    const onerror = vi.fn();
    source.onopen = onopen;
    source.onerror = onerror;

    expect(source.readyState).toBe(0);
    raw.open();
    expect(source.readyState).toBe(1);
    expect(onopen).toHaveBeenCalledTimes(1);

    raw.fail();
    expect(onerror).toHaveBeenCalledTimes(1);
    expect(source.readyState).toBe(2);
    // The library's own retry is stopped so only the client reconnects.
    expect(raw.closed).toBe(true);
  });

  it("drives a real client: live events while open, polling after a failure", async () => {
    vi.stubGlobal("window", {});
    FakeReactNativeEventSource.instances = [];
    const fetchImpl = backend();
    const alice = createChatClient({
      baseURL: "http://10.0.2.2:3000",
      credentials: "omit",
      headers: { authorization: "Bearer alice" },
      fetch: fetchImpl,
    });
    const bob = createChatClient({
      baseURL: "http://10.0.2.2:3000",
      credentials: "omit",
      headers: { authorization: "Bearer bob" },
      fetch: fetchImpl,
      userId: "bob",
      eventSource: reactNativeEventSource(FakeReactNativeEventSource, {
        headers: { authorization: "Bearer bob" },
      }),
    });

    const received: string[] = [];
    bob.realtime.subscribe((event) => received.push(event.type));
    const stream = FakeReactNativeEventSource.instances[0];
    expect(stream?.url).toBe("http://10.0.2.2:3000/api/chat/stream");
    expect(stream?.init.headers).toEqual({ authorization: "Bearer bob" });
    expect(bob.realtime.getSnapshot().status).toBe("connecting");

    stream?.open();
    expect(bob.realtime.getSnapshot()).toEqual({ status: "open", error: null });

    const conversation = await alice.conversations.create({ otherUserId: "bob" });
    expect(conversation.error).toBeNull();
    const sent = await alice.messages.send({
      conversationId: conversation.data!.id,
      body: "hi from the simulator",
    });
    expect(sent.error).toBeNull();
    stream?.dispatch("message.created", {
      type: "message.created",
      data: JSON.stringify({
        type: "message.created",
        conversationId: conversation.data!.id,
        message: sent.data,
      }),
      lastEventId: "1",
      url: stream.url,
    });
    expect(received).toEqual(["message.created"]);

    stream?.fail();
    expect(bob.realtime.getSnapshot().status).toBe("polling");
    expect(stream?.closed).toBe(true);

    // What the guide's AppState listener does on returning to the foreground.
    bob.realtime.connect();
    const reopened = FakeReactNativeEventSource.instances[1];
    expect(FakeReactNativeEventSource.instances).toHaveLength(2);
    reopened?.open();
    expect(bob.realtime.getSnapshot()).toEqual({ status: "open", error: null });

    bob.dispose();
    alice.dispose();
  });
});
