"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { TheatreStudioDevtools } from "@/components/motion/theatre-studio-dev";
import { setSessionCacheClearer } from "@/lib/auth/session-cache";

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            retry: 1,
          },
        },
      }),
  );

  useEffect(() => {
    setSessionCacheClearer(() => queryClient.clear());
    return () => setSessionCacheClearer(null);
  }, [queryClient]);

  return (
    <QueryClientProvider client={queryClient}>
      {children}
      <TheatreStudioDevtools />
    </QueryClientProvider>
  );
}
