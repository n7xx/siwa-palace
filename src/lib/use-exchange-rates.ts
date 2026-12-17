import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { EXCHANGE_RATE_CACHE, fetchExchangeRates, snapshotSchema } from "./exchange-rates";
const queryKey = ["indicative-exchange-rates", "EGP"] as const;
export function useExchangeRates(enabled = true) {
  const [hydrated, setHydrated] = useState(false);
  const client = useQueryClient();
  useEffect(() => {
    if (!client.getQueryData(queryKey)) {
      try {
        const cached = snapshotSchema.safeParse(
          JSON.parse(localStorage.getItem(EXCHANGE_RATE_CACHE) ?? "null"),
        );
        if (
          cached.success &&
          cached.data.fetchedAt <= Date.now() &&
          cached.data.updatedAt <= Date.now() + 300000 &&
          cached.data.nextUpdateAt > cached.data.updatedAt
        ) {
          client.setQueryData(queryKey, cached.data, {
            updatedAt: Math.min(cached.data.fetchedAt, cached.data.nextUpdateAt - 3600000),
          });
        }
      } catch {
        /* Invalid cache is not a quote. */
      }
    }
    setHydrated(true);
  }, [client]);
  return useQuery({
    queryKey,
    queryFn: ({ signal }) => fetchExchangeRates(signal),
    enabled: hydrated && enabled,
    staleTime: 3600000,
    refetchInterval: 3600000,
    retry: 1,
  });
}
