import { afterEach, describe, expect, it, vi } from "vitest";
import { createRequester } from "../src/request";

describe("client requests", () => {
  it("builds relative URLs, JSON bodies, credentials, and envelopes", async () => {
    const fetchImpl = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      expect(init?.credentials).toBe("include");
      expect(new Headers(init?.headers).get("content-type")).toBe("application/json");
      expect(init?.body).toBe(JSON.stringify({ otherUserId: "bob" }));
      return new Response(JSON.stringify({ conversation: { id: "c1" } }), { status: 200 });
    });
    const requester = createRequester({
      basePath: "/api/chat",
      credentials: "include",
      fetch: fetchImpl,
    });

    const result = await requester.request<{ conversation: { id: string } }>("/conversations", {
      method: "POST",
      query: { limit: 10, cursor: "next page" },
      body: { otherUserId: "bob" },
    });

    expect(fetchImpl).toHaveBeenCalledWith(
      "http://chatpack.invalid/api/chat/conversations?limit=10&cursor=next+page",
      expect.any(Object),
    );
    expect(result).toEqual({ data: { conversation: { id: "c1" } }, error: null });
  });

  it("maps server and network failures to stable errors", async () => {
    const server = createRequester({
      basePath: "/api/chat",
      credentials: "same-origin",
      fetch: vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { code: "FORBIDDEN_WRITE", message: "no" } }), {
            status: 403,
          }),
      ),
    });
    const denied = await server.request("/messages/m1", { method: "DELETE" });
    expect(denied.error?.code).toBe("FORBIDDEN_WRITE");
    expect(denied.data).toBeNull();

    const missingUser = createRequester({
      basePath: "/api/chat",
      credentials: "same-origin",
      fetch: vi.fn(
        async () =>
          new Response(JSON.stringify({ error: { code: "USER_NOT_FOUND", message: "missing" } }), {
            status: 404,
          }),
      ),
    });
    expect((await missingUser.request("/conversations", { method: "POST" })).error?.code).toBe(
      "USER_NOT_FOUND",
    );

    const network = createRequester({
      basePath: "/api/chat",
      credentials: "same-origin",
      fetch: vi.fn(async () => {
        throw new Error("offline");
      }),
    });
    const failed = await network.request("/conversations");
    expect(failed.error?.code).toBe("NETWORK_ERROR");
  });

  describe("in React Native, which has a global window but no window.location", () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it("sends requests to an absolute baseURL instead of throwing", async () => {
      vi.stubGlobal("window", {});
      const fetchImpl = vi.fn(
        async () => new Response(JSON.stringify({ conversations: [] }), { status: 200 }),
      );
      const requester = createRequester({
        baseURL: "http://192.168.1.20:3000",
        basePath: "/api/chat",
        credentials: "omit",
        headers: { authorization: "Bearer alice" },
        fetch: fetchImpl,
      });

      const result = await requester.request("/conversations", { query: { limit: 20 } });

      expect(result.error).toBeNull();
      expect(fetchImpl).toHaveBeenCalledWith(
        "http://192.168.1.20:3000/api/chat/conversations?limit=20",
        expect.objectContaining({ credentials: "omit" }),
      );
    });

    it("falls back to the placeholder origin for relative URLs", async () => {
      vi.stubGlobal("window", { location: { origin: "null" } });
      const fetchImpl = vi.fn(async () => new Response("{}", { status: 200 }));
      const requester = createRequester({
        basePath: "/api/chat",
        credentials: "same-origin",
        fetch: fetchImpl,
      });

      await requester.request("/conversations");

      expect(fetchImpl).toHaveBeenCalledWith(
        "http://chatpack.invalid/api/chat/conversations",
        expect.any(Object),
      );
    });
  });
});
