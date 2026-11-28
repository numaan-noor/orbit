import { describe, expect, it } from "vitest";
import { parseCsv, serializeCsv } from "@/features/crm/csv";

describe("CRM CSV utilities", () => {
  it("parses escaped quotes, commas and newlines in quoted cells", () => {
    expect(
      parseCsv('first,last,notes\r\nAda,Lovelace,"Called, then said ""hello""\nfollow up"'),
    ).toEqual([
      ["first", "last", "notes"],
      ["Ada", "Lovelace", 'Called, then said "hello"\nfollow up'],
    ]);
  });

  it("rejects malformed quote placement", () => {
    expect(() => parseCsv('first,last\nAda,Lo"velace')).toThrow("unexpected quote");
    expect(() => parseCsv('first,last\nAda,"Lovelace')).toThrow("unterminated");
    expect(() => parseCsv('first,last\nAda,"Lovelace"x')).toThrow("after a closing quote");
  });

  it("quotes fields and prefixes spreadsheet formulas", () => {
    expect(serializeCsv(["name", "notes"], [["Ada", '=1+1, "review"']])).toBe(
      '"name","notes"\r\n"Ada","\'=1+1, ""review"""',
    );
  });
});
