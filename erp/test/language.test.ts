import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { appEn } from "../src/locales/app.js";
import { mcpEn } from "../src/locales/mcp.js";
import {
  resolveLocale,
  translator,
  workspaceEn,
} from "../src/locales/index.js";

test("a valid preference overrides the browser language", () => {
  assert.equal(resolveLocale("zh-CN", "en-US"), "zh-CN");
  assert.equal(resolveLocale("en-US", "zh-CN"), "en-US");
  assert.equal(resolveLocale("unknown", "zh-TW"), "zh-CN");
  assert.equal(resolveLocale(null, "zh"), "zh-CN");
  assert.equal(resolveLocale(null, "en-GB"), "en-US");
  assert.equal(resolveLocale(null, "fr-FR"), "en-US");
});

test("translation only substitutes named values once", () => {
  const name = "设置 {user} $&";
  const zh = translator("zh-CN");
  const en = translator("en-US");
  assert.equal(zh("用户菜单，{user}", { user: name }), "用户菜单，" + name);
  assert.equal(en("用户菜单，{user}", { user: name }), "User menu, " + name);
  assert.equal(en("允许访问"), "Allow access");
  assert.equal(en("constructor"), "constructor");
  assert.equal(en("Unknown label"), "Unknown label");
});

test("English labels include every source placeholder", () => {
  const placeholders = (s: string) => s.match(/\{\w+\}/g)?.sort() ?? [];
  for (const dictionary of [workspaceEn, appEn, mcpEn]) {
    for (const [key, label] of Object.entries(dictionary)) {
      assert.ok(label.trim(), key);
      assert.doesNotMatch(label, /\p{Script=Han}/u, key);
      assert.deepEqual(placeholders(label), placeholders(key), key);
    }
  }
});

test("every literal interface message has an English translation", () => {
  const en = translator("en-US");
  const missing = new Set<string>();
  for (const file of readdirSync("src", {
    recursive: true,
    encoding: "utf8",
  })) {
    if (!file.endsWith(".tsx")) continue;
    const source = ts.createSourceFile(
      file,
      readFileSync("src/" + file, "utf8"),
      ts.ScriptTarget.Latest,
    );
    function check(node: ts.Node) {
      if (
        ts.isCallExpression(node) &&
        /^(?:this\.props\.)?t$/.test(node.expression.getText(source))
      ) {
        const key = node.arguments[0];
        if (
          key &&
          ts.isStringLiteral(key) &&
          /\p{Script=Han}/u.test(en(key.text))
        ) {
          missing.add(file + " " + key.text);
        }
      }
      if (ts.isJsxText(node) && /\p{Script=Han}/u.test(node.text)) {
        missing.add(file + " " + node.text.trim());
      }
      ts.forEachChild(node, check);
    }
    check(source);
  }
  assert.deepEqual([...missing], []);
});
