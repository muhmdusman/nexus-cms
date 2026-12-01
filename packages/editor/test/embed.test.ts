import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { embedCanonicalUrl, embedPlayerSrc, parseEmbedUrl } from "../src/index.ts";

describe("parseEmbedUrl", () => {
  const yt = { provider: "youtube", videoId: "dQw4w9WgXcQ" };
  const vm = { provider: "vimeo", videoId: "76979871" };
  it("supports the documented URL forms", () => {
    for (const url of [
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      "https://youtube.com/watch?v=dQw4w9WgXcQ&t=42s",
      "http://m.youtube.com/watch?feature=share&v=dQw4w9WgXcQ",
      "https://youtu.be/dQw4w9WgXcQ",
      "https://youtu.be/dQw4w9WgXcQ?si=abc",
      "https://www.youtube.com/shorts/dQw4w9WgXcQ",
      "https://www.youtube.com/embed/dQw4w9WgXcQ",
      "  https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ  ",
    ]) {
      assert.deepEqual(parseEmbedUrl(url), yt, url);
    }
    for (const url of [
      "https://vimeo.com/76979871",
      "https://www.vimeo.com/76979871",
      "https://player.vimeo.com/video/76979871",
      "https://player.vimeo.com/video/76979871?h=abc",
    ]) {
      assert.deepEqual(parseEmbedUrl(url), vm, url);
    }
  });
  it("rejects everything else", () => {
    for (const url of [
      "",
      "dQw4w9WgXcQ",
      "javascript:alert('https://youtu.be/dQw4w9WgXcQ')",
      "data:text/html,https://youtu.be/dQw4w9WgXcQ",
      "https://evil.example/watch?v=dQw4w9WgXcQ",
      "https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ",
      "https://evil.example/?u=https://youtu.be/dQw4w9WgXcQ",
      "https://user:pass@youtu.be/dQw4w9WgXcQ",
      "https://youtu.be:8443/dQw4w9WgXcQ",
      "ftp://youtu.be/dQw4w9WgXcQ",
      "https://youtu.be/dQw4w9WgXc",
      "https://youtu.be/dQw4w9WgXcQ/extra",
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ%22",
      "https://www.youtube.com/watch?v=<script>",
      "https://www.youtube.com/playlist?list=PL123",
      "https://www.youtube.com/channel/UC123",
      "https://vimeo.com/channels/staffpicks/76979871",
      "https://vimeo.com/76979871/abcdef",
      "https://vimeo.com/abc",
      "https://vimeo.com/1234567890123",
      "https://player.vimeo.com/76979871",
      "https://you tu.be/dQw4w9WgXcQ",
      "https://youtu.be/dQw4w9WgXcQ\nhttps://evil",
    ]) {
      assert.equal(parseEmbedUrl(url), null, url);
    }
    assert.equal(parseEmbedUrl(1 as unknown as string), null);
    assert.equal(parseEmbedUrl(`https://youtu.be/${"a".repeat(3000)}`), null);
  });
  it("builds player and canonical URLs only for valid ids", () => {
    assert.equal(embedPlayerSrc("youtube", "dQw4w9WgXcQ"), "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
    assert.equal(embedPlayerSrc("vimeo", "76979871"), "https://player.vimeo.com/video/76979871?dnt=1");
    assert.equal(embedPlayerSrc("youtube", "../x"), null);
    assert.equal(embedPlayerSrc("other", "76979871"), null);
    assert.equal(embedCanonicalUrl("youtube", "dQw4w9WgXcQ"), "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    assert.equal(embedCanonicalUrl("vimeo", "76979871"), "https://vimeo.com/76979871");
  });
});
