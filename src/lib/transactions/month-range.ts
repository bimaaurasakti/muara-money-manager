const YM_REGEX = /^\d{4}-\d{2}$/;

/**
 * Builds a continuous descending list of YYYY-MM strings from the latest month
 * (at least `currentYM`) down to the earliest month present in `monthsWithData`.
 */
export function buildContinuousMonths(
  monthsWithData: string[],
  currentYM: string
): string[] {
  const validMonths = monthsWithData.filter((ym) => YM_REGEX.test(ym));
  if (YM_REGEX.test(currentYM)) {
    validMonths.push(currentYM);
  }

  if (validMonths.length === 0) return [];

  let minYM = validMonths[0];
  let maxYM = validMonths[0];
  for (const ym of validMonths) {
    if (ym < minYM) minYM = ym;
    if (ym > maxYM) maxYM = ym;
  }

  const [minYear, minMonth] = minYM.split("-").map(Number);
  const [maxYear, maxMonth] = maxYM.split("-").map(Number);

  const result: string[] = [];
  let y = maxYear;
  let m = maxMonth;

  while (y > minYear || (y === minYear && m >= minMonth)) {
    result.push(`${y}-${String(m).padStart(2, "0")}`);
    m -= 1;
    if (m === 0) {
      m = 12;
      y -= 1;
    }
  }

  return result;
}
