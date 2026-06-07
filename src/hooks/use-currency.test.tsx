import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";

// Mocked profile state — controlled by individual tests.
let profileCurrency: string | null = "ZAR";

vi.mock("@/integrations/supabase/client", () => {
  const maybeSingle = vi.fn(async () => ({
    data: profileCurrency === null ? null : { currency: profileCurrency },
    error: null,
  }));
  const eq = vi.fn(() => ({ maybeSingle }));
  const select = vi.fn(() => ({ eq }));
  const from = vi.fn(() => ({ select }));
  return {
    supabase: {
      from,
      auth: {
        onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
        getSession: vi.fn(async () => ({ data: { session: null } })),
      },
    },
  };
});

vi.mock("@/hooks/use-auth", () => ({
  useAuth: () => ({
    user: { id: "user-1", email: "t@test.com" },
    session: null,
    loading: false,
  }),
}));

import { useUserCurrency } from "@/hooks/use-currency";

function wrapper(client: QueryClient) {
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

describe("useUserCurrency", () => {
  beforeEach(() => {
    profileCurrency = "ZAR";
  });

  it("persists the saved currency across a fresh mount (simulates refresh)", async () => {
    // User previously saved EUR. After a refresh, no cache exists yet,
    // and the hook must fetch and surface the stored value — not the default.
    profileCurrency = "EUR";
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    const { result } = renderHook(() => useUserCurrency(), { wrapper: wrapper(client) });

    await waitFor(() => expect(result.current.currency).toBe("EUR"));
    expect(result.current.format(10)).toContain("€");
  });

  it("updates when the user-currency cache is invalidated", async () => {
    profileCurrency = "ZAR";
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    const { result } = renderHook(() => useUserCurrency(), { wrapper: wrapper(client) });
    await waitFor(() => expect(result.current.currency).toBe("ZAR"));

    // Simulate the settings page saving a new currency and invalidating the key.
    profileCurrency = "USD";
    await act(async () => {
      await client.invalidateQueries({ queryKey: ["user-currency"] });
    });

    await waitFor(() => expect(result.current.currency).toBe("USD"));
  });

  it("falls back to ZAR when no profile row exists", async () => {
    profileCurrency = null;
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    const { result } = renderHook(() => useUserCurrency(), { wrapper: wrapper(client) });
    await waitFor(() => expect(result.current.currency).toBe("ZAR"));
  });
});
