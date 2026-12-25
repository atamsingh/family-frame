import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { KEEP, choose, onAsk, pick, remembered, saw, setFamily, skip, touched, who as ask } from "../src/web/who.ts";

const [pat, sam] = ["pat", "sam"].map((id) => ({ id, name: id, color: "#2f7d6b" }));
const who = async (again?: boolean) => (await ask(again))?.id ?? null;
const answer = (id: string | null) => (id ? saw(id, "tap") : skip());

test("a shared screen asks once, for every module, until it's left alone", async () => {
  mock.timers.enable({ apis: ["Date"] });
  let asked = 0;
  onAsk((open) => void (open && asked++));

  setFamily([pat]);
  assert.deepEqual([await who(), asked], ["pat", 0]); // it can only be them

  assert.equal(setFamily([pat, sam]), true);
  assert.equal(setFamily([{ ...pat }, { ...sam }]), false);
  const two = [who(), who()]; // two modules at the same moment
  answer("sam");
  assert.deepEqual([await Promise.all(two), asked], [["sam", "sam"], 1]);

  mock.timers.tick(KEEP - 1);
  assert.equal(await who(), "sam"); // which starts the two minutes over
  mock.timers.tick(KEEP - 1);
  assert.deepEqual([await who(), asked], ["sam", 1]);
  mock.timers.tick(KEEP - 1);
  touched(); // reading and scrolling count too
  mock.timers.tick(KEEP - 1);
  assert.deepEqual([remembered(), await who(), asked], [{ id: "sam", how: "tap" }, "sam", 1]);
  mock.timers.tick(KEEP);
  touched(); // too late: this may be someone else
  assert.equal(remembered(), null);
  const later = who();
  answer(null);
  assert.deepEqual([await later, await who(), asked], [null, null, 2]); // skipping isn't asked again either

  const again = who(true);
  answer("pat");
  assert.deepEqual([await again, await who(), asked], ["pat", "pat", 3]);
  setFamily([sam, { ...sam, id: "kit" }]); // someone who left isn't remembered
  const gone = who();
  answer("kit");
  assert.deepEqual([await gone, asked], ["kit", 4]);

  // Closing a second question changes nothing, and asking about an old thing doesn't either.
  setFamily([pat, sam]);
  saw("sam", "tap");
  const second = who(true);
  answer(null);
  assert.deepEqual([await second, await who(), asked], [null, "sam", 5]);
  for (const [say, got] of [["pat", "pat"], [null, null], [undefined, undefined]] as const) {
    const old = pick("Who wrote this?");
    choose(say);
    assert.equal(await old, got);
  }
  const old = pick();
  saw("sam", "phone"); // someone walking by doesn't answer it
  skip();
  assert.deepEqual([await old, await who()], [undefined, "sam"]);
  asked = 4;

  // Something else can tell too, before anyone is asked or while they are.
  setFamily([pat, sam]);
  saw("sam", "phone");
  assert.deepEqual([await ask(), asked], [{ id: "sam", how: "phone" }, 4]);
  const open = ask(true);
  saw("stranger", "camera");
  saw("pat", "camera");
  assert.deepEqual([await open, await ask(), asked], [{ id: "pat", how: "camera" }, { id: "pat", how: "camera" }, 5]);
  mock.timers.reset();
});
