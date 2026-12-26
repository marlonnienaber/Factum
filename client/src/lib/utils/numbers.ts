/**
 * Pads a count with leading zeros to the digit count of the longer of the two counts, so that counts displayed side by
 * side have a uniform width.
 */
export function padToEqualDigitCount(count: number, otherCount: number): string {
	const digitCount = Math.max(String(count).length, String(otherCount).length);
	return String(count).padStart(digitCount, '0');
}
