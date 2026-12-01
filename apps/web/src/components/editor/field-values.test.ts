import { test } from "node:test";
import assert from "node:assert/strict";
import type { FieldDefinition } from "@nexus-cms/content";
import { filenameToAlt, fromRawFields, relationErrors, toRawFields } from "./field-values.ts";

const defs: FieldDefinition[] = [
  { key: "role", label: "Role", type: "text", maxLength: 5 },
  { key: "price", label: "Price", type: "number", min: 0, max: 100, required: true },
  { key: "featured", label: "Featured", type: "boolean" },
  { key: "launch", label: "Launch", type: "date" },
  { key: "size", label: "Size", type: "select", options: ["S", "M"] },
  { key: "site", label: "Site", type: "url" },
  { key: "photo", label: "Photo", type: "media" },
  { key: "tags", label: "Tags", type: "reference", to: "tag", multiple: true, required: true },
  { key: "owner", label: "Owner", type: "reference", to: "author" },
];

test("stored values become form state and back", () => {
  const raw = toRawFields(defs, { role: "Dev", price: 12.5, featured: true, photo: "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA" });
  assert.deepEqual(raw, { role: "Dev", price: "12.5", featured: true, launch: "", size: "", site: "", photo: "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA" });
  const back = fromRawFields(defs, raw);
  assert.deepEqual(back.errors, {});
  assert.deepEqual(back.values, { role: "Dev", price: 12.5, featured: true, photo: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" });
});

test("invalid values produce one error per field and are not returned", () => {
  const r = fromRawFields(defs, { role: "Too long", price: "", launch: "2026-1-1", size: "XL", site: "javascript:alert(1)", photo: "nope" });
  assert.deepEqual(Object.keys(r.errors).sort(), ["launch", "photo", "price", "role", "site", "size"]);
  assert.equal(r.errors.price, "Price is required");
  assert.deepEqual(r.values, {});
  assert.equal(fromRawFields(defs, { price: "101" }).errors.price, "Price must be at most 100");
  assert.equal(fromRawFields(defs, { price: "abc" }).errors.price, "Price must be a number");
  assert.equal(fromRawFields(defs, { price: "5", site: "//evil.example" }).errors.site !== undefined, true);
  assert.deepEqual(fromRawFields(defs, { price: "5", site: "/about" }).values, { price: 5, site: "/about" });
});

test("relation checks", () => {
  assert.deepEqual(relationErrors(defs, {}), { tags: "Tags is required" });
  assert.deepEqual(relationErrors(defs, { tags: [{ id: "a" }], owner: [{ id: "b" }, { id: "c" }] }), { owner: "Owner: choose one entry" });
});

test("filenameToAlt", () => {
  assert.equal(filenameToAlt("inline photo.png"), "inline photo");
  assert.equal(filenameToAlt("my_great-pic.final.jpeg"), "my great pic.final");
  assert.equal(filenameToAlt("noext"), "noext");
});
