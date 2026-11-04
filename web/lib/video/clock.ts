/** 75.4 → "1:15". Pure, so decision cards in the browser can use it. */
export const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
