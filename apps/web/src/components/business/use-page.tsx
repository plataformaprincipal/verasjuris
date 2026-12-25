"use client";

import { ErrorState, LoadingState } from "@verasjuris/ui";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { hubError, isApiFailure } from "../../lib/integration-hub";
import type { ApiFailure } from "../../lib/types";

/** Carrega uma tela e roda ações que devolvem a tela atualizada, com um só lugar para o erro. */
export function usePage<T>(load: (() => Promise<T | ApiFailure>) | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    if (!load) return;
    void load().then((res) => {
      if (isApiFailure(res)) setError(hubError(res));
      else setData(res);
    });
  }, [load]);
  const run = useCallback(
    async <R,>(
      key: string,
      action: () => Promise<R | ApiFailure>,
      done?: string,
    ): Promise<R | null> => {
      setBusy(key);
      setError(null);
      setNotice(null);
      const res = await action();
      setBusy(null);
      if (isApiFailure(res)) {
        setError(hubError(res));
        return null;
      }
      if (done) setNotice(done);
      return res;
    },
    [],
  );
  const pending: ReactNode = data ? null : error ? (
    <ErrorState title="Não foi possível carregar">{error}</ErrorState>
  ) : (
    <LoadingState label="Carregando" />
  );
  return { data, setData, error, notice, setNotice, busy, run, pending };
}
