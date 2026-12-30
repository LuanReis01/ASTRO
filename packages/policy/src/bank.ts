/** Um IBAN com os dígitos de controlo certos. */
function isIban(text: string): boolean {
  const digits = (text.slice(4) + text.slice(0, 4)).replace(/[A-Z]/g, (letter) => String(letter.charCodeAt(0) - 55));
  let rest = 0;
  for (const digit of digits) rest = (rest * 10 + Number(digit)) % 97;
  return rest === 1;
}

/** O último algarismo de um cartão confirma os outros. */
function isCard(digits: string): boolean {
  let sum = 0;
  [...digits].reverse().forEach((digit, i) => { const twice = Number(digit) * (i % 2 ? 2 : 1); sum += twice > 9 ? twice - 9 : twice; });
  return sum % 10 === 0;
}

const IBAN = /(?<![\p{L}\p{N}])([A-Z]{2})\d{2}(?:[ .-]?[A-Z0-9]){11,30}/gu;
/** Quantos caracteres tem em cada país. */
const LENGTH: Readonly<Record<string, number>> = { PT: 25, BR: 29, ES: 24, FR: 27, DE: 22, GB: 22, IE: 22, IT: 27, NL: 18, BE: 16, LU: 20, CH: 21, LT: 20 };
/** Visa, Mastercard e American Express. Outros números compridos, como os de uma encomenda, não contam. */
const CARD = /(?<![\p{L}\p{N}])(?:(?:4|5[1-5]|2[2-7])\d{2,3}(?:[ .-]?\d{4}){3}|3[47]\d{2}[ .-]?\d{6}[ .-]?\d{5})(?![\p{L}\p{N}])/gu;
const bare = (text: string) => text.replace(/[ .-]/g, "");
/** Pode vir seguido de outra palavra. */
const hasIban = ([found, country]: RegExpMatchArray) => { const length = LENGTH[country!] ?? Infinity; const text = bare(found); return text.length >= length && isIban(text.slice(0, length)); };

/** Traz o número de uma conta ou de um cartão. O dono não quer que o ASTRO os use, seja para o que for. */
export function hasBankData(value: unknown): boolean {
  if (typeof value === "string") return [...value.toUpperCase().matchAll(IBAN)].some(hasIban) || [...value.matchAll(CARD)].some(([one]) => isCard(bare(one)));
  if (typeof value === "number") return hasBankData(String(value));
  return typeof value === "object" && value !== null && Object.values(value).some(hasBankData);
}
