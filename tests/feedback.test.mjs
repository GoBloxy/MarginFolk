import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const { feedbackLinks } = createRequire(import.meta.url)("../src/feedback.js");
test("feedback destinations are fixed GitHub forms and only prefill the public plugin version", () => {
  const links = feedbackLinks("2.3.3");
  for (const item of Object.values(links)) {
    const url = new URL(item.href);
    assert.equal(url.protocol, "https:");
    assert.equal(url.hostname, "github.com");
    assert.ok(url.pathname.startsWith("/GoBloxy/MarginFolk"));
  }
  const bug = new URL(links.bug.href);
  assert.equal(bug.searchParams.get("template"), "bug.yml");
  assert.equal(bug.searchParams.get("versions"), "Marginfolk 2.3.3");
  assert.deepEqual([...bug.searchParams.keys()].sort(), [
    "template",
    "versions",
  ]);
  assert.equal(
    new URL(links.feature.href).searchParams.get("template"),
    "feature.yml",
  );
});
