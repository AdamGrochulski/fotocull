import { expect, it } from "vitest";
import { shortPath } from "./paths";

it("shortPath: the last two folders, of any system", () => {
  expect(shortPath("/home/adam/Photos/Day 1/")).toBe("Photos / Day 1");
  expect(shortPath("D:\\Photos\\Day 1")).toBe("Photos / Day 1");
  expect(shortPath("/")).toBe("/");
});
