import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("../src/lib/awards.ts", import.meta.url), "utf8");
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } });
const { avatarBadges, rarity, awardKinds } =
  await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);

test("Each nomination upgrades on its third, sixth and twelfth win", () => {
  assert.equal(awardKinds.length, 7);
  assert.deepEqual([0, 1, 2, 3, 5, 6, 11, 12, 21].map(rarity),
    ["Locked", "Common", "Common", "Rare", "Rare", "Epic", "Epic", "Legendary", "Legendary"]);
});

test("Every tied winner gets a badge. Only wins in the selected month compete for an avatar", () => {
  const collection = [
    { user_id: "a", wins: { whale: 5, wizard: 8, ninja: 10 } },
    { user_id: "b", wins: { whale: 2 } },
    { user_id: "c", wins: { paparazzi: 12 } },
  ];
  const awards = [
    { kind: "whale", user_ids: ["a", "b"], value: 100000 },
    { kind: "wizard", user_ids: ["a"], value: 1 },
  ];
  assert.deepEqual([...avatarBadges({ collection, awards })], [["a", "wizard"], ["b", "whale"]]);
  assert.equal(avatarBadges({ collection, awards: [] }).size, 0);
  assert.equal(avatarBadges().size, 0);
});
