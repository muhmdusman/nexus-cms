import assert from "node:assert/strict";
import { describe, it } from "node:test";
import sharp from "sharp";
import { detectType, findSvgProblem, mimeForExtension, sanitizeFilename } from "../src/index.ts";

const enc = (s: string) => new TextEncoder().encode(s);
const base = { create: { width: 8, height: 8, channels: 3 as const, background: "#336699" } };

describe("detectType (by content, never by name)", () => {
  it("identifies real PNG, JPEG, WebP, GIF and AVIF files", async () => {
    assert.equal(detectType(await sharp(base).png().toBuffer())?.mime, "image/png");
    assert.equal(detectType(await sharp(base).jpeg().toBuffer())?.mime, "image/jpeg");
    assert.equal(detectType(await sharp(base).webp().toBuffer())?.mime, "image/webp");
    assert.equal(detectType(await sharp(base).gif().toBuffer())?.mime, "image/gif");
    assert.equal(detectType(await sharp(base).avif().toBuffer())?.mime, "image/avif");
  });

  it("identifies SVG with or without an XML prolog", () => {
    assert.equal(detectType(enc('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'))?.mime, "image/svg+xml");
    assert.equal(detectType(enc('<?xml version="1.0"?>\n<!-- c -->\n<svg xmlns="http://www.w3.org/2000/svg"/>'))?.mime, "image/svg+xml");
  });

  it("does not mistake HTML, scripts, executables or empty data for images", () => {
    assert.equal(detectType(enc("<html><body><svg></svg></body></html>")), null);
    assert.equal(detectType(enc("<script>alert(1)</script>")), null);
    assert.equal(detectType(new Uint8Array([0x4d, 0x5a, 0x90, 0x00])), null); // MZ (Windows executable)
    assert.equal(detectType(enc("%PDF-1.7"))?.kind, "document", "PDFs are documents, never images");
    assert.equal(detectType(new Uint8Array()), null);
    assert.equal(detectType(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), null); // truncated PNG signature
  });
});

describe("mimeForExtension and sanitizeFilename", () => {
  it("maps extensions case-insensitively and rejects unknown ones", () => {
    assert.equal(mimeForExtension("A.JPG"), "image/jpeg");
    assert.equal(mimeForExtension("a.jpeg"), "image/jpeg");
    assert.equal(mimeForExtension("a.exe"), null);
    assert.equal(mimeForExtension("noext"), null);
  });

  it("removes paths, control characters and leading dots", () => {
    assert.equal(sanitizeFilename("../../etc/passwd.png"), "passwd.png");
    assert.equal(sanitizeFilename("C:\\Users\\x\\pic.png"), "pic.png");
    assert.equal(sanitizeFilename("a\u0000b\nc.png"), "abc.png");
    assert.equal(sanitizeFilename("...hidden.png"), "hidden.png");
    assert.equal(sanitizeFilename(""), "file");
    assert.ok(sanitizeFilename("x".repeat(500) + ".png").length <= 120);
  });
});

describe("findSvgProblem", () => {
  const bad: Array<[string, string]> = [
    ["script element", '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'],
    ["event handler", '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'],
    ["javascript url", '<svg xmlns="http://www.w3.org/2000/svg"><a href="javascript:alert(1)"><rect/></a></svg>'],
    ["foreignObject", '<svg xmlns="http://www.w3.org/2000/svg"><foreignObject><div/></foreignObject></svg>'],
    ["external image", '<svg xmlns="http://www.w3.org/2000/svg"><image href="http://evil.example/x.png"/></svg>'],
    ["external use", '<svg xmlns="http://www.w3.org/2000/svg"><use xlink:href="http://evil.example/x.svg#a"/></svg>'],
    ["entity (XXE / billion laughs)", '<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY a "x">]><svg xmlns="http://www.w3.org/2000/svg">&a;</svg>'],
    ["css import", '<svg xmlns="http://www.w3.org/2000/svg"><style>@import url(http://evil.example/a.css);</style></svg>'],
    ["external css url", '<svg xmlns="http://www.w3.org/2000/svg"><rect style="fill:url(https://evil.example/a)"/></svg>'],
  ];
  for (const [name, svg] of bad) it(`flags ${name}`, () => assert.notEqual(findSvgProblem(enc(svg)), null));

  it("accepts a plain SVG, an internal fragment reference, and an embedded base64 PNG", () => {
    assert.equal(findSvgProblem(enc('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="red"/></svg>')), null);
    assert.equal(findSvgProblem(enc('<svg xmlns="http://www.w3.org/2000/svg"><defs><g id="a"/></defs><use href="#a"/><rect fill="url(#g)"/></svg>')), null);
    assert.equal(findSvgProblem(enc('<svg xmlns="http://www.w3.org/2000/svg"><image href="data:image/png;base64,AAAA"/></svg>')), null);
  });
});
