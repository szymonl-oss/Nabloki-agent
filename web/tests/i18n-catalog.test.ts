import { describe, expect, it } from "vitest";
import { fingerprint, flatten, setPath, todo, validTranslation } from "@/lib/i18n/catalog";
import { uiLocaleOf } from "@/lib/locale";

describe("translating the interface", () => {
  const en = { a: { title: "Hello {name}", list: ["One", "Two"] }, count: "{n, plural, one {# creator} other {# creators}}" };

  it("works on flat entries and writes them back in the same shape", () => {
    expect(flatten(en)).toEqual([["a.title", "Hello {name}"], ["a.list.0", "One"], ["a.list.1", "Two"], ["count", "{n, plural, one {# creator} other {# creators}}"]]);
    const de: Record<string, unknown> = {};
    setPath(de, en, "a.list.1", "Zwei");
    setPath(de, en, "a.title", "Hallo {name}");
    expect(de).toEqual({ a: { list: ["One", "Zwei"], title: "Hallo {name}" } });
  });

  it("only keeps translations with the same placeholders and plural structure", () => {
    expect(validTranslation("Hello {name}", "Hallo {name}")).toBe(true);
    expect(validTranslation("Hello {name}", "Hallo {Name}")).toBe(false);
    expect(validTranslation("Hello {name}", "Hallo")).toBe(false);
    expect(validTranslation(en.count, "{n, plural, one {# Creator} other {# Creator}}")).toBe(true);
    expect(validTranslation(en.count, "{n} Creator")).toBe(false);
    expect(validTranslation(en.count, "{n, plural, one {# Creator} other {# Creator}")).toBe(false); // broken braces
    expect(validTranslation("Save", "")).toBe(false);
  });

  it("knows what is missing, and what changed in English since it was translated", () => {
    const de = { a: { title: "Hallo {name}" } };
    expect(todo(en, de).map(([k]) => k)).toEqual(["a.list.0", "a.list.1", "count"]);
    const state = { "a.title": fingerprint("Hi {name}") }; // translated from an older English text
    expect(todo(en, de, state).map(([k]) => k)).toContain("a.title");
    expect(todo(en, de, { "a.title": fingerprint("Hello {name}") }).map(([k]) => k)).not.toContain("a.title");
  });

  it("only the switched-on interface languages are used for emails and links (others get English)", () => {
    expect(uiLocaleOf("pl")).toBe("pl");
    expect(uiLocaleOf("en-GB")).toBe("en");
    expect(uiLocaleOf("de")).toBe("en");
  });
});
