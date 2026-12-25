import net from "node:net";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { createDatabase, runtimeDatabaseUrl } from "./client.js";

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

/** Servidor mínimo do protocolo: responde "pronto" a cada consulta simples. */
function fakePooler() {
  const message = (type: string, body: string) => {
    const head = Buffer.alloc(5);
    head.write(type);
    head.writeInt32BE(body.length + 4, 1);
    return Buffer.concat([head, Buffer.from(body, "latin1")]);
  };
  const ready = message("Z", "I");
  const state = { overlaps: 0, mute: false };
  const server = net.createServer((socket) => {
    let started = false;
    let waiting = 0;
    socket.on("error", () => {});
    socket.on("data", (chunk: Buffer) => {
      if (!started) {
        started = true;
        socket.write(Buffer.concat([message("R", "\0\0\0\0"), ready]));
        return;
      }
      for (let at = 0; at + 5 <= chunk.length; at += 1 + chunk.readInt32BE(at + 1)) {
        // Q é a consulta simples; S fecha a consulta com preparo.
        if (!["Q", "S"].includes(String.fromCharCode(chunk[at]!)) || state.mute) continue;
        if (waiting > 0) state.overlaps += 1;
        waiting += 1;
        const text = chunk.toString("utf8", at + 5);
        setTimeout(() => {
          waiting -= 1;
          const word = /^(begin|commit)/i.exec(text)?.[1]?.toUpperCase() ?? "SELECT 0";
          socket.write(Buffer.concat([message("C", `${word}\0`), ready]));
        }, 5);
      }
    });
  });
  return { state, server };
}

describe("banco em modo de transação", () => {
  it("uma consulta por vez, transação inteira e nunca espera para sempre", async () => {
    const { state, server } = fakePooler();
    await new Promise<void>((resolve) => server.listen(6543, "127.0.0.1", resolve));
    const { db, close } = createDatabase("postgres://u:p@127.0.0.1:6543/db", 3, 1_000);
    const run = () => db.execute(sql.raw("select 1"));
    await Promise.all(Array.from({ length: 30 }, run));
    // Depende do ajuste em patches/postgres: sem ele, toda transação falha.
    await expect(db.transaction(async () => "ok")).resolves.toBe("ok");
    expect(state.overlaps).toBe(0);
    state.mute = true;
    await expect(run()).rejects.toThrow();
    await close();
    server.close();
  }, 15_000);
});
