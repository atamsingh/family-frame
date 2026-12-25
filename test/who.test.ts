import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { KEEP, onAsk, remembered, saw, setFamily, skip, touched, who as ask } from "../src/web/who.ts";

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
