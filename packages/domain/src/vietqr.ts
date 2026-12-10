/**
 * VietQR (NAPAS 247) payment payload, the EMVCo merchant-presented QR used by
 * every Vietnamese banking app. Pure function, no network: the venue's bank
 * details live in venue settings and the QR is built on the device.
 */

export type VietQrBank = { bin: string; code: string; name: string };

/** The banks most venues in Da Nang use. BIN = NAPAS acquirer id. */
export const VIETQR_BANKS: VietQrBank[] = [
  { bin: "970436", code: "VCB", name: "Vietcombank" },
  { bin: "970415", code: "ICB", name: "VietinBank" },
  { bin: "970418", code: "BIDV", name: "BIDV" },
  { bin: "970405", code: "VBA", name: "Agribank" },
  { bin: "970407", code: "TCB", name: "Techcombank" },
  { bin: "970422", code: "MB", name: "MB Bank" },
  { bin: "970416", code: "ACB", name: "ACB" },
  { bin: "970432", code: "VPB", name: "VPBank" },
  { bin: "970423", code: "TPB", name: "TPBank" },
  { bin: "970403", code: "STB", name: "Sacombank" },
  { bin: "970437", code: "HDB", name: "HDBank" },
  { bin: "970441", code: "VIB", name: "VIB" },
  { bin: "970443", code: "SHB", name: "SHB" },
  { bin: "970448", code: "OCB", name: "OCB" },
  { bin: "970426", code: "MSB", name: "MSB" },
  { bin: "970454", code: "VCCB", name: "Ban Viet" },
];

export type VietQrAccount = { bin: string; account: string; name?: string };

export type VietQrInput = VietQrAccount & {
  /** Amount in VND (VND has no minor unit). Omit for an open amount. */
  amount?: number;
  /** Transfer note the bank shows to the venue, e.g. "T12 B4821". */
  note?: string;
};

const tlv = (id: string, value: string) => id + String(value.length).padStart(2, "0") + value;

/** CRC-16/CCITT-FALSE over the UTF-8 bytes, as EMVCo tag 63 requires. */
export function crc16(s: string): string {
  let crc = 0xffff;
  for (const b of new TextEncoder().encode(s)) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

/** Banks reject notes with diacritics or symbols; keep A-Z, 0-9 and spaces, 25 chars. */
export function cleanNote(note: string): string {
  return note
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[đĐ]/g, "D")
    .replace(/[^A-Za-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toUpperCase()
    .slice(0, 25);
}

export function validVietQr(a: Partial<VietQrAccount> | null | undefined): a is VietQrAccount {
  return !!a && /^\d{6}$/.test(a.bin ?? "") && /^[0-9A-Za-z]{4,19}$/.test(a.account ?? "");
}

/** Build the string to encode in the QR. Throws on bad bank details. */
export function vietQrPayload(i: VietQrInput): string {
  if (!validVietQr(i)) throw new Error("vietqr: bank BIN must be 6 digits and account 4-19 characters");
  const amount = i.amount != null && i.amount > 0 ? Math.round(i.amount) : 0;
  const beneficiary = tlv("00", i.bin) + tlv("01", i.account);
  const merchant = tlv("00", "A000000727") + tlv("01", beneficiary) + tlv("02", "QRIBFTTA");
  const note = i.note ? cleanNote(i.note) : "";
  let s =
    tlv("00", "01") +
    tlv("01", amount ? "12" : "11") +
    tlv("38", merchant) +
    tlv("53", "704") +
    (amount ? tlv("54", String(amount)) : "") +
    tlv("58", "VN") +
    (note ? tlv("62", tlv("08", note)) : "");
  s += "6304";
  return s + crc16(s);
}

export function vietQrBank(bin: string): VietQrBank | undefined {
  return VIETQR_BANKS.find((b) => b.bin === bin);
}
