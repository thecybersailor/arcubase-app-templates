import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

test("a pending action disables the button and keeps its accessible name", async () => {
  const server = await createServer({
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  try {
    const { Button } = await server.ssrLoadModule(
      "/src/components/ui/button.tsx",
    );
    const render = (loading, disabled = false) =>
      renderToStaticMarkup(
        createElement(Button, { loading, disabled }, "Save"),
      );
    const pending = render(true);
    assert.match(pending, /aria-busy="true"/);
    assert.match(pending, /disabled=""/);
    assert.match(pending, /animate-spin/);
    assert.match(pending, /Save/);
    assert.doesNotMatch(
      render(false),
      / disabled=|animate-spin|aria-busy="true"/,
    );
    assert.match(render(false, true), /disabled=""/);
    const { LoadingRows } = await server.ssrLoadModule(
      "/src/components/LoadingRows.tsx",
    );
    const { LanguageProvider } = await server.ssrLoadModule("/src/i18n.tsx");
    for (const detail of [true, false]) {
      const html = renderToStaticMarkup(
        createElement(
          LanguageProvider,
          null,
          createElement(LoadingRows, { detail, label: "Checking" }),
        ),
      );
      assert.match(html, /role="status"/);
      assert.match(html, /aria-label="Checking"/);
      assert.match(html, /data-slot="skeleton"/);
    }
  } finally {
    await server.close();
  }
});

test("repeated activation is ignored until a failed action releases its lock", async () => {
  const { runExclusive } = await import("../src/lib/runExclusive.ts");
  const lock = { current: false };
  let runs = 0,
    reject;
  const first = runExclusive(lock, () => {
    runs++;
    return new Promise((_, fail) => {
      reject = fail;
    });
  });
  await runExclusive(lock, async () => {
    runs++;
  });
  assert.equal(runs, 1);
  reject(new Error("Offline"));
  await assert.rejects(first, /Offline/);
  await runExclusive(lock, async () => {
    runs++;
  });
  assert.equal(runs, 2);
  assert.equal(lock.current, false);
});
