import assert from "node:assert/strict";
import test from "node:test";
import { setup } from "./productionFixture.js";

test("Unread counts cover older deliveries and only the recipient can mark them read", async () => {
  const { call, write, ops } = await setup();
  const snapshot = () => call("operator1", "mes.snapshot");
  const user = await snapshot();
  assert.equal(user.canViewInventory, false);
  assert.equal(user.printTemplates.length, 0);
  const admin = await call("admin", "mes.snapshot");
  assert.equal(admin.canViewInventory, true);
  assert.equal(admin.unreadCount, 0);
  const operationId = ops()[0]._id;
  for (let i = 0; i < 51; i++)
    await write(
      "dispatch",
      { operationId, memberIds: [user.me.id] },
      "supervisor",
    );
  assert.equal((await snapshot()).unreadCount, 51);
  const first = await call("operator1", "mes.messages", { cursor: null });
  assert.equal(first.page.length, 50);
  assert.ok(first.next);
  const older = () => call("operator1", "mes.messages", { cursor: first.next });
  const last = await older();
  assert.equal(last.page.length, 1);
  assert.equal(last.next, null);
  const { id } = last.page[0];
  await assert.rejects(write("read", { id }, "operator2"));
  assert.equal((await snapshot()).unreadCount, 51);
  await write("read", { id }, "operator1");
  assert.equal((await snapshot()).unreadCount, 50);
  assert.equal((await older()).page[0].read, true);
});
