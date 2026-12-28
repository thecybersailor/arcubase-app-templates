export type Option = { name: string; values: string[] };
export type Selection = { name: string; value: string }[];

export function parseValues(text: string) {
  return [
    ...new Set(
      text
        .split(/[,，]/)
        .map((v) => v.trim())
        .filter(Boolean),
    ),
  ];
}

export function reorder<T>(list: T[], from: number, to: number) {
  const copy = list.slice();
  copy.splice(to, 0, ...copy.splice(from, 1));
  return copy;
}

export function missingCombinations(
  options: Option[],
  existing: Selection[],
  batchSize = 100,
) {
  const names = new Set(options.map((o) => o.name));
  if (
    !options.length ||
    names.size !== options.length ||
    options.some((o) => !o.name || !o.values.length)
  )
    throw Error("Invalid product options");
  const used = new Set(
    existing.map((row) =>
      JSON.stringify(
        options.map((o) => row.find((x) => x.name === o.name)?.value),
      ),
    ),
  );
  const missing: Selection[] = [];
  function visit(row: Selection) {
    const option = options[row.length];
    if (!option) {
      if (!used.has(JSON.stringify(row.map((x) => x.value)))) missing.push(row);
      return;
    }
    for (const value of option.values) {
      visit([...row, { name: option.name, value }]);
      if (missing.length >= batchSize) return;
    }
  }
  visit([]);
  return missing;
}
