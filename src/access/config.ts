// Who may use the app. Changing this needs a new version of the app (commit + deploy).

export const ACCESS = {
  /** Master-Kennungen: devices that may create access codes (shown on the master device) */
  masters: [
    'CDHY-219Y-KS63-MZY2', // iPad (Besitzer), eingetragen 11.12.2026
  ] as string[],
  /** raising this number makes every existing code invalid ("alle rauswerfen") */
  generation: 1,
  /** blocked code IDs (shown next to each code on the master device) */
  revoked: [] as string[],
};
