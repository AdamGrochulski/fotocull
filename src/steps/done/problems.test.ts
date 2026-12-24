import { describe, expect, it } from "vitest";
import { problemOf, reasonOf } from "./problems";

describe("reasonOf", () => {
  it.each([
    ["JPG: write error in /d/a.JPG: No space left on device (os error 28)", "full"],
    ["JPG: Za malo miejsca na dysku. (os error 112)", "full"],
    ["JPG: cannot open /card/a.JPG: No such file or directory (os error 2)", "card"],
    ["JPG: hash mismatch after copy", "damaged"],
    ["cannot create /d/jpg: Permission denied (os error 13)", "denied"],
    ["something else", null],
    ["", null],
  ])("%s", (error, reason) => expect(reasonOf(error)).toBe(reason));
});

describe("problemOf", () => {
  const card = "JPG: cannot open /card/a.JPG: gone";
  it("names what stops everything", () => {
    expect(problemOf([], false)).toBeNull();
    expect(problemOf([], true)).toBe("gone");
    expect(problemOf(["Destination folder does not exist: /dest"], false)).toBe("gone");
    expect(problemOf([card, "x (os error 28)"], false)).toBe("full");
    expect(problemOf([card, card], false)).toBe("card");
    expect(problemOf([card, "x"], false)).toBeNull();
  });
});
