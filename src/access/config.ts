// Who may use the app. Changing this needs a new version of the app (commit + deploy).

export const ACCESS = {
  /** Master-Kennungen: devices that may create access codes (shown on the master device) */
  masters: [] as string[],
  /** raising this number makes every existing code invalid ("alle rauswerfen") */
  generation: 1,
  /** blocked code IDs (shown next to each code on the master device) */
  revoked: [] as string[],
};
