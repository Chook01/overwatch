/**
 * The parts of post generation that can be checked without a model.
 *
 * Reading a size out of an image header and drawing "random" are both places
 * where being wrong is quiet: a bad size prints a reassuring number that is
 * not true, and a bad draw shows the same six photographs forever.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  aspectRatio, formatHashtags, imageSize, instagramWouldCrop, ratioDrift,
  splitCaption,
} from "./post.ts";
import { pickRandom, type RawImage } from "./rawImages.ts";

function png(width: number, height: number): Uint8Array {
  const b = new Uint8Array(33);
  b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  new DataView(b.buffer).setUint32(16, width);
  new DataView(b.buffer).setUint32(20, height);
  return b;
}

/**
 * A minimal JPEG: SOI, one segment to be skipped, then the frame header.
 *
 * A segment's length field counts itself, so an APP0 declaring 4 occupies
 * bytes 4..7 and the next marker begins at 8. Getting that off by two is how
 * the first version of this fixture "failed" a parser that was correct.
 */
function jpeg(width: number, height: number): Uint8Array {
  const b = new Uint8Array(40);
  const v = new DataView(b.buffer);
  b[0] = 0xff; b[1] = 0xd8;             // SOI
  b[2] = 0xff; b[3] = 0xe0; v.setUint16(4, 4); // APP0, occupying 4..7
  const sof = 8;
  b[sof] = 0xff; b[sof + 1] = 0xc0; v.setUint16(sof + 2, 17);
  b[sof + 4] = 8;                        // sample precision
  v.setUint16(sof + 5, height);
  v.setUint16(sof + 7, width);
  return b;
}

test("a PNG reports its own size", () => {
  assert.deepEqual(imageSize(png(1080, 1350)), { width: 1080, height: 1350 });
});

test("a JPEG size is found past the segments before it", () => {
  // The real failure this guards: stopping at the first 0xFF and reading
  // whatever follows as dimensions.
  assert.deepEqual(imageSize(jpeg(928, 1152)), { width: 928, height: 1152 });
});

test("a Huffman table is not mistaken for a frame header", () => {
  const b = jpeg(800, 600);
  b[8] = 0xff; b[9] = 0xc4; // turn the frame marker into a table marker
  assert.deepEqual(imageSize(b), { width: 0, height: 0 });
});

test("something that is not an image reports nothing rather than guessing", () => {
  assert.deepEqual(imageSize(new Uint8Array([1, 2, 3, 4])), { width: 0, height: 0 });
  assert.deepEqual(imageSize(new Uint8Array(0)), { width: 0, height: 0 });
});

test("Instagram's crop window is judged on the real numbers", () => {
  // 928x1152 is what the gateway actually returned for a 4:5 request: not
  // exact, but inside the window, so the feed leaves it alone.
  assert.equal(instagramWouldCrop(928, 1152), false);
  assert.equal(instagramWouldCrop(1080, 1350), false);
  assert.equal(instagramWouldCrop(1080, 1080), false);
  // Taller than 4:5 and wider than 1.91:1 both get cropped.
  assert.equal(instagramWouldCrop(1080, 1920), true);
  assert.equal(instagramWouldCrop(2400, 1080), true);
});

test("drift is reported against what was asked for", () => {
  assert.equal(Math.round(ratioDrift(1080, 1350, "4:5")), 0);
  assert.ok(ratioDrift(928, 1152, "4:5") < 1);
  assert.ok(ratioDrift(1080, 1080, "4:5") > 20);
  assert.equal(aspectRatio("9:16"), 9 / 16);
});

test("hashtags are formatted here, not by the model", () => {
  assert.deepEqual(
    formatHashtags(["daske za rezanje", "#Grb", "grb", "  ", "Laser"]),
    ["#daskezarezanje", "#grb", "#laser"],
  );
});

const shelf: RawImage[] = Array.from({ length: 5 }, (_, i) => ({
  id: `img${i}`, collectionId: "c", image: `${i}.webp`, created: "",
}));

test("an unused photograph is preferred over one already posted", () => {
  const pick = pickRandom(shelf, ["img0", "img1", "img2", "img3"], () => 0.99);
  assert.equal(pick?.image.id, "img4");
  assert.equal(pick?.remaining, 1);
  assert.equal(pick?.cycled, false);
});

test("the shelf starts over once every photograph has been used", () => {
  const pick = pickRandom(shelf, shelf.map((i) => i.id), () => 0);
  assert.equal(pick?.cycled, true);
  assert.equal(pick?.remaining, 5);
  assert.ok(pick);
});

test("a random of exactly 1 cannot fall off the end of the shelf", () => {
  // Math.random() is documented as < 1, but a caller's generator may not be,
  // and an out-of-range index here would read as "no photographs".
  const pick = pickRandom(shelf, [], () => 1);
  assert.ok(pick);
  assert.ok(shelf.includes(pick.image));
});

test("an empty shelf gives nothing rather than throwing", () => {
  assert.equal(pickRandom([], []), null);
});

test("a caption splits into prose and the tags that trail it", () => {
  const { text, tags } = splitCaption(
    "Malo humora u kuhinji.\n\n#laserskograviranje #oklagija",
  );
  assert.equal(text, "Malo humora u kuhinji.");
  assert.deepEqual(tags, ["#laserskograviranje", "#oklagija"]);
});

test("a hash inside a sentence stays inside the sentence", () => {
  const { text, tags } = splitCaption("Daska #1 u ponudi ovog mjeseca.");
  assert.equal(text, "Daska #1 u ponudi ovog mjeseca.");
  assert.deepEqual(tags, []);
});

test("tags spread over several lines are all collected", () => {
  const { text, tags } = splitCaption("Opis.\n\n#jedan #dva\n#tri");
  assert.equal(text, "Opis.");
  assert.deepEqual(tags, ["#jedan", "#dva", "#tri"]);
});

test("a caption with no tags keeps all of its text", () => {
  const { text, tags } = splitCaption("Samo opis, bez oznaka.");
  assert.equal(text, "Samo opis, bez oznaka.");
  assert.deepEqual(tags, []);
});

test("a caption that is nothing but tags leaves no prose behind", () => {
  const { text, tags } = splitCaption("#grb #daska");
  assert.equal(text, "");
  assert.deepEqual(tags, ["#grb", "#daska"]);
});

test("a bare hash is not a tag", () => {
  // "#" alone on the last line would otherwise be saved as an empty tag.
  const { text, tags } = splitCaption("Opis.\n#");
  assert.equal(text, "Opis.\n#");
  assert.deepEqual(tags, []);
});
