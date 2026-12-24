import { describe, expect, it } from "vitest";
import { runtimeDatabaseUrl } from "./client.js";

describe("runtimeDatabaseUrl", () => {
  it("troca só o pooler da Supabase para o modo de transação", () => {
    expect(runtimeDatabaseUrl("postgres://u:p@aws-0.pooler.supabase.com:5432/db?x=1")).toBe(
      "postgres://u:p@aws-0.pooler.supabase.com:6543/db?x=1",
    );
    for (const url of [
      "postgres://u:p@127.0.0.1:5432/db",
      "postgres://u:p@db.ref.supabase.co:5432/db",
      "postgres://u:p@aws-0.pooler.supabase.com:6543/db",
    ]) {
      expect(runtimeDatabaseUrl(url)).toBe(url);
    }
  });
});
