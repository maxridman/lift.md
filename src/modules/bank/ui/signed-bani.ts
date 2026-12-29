/** Money in counts up and money out counts down, so a column of both sorts as one. */
export function signedBani(line: { amountBani: string; direction: string }): bigint {
  const bani = BigInt(line.amountBani);
  return line.direction === "credit" ? bani : -bani;
}
