export function parseCsv(source: string): string[][] {
  const records: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let closedQuote = false;
  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (quoted) {
      if (character === '"' && source[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
        closedQuote = true;
      } else cell += character;
    } else if (character === '"') {
      if (cell.length || closedQuote) throw new Error("The CSV contains an unexpected quote.");
      quoted = true;
    } else if (character === ",") {
      row.push(cell);
      cell = "";
      closedQuote = false;
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && source[index + 1] === "\n") index += 1;
      row.push(cell);
      cell = "";
      closedQuote = false;
      if (row.some((value) => value.trim())) records.push(row);
      row = [];
    } else if (closedQuote) throw new Error("The CSV contains text after a closing quote.");
    else cell += character;
  }
  if (quoted) throw new Error("The CSV contains an unterminated quoted value.");
  row.push(cell);
  if (row.some((value) => value.trim())) records.push(row);
  return records;
}

function safeCsvCell(value: unknown): string {
  let text = String(value ?? "");
  if (/^[=+@]/.test(text) || (/^-/.test(text) && !/^-?\d+(\.\d+)?$/.test(text))) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

export function serializeCsv(headers: string[], rows: unknown[][]): string {
  return [
    headers.map(safeCsvCell).join(","),
    ...rows.map((row) => row.map(safeCsvCell).join(",")),
  ].join("\r\n");
}

export function downloadCsv(filename: string, headers: string[], rows: unknown[][]): void {
  const url = URL.createObjectURL(
    new Blob(["\ufeff", serializeCsv(headers, rows)], { type: "text/csv;charset=utf-8" }),
  );
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}
