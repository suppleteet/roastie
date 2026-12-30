import { describe, expect, it } from "vitest";
import { catalogTags, matchesTags, tagCounts, toggleTag } from "@/lib/voiceTags";

describe("audition tag filters", () => {
  const low = { tags: catalogTags({
    gender: "Male", pitch: "low", accent: "Brooklyn", description: "Older man with a gravelly rasp",
    persona: "Wry, conversational", context: "Comedy, narration",
  }, true) };
  const medium = { tags: catalogTags({ gender: "female", pitch: "medium", description: "An older woman, soft and warm." }) };
  const young = { tags: catalogTags({ gender: "male", pitch: "medium", description: "A youthful voice, 23 years old." }) };

  it("preserves catalog labels and extracts descriptive tags without guessing missing traits", () => {
    expect(low.tags).toMatchObject({
      Texture: ["Gravelly", "Raspy"], Age: ["Older"], Accent: ["New York", "Brooklyn"],
      Delivery: ["Dry", "Conversational"], Use: ["Comedy", "Narration"], Gender: ["Male"],
    });
    expect(young.tags.Age).toEqual(["Young"]);
    expect(medium.tags.Gender).toEqual(["Female"]);
    expect(catalogTags({})).toEqual({});
  });

  it("allows alternatives in one group, requires every selected group and can remove tags", () => {
    const one = toggleTag({ Age: ["Older"] }, "Pitch", "Low pitch");
    const two = toggleTag(one, "Pitch", "Medium pitch");
    expect([low, medium, young].filter(v => matchesTags(v, two))).toEqual([low, medium]);
    expect(matchesTags({}, one)).toBe(false);
    expect(toggleTag(two, "Pitch", "Medium pitch")).toEqual(one);
    expect(matchesTags({}, toggleTag({ Gender: ["Male"] }, "Gender", "Male"))).toBe(true);
  });

  it("counts matches against other groups and keeps unavailable selected tags removable", () => {
    const active = { Age: ["Older"], Pitch: ["Medium pitch"] };
    expect(tagCounts([low, medium, young], active, "Pitch")).toEqual([["Low pitch", 1], ["Medium pitch", 1]]);
    expect(tagCounts([low, medium, young], active, "Gender")).toEqual([["Female", 1], ["Male", 0]]);
    expect(tagCounts([], active, "Age")).toEqual([["Older", 0]]);
  });
});
