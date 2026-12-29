import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

test("loading views expose their status without exposing placeholder content", async () => {
  const server = await createServer({
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  });
  try {
    const { Loading, AsyncForm, SubmitButton } = await server.ssrLoadModule(
      "/src/components/feedback.tsx",
    );
    const { LanguageProvider } = await server.ssrLoadModule("/src/i18n.tsx");
    const render = (child) => renderToStaticMarkup(createElement(LanguageProvider, {}, child));
    for (const variant of ["shell", "rows", "form", "board", "metrics", "report"]) {
      const html = render(createElement(Loading, { variant }));
      assert.match(html, /role="status"/);
      assert.match(html, /aria-busy="true"/);
      assert.match(html, /aria-hidden="true"/);
    }
    const form = (loading) =>
      render(
        createElement(
          AsyncForm,
          { loading },
          createElement(SubmitButton, { disabled: true }, "Save"),
        ),
      );
    assert.doesNotMatch(form(true), /<button/);
    assert.match(form(false), /disabled=""/);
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
